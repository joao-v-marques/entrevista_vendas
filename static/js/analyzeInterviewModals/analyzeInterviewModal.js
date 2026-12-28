import { renderBeneficiaryInfo } from "../approveModals/beneficiaryInfoView.js";
import { fetchWithAuth } from "../utils/apiHelper.js";
import { formatDateTimeToBR } from "../utils/dateUtils.js";
import { populateAnalyzeInterviewTable } from "../analyze_interview.js";
import { QUALIFY_INTERVIEW_GROUPS, QUALIFY_INTERVIEW_TOTAL_ITEMS } from "./qualifyInterviewQuestions.js";
import { setSubmitLoading } from "../utils/submitLoading.js";
import { bindOverlayDismiss } from "../utils/modalOverlay.js";
import { syncBodyScrollLock } from "../utils/modalControl.js";
import { classifyImc, computeImc, QUALIFY_QUESTIONS } from "../utils/qualifyInterview.js";

const overlay = document.getElementById("analyzeInterviewModalOverlay");
const formIdLabel = document.getElementById("analyzeInterviewModalFormId");
const beneficiaryInfoGrid = document.getElementById("analyzeInterviewBeneficiaryInfoGrid");
const scheduleInfoGrid = document.getElementById("analyzeInterviewScheduleObservations");
const interviewAnalysisForm = document.getElementById("interviewAnalysisForm");
const closeButton = document.getElementById("analyzeInterviewModalClose");
const cancelButton = document.getElementById("analyzeInterviewModalCancel");
const applicationFormIdInput = document.getElementById("analyze_interview_application_form_id");
const interviewerIdInput = document.getElementById("analyze_interview_interviewer_id");

// modal de confirmação final, aberto só depois que todas as validações abaixo passarem
const finalizeOverlay = document.getElementById("finalizeAnalysisModalOverlay");
const finalizeCloseButton = document.getElementById("finalizeAnalysisModalClose");
const finalizeBackButton = document.getElementById("finalizeAnalysisModalBack");
const finalizeConfirmButton = document.getElementById("finalizeAnalysisModalConfirm");
// para onde a ficha vai depois do envio, conforme o parecer escolhido
const finalizeToBackoffice = document.getElementById("finalizeAnalysisToBackoffice");
const finalizeToManagement = document.getElementById("finalizeAnalysisToManagement");
const observationTextarea = document.getElementById("interviewObservation");
const observationPresets = document.getElementById("interviewObservationPresets");
const qualifyGroupsContainer = document.getElementById("qualifyInterviewGroups");
const qualifyProgressLabel = document.getElementById("qualifyInterviewProgress");
// atalho "Marcar tudo como Não", para beneficiário sem preexistências
const bulkNoPanel = document.getElementById("qualifyBulkNo");
const bulkNoTitle = document.getElementById("qualifyBulkNoTitle");
const bulkNoDescription = document.getElementById("qualifyBulkNoDescription");
const bulkNoApplyButton = document.getElementById("qualifyBulkNoApply");
const bulkNoUndoButton = document.getElementById("qualifyBulkNoUndo");
const orientadorGroup = document.getElementById("orientadorGroup");
const parecerGroup = document.getElementById("parecerGroup");
const parecerHint = document.getElementById("parecerHint");

// pareceres que só fazem sentido quando NÃO há preexistências declaradas, e vice-versa.
// "recusou_pericia_exames" fica sempre disponível: a perícia pode ser solicitada em qualquer caso.
const PARECER_SEM_PREEXISTENCIA = ["sem_preexistencias"];
const PARECER_COM_PREEXISTENCIA = ["com_preexistencias_aceitou_cpt", "com_preexistencias_recusou_cpt"];
// observação da entrevista qualificada (vai pro contrato); separada da observação interna acima
const qualifyObservationTextarea = document.getElementById("qualifyInterviewObservation");
const beneficiaryCommentsTextarea = document.getElementById("qualifyBeneficiaryComments");
// quando marcado, os comentários do beneficiário são copiados também para o final da declaração da CPT
const commentsToCptCheckbox = document.getElementById("qualifyCommentsToCpt");

// mapa key -> label, usado pra anexar/atualizar a linha de detalhe na observação da entrevista qualificada
const QUALIFY_ITEM_LABELS = new Map(
    QUALIFY_INTERVIEW_GROUPS.flatMap(group => group.items.map(item => [item.key, item.label]))
);

// dados da análise já validados, aguardando a confirmação do modal de finalização
let pendingAnalysisData = null;

// respostas, detalhes e parecer de antes do "Marcar tudo como Não"; null quando não há o que desfazer
let bulkNoSnapshot = null;

const LOGIN_URL = "/entrevista-adesao/login";
const LOGIN_REDIRECT_DELAY_MS = 2000; // tempo para o usuário ler o aviso de sessão expirada

// true enquanto a sessão é conferida (ou o login está para abrir), para ignorar novos cliques
let isCheckingSession = false;

function closeModal() {
    overlay.hidden = true;
    finalizeOverlay.hidden = true;
    pendingAnalysisData = null;
    syncBodyScrollLock();
}

// o modal de confirmação fica sobreposto ao de análise, que continua aberto por baixo
// (com tudo preenchido) caso o usuário escolha voltar
function closeFinalizeModal() {
    finalizeOverlay.hidden = true;
}

// anexa (ou remove) a frase pré-definida como uma linha própria das observações,
// preservando o que o usuário digitou manualmente
function toggleObservationPreset(presetText, isChecked) {
    // tira a linha da opção de onde ela estiver, evitando duplicidade ao remarcar
    const lines = observationTextarea.value.split("\n").filter(line => line.trim() !== presetText);

    if (isChecked) lines.push(presetText);

    // junta de volta e limpa linhas em branco sobrando no começo/fim
    observationTextarea.value = lines.join("\n").replace(/^\n+/, "").replace(/\n+$/, "");
}

// mantém os checkboxes coerentes com o texto: se o usuário apagar a frase na mão, a opção desmarca
function syncPresetsFromObservation() {
    const lines = observationTextarea.value.split("\n").map(line => line.trim());

    observationPresets.querySelectorAll("input[data-observation-text]").forEach(input => {
        input.checked = lines.includes(input.dataset.observationText);
    });
}

// renderiza a data agendada e a observação do agendamento da entrevista
function renderScheduleInfo(container, applicationForm) {
    const interviewDate = applicationForm.interview_date
        ? formatDateTimeToBR(applicationForm.interview_date)
        : "—";
    const scheduleObservation = applicationForm.schedule_observation || "—";

    container.innerHTML = `
        <div class="info-item">
            <span class="info-label">Data do agendamento da entrevista</span>
            <span class="info-value">${interviewDate}</span>
        </div>
        <div class="info-item info-item--wide">
            <span class="info-label">Observação do agendamento</span>
            <span class="info-value">${scheduleObservation}</span>
        </div>
    `;
}

// ---------- Questionário de saúde (qualify_interview) ----------

// comentários do beneficiário que vão também para a CPT; vazio quando a opção está desmarcada
function getCommentsForCpt() {
    return commentsToCptCheckbox.checked ? beneficiaryCommentsTextarea.value.trim() : "";
}

// remonta a observação da entrevista qualificada (a declaração da CPT, que vai pro contrato) a partir
// do estado do modal: uma linha "<label>: <detalhe>" por doença especificada, na ordem do questionário,
// e, se a opção estiver marcada, os comentários do beneficiário no final. O formato das linhas é o
// que o PDF desfaz em InterviewDocumentService._especificacoes
function renderCptObservation() {
    const lines = [...qualifyGroupsContainer.querySelectorAll(".qualify-item-specification")]
        .filter(input => !input.hidden && input.value.trim())
        .map(input => `${QUALIFY_ITEM_LABELS.get(input.dataset.specificationFor)}: ${input.value.trim()}`);

    // obesidade (qualquer grau) vem do IMC, não de uma pergunta: entra como linha solta, que o PDF
    // desenha na caixa da CPT junto do texto adicional (InterviewDocumentService._texto_adicional_cpt)
    const obesity = getObesityLabel();
    if (obesity) {
        if (lines.length > 0) lines.push("");
        lines.push(obesity);
    }

    const comments = getCommentsForCpt();
    if (comments) {
        if (lines.length > 0) lines.push("");
        lines.push(`Comentários do beneficiário: ${comments}`);
    }

    qualifyObservationTextarea.value = lines.join("\n");
}

function buildQualifyItemRow(item) {
    const row = document.createElement("div");
    row.className = "qualify-item";
    row.dataset.itemKey = item.key;

    // peso/altura são numéricos (colunas peso_kg / altura_cm), não têm Sim/Não nem campo de detalhe
    if (item.type === "measure") {
        row.classList.add("qualify-item--measure");
        row.innerHTML = `
            <div class="qualify-item-main">
                <span class="qualify-item-label">${item.label}</span>
                <div class="qualify-measure-field">
                    <input type="number" class="input qualify-measure-input" name="${item.key}"
                        inputmode="decimal" step="${item.step}" min="${item.min}" max="${item.max}"
                        placeholder="${item.placeholder}" aria-label="${item.label} em ${item.unit}">
                    <span class="qualify-measure-unit">${item.unit}</span>
                </div>
            </div>
        `;
        return row;
    }

    row.innerHTML = `
        <div class="qualify-item-main">
            <span class="qualify-item-label">${item.label}</span>
            <div class="qualify-item-toggle" role="radiogroup" aria-label="${item.label}">
                <label class="qualify-toggle-option qualify-toggle-option--yes">
                    <input type="radio" name="${item.key}" value="true">
                    <span>Sim</span>
                </label>
                <label class="qualify-toggle-option qualify-toggle-option--no">
                    <input type="radio" name="${item.key}" value="false">
                    <span>Não</span>
                </label>
            </div>
        </div>
        <input type="text" class="input qualify-item-specification" data-specification-for="${item.key}" placeholder="Especifique a doença (obrigatório)..." hidden>
    `;

    return row;
}

function buildQualifyGroup(group) {
    const details = document.createElement("details");
    details.className = "qualify-group";
    details.dataset.groupNumber = group.number;

    const summary = document.createElement("summary");
    summary.className = "qualify-group-summary";
    summary.innerHTML = `
        <span class="qualify-group-number">${group.number}</span>
        <span class="qualify-group-title">${group.title}</span>
        <span class="qualify-group-status" data-group-status>0/${group.items.length}</span>
    `;

    const body = document.createElement("div");
    body.className = "qualify-group-body";
    group.items.forEach(item => body.appendChild(buildQualifyItemRow(item)));

    // o grupo com peso/altura ganha a linha do IMC (item H do formulário original), só exibição
    if (group.items.some(item => item.key === "peso_kg")) body.appendChild(buildImcRow());

    details.append(summary, body);
    return details;
}

// linha somente-leitura: não tem data-item-key, então não conta como pergunta nem vai pro payload
function buildImcRow() {
    const row = document.createElement("div");
    row.className = "qualify-item qualify-item--imc";
    row.innerHTML = `
        <div class="qualify-item-main">
            <span class="qualify-item-label">IMC (calculado a partir do peso e da altura)</span>
            <span class="qualify-imc-value" id="qualifyImcValue">—</span>
        </div>
    `;
    return row;
}

// IMC a partir das medidas digitadas no modal; null enquanto peso ou altura estiverem vazios
function getTypedImc() {
    return computeImc(
        qualifyGroupsContainer.querySelector('input[name="peso_kg"]')?.value,
        qualifyGroupsContainer.querySelector('input[name="altura_cm"]')?.value
    );
}

// "Obesidade Grau I/II/III" quando o IMC indicar obesidade, senão null
function getObesityLabel() {
    const imc = getTypedImc();
    if (imc === null) return null;

    const label = classifyImc(imc);
    return label.startsWith("Obesidade") ? label : null;
}

function updateImcDisplay() {
    const imcLabel = document.getElementById("qualifyImcValue");
    if (!imcLabel) return;

    const imc = getTypedImc();
    imcLabel.textContent = imc === null
        ? "—"
        : `${imc.toFixed(1).replace(".", ",")} — ${classifyImc(imc)}`;
}

function renderQualifyInterviewGroups() {
    const fragment = document.createDocumentFragment();
    QUALIFY_INTERVIEW_GROUPS.forEach(group => fragment.appendChild(buildQualifyGroup(group)));
    qualifyGroupsContainer.appendChild(fragment);
}

// conta itens preenchidos: radios marcados + medidas com valor (a linha do IMC não entra, não tem data-item-key)
function countAnswered(scope) {
    const checkedRadios = scope.querySelectorAll('.qualify-item-toggle input[type="radio"]:checked').length;
    const filledMeasures = [...scope.querySelectorAll(".qualify-measure-input")]
        .filter(input => input.value.trim() !== "").length;

    return checkedRadios + filledMeasures;
}

function updateGroupProgress(groupEl) {
    const total = groupEl.querySelectorAll(".qualify-item[data-item-key]").length;
    const answered = countAnswered(groupEl);

    groupEl.querySelector("[data-group-status]").textContent = `${answered}/${total}`;
    groupEl.classList.toggle("qualify-group--complete", answered === total);
}

function updateOverallProgress() {
    qualifyProgressLabel.textContent = `${countAnswered(qualifyGroupsContainer)}/${QUALIFY_INTERVIEW_TOTAL_ITEMS} perguntas respondidas`;
}

// ---------- Parecer da Unimed ----------

// o que conta como preexistência: doença marcada "Sim", obesidade pelo IMC e comentários levados para
// a CPT. Juntos cobrem todo texto possível na CPT, que é só leitura. O backend confere a mesma regra
// em QualifyInterviewService.has_preexistence
function getPreexistenceReasons() {
    const reasons = [];

    const declared = qualifyGroupsContainer.querySelectorAll('.qualify-item-toggle input[value="true"]:checked').length;
    if (declared > 0) reasons.push(`${declared} resposta${declared > 1 ? "s" : ""} "Sim"`);

    const obesity = getObesityLabel();
    if (obesity) reasons.push(obesity);

    if (getCommentsForCpt()) reasons.push("comentários copiados para a CPT");

    return reasons;
}

// libera só os pareceres coerentes com a entrevista: sem preexistência não faz sentido um parecer
// "COM Preexistências", e com alguma não faz sentido o "SEM Preexistências"
function updateParecerOptions() {
    const reasons = getPreexistenceReasons();
    const blocked = reasons.length > 0 ? PARECER_SEM_PREEXISTENCIA : PARECER_COM_PREEXISTENCIA;

    parecerGroup.querySelectorAll('input[name="parecer_unimed"]').forEach(radio => {
        const isBlocked = blocked.includes(radio.value);

        radio.disabled = isBlocked;
        // se o questionário mudou depois da escolha, a opção que virou inválida é desmarcada
        if (isBlocked && radio.checked) radio.checked = false;
    });

    parecerHint.textContent = reasons.length > 0
        ? `Há preexistência (${reasons.join(", ")}) — o parecer "SEM Preexistências" fica indisponível.`
        : `Nenhuma preexistência declarada — os pareceres "COM Preexistências" ficam indisponíveis.`;
}

// a CPT e os pareceres disponíveis dependem das mesmas respostas, então mudam sempre juntos
function refreshCptAndParecer() {
    renderCptObservation();
    updateParecerOptions();
}

// ---------- Marcar tudo como Não ----------

function getQualifyRow(key) {
    return qualifyGroupsContainer.querySelector(`[data-item-key="${key}"]`);
}

// aplica uma resposta ("true", "false" ou null para sem resposta) e o detalhe em uma pergunta.
// Mexer no checked por código não dispara "change", então quem chama atualiza o resto da tela
function setQualifyAnswer(row, value, specification = "") {
    row.querySelectorAll('input[type="radio"]').forEach(radio => { radio.checked = radio.value === value; });

    const specInput = row.querySelector(".qualify-item-specification");
    specInput.hidden = value !== "true";
    specInput.value = specification;
    row.classList.remove("qualify-item--invalid");
}

// recalcula de uma vez tudo o que depende das respostas
function refreshQualifyInterviewUI() {
    qualifyGroupsContainer.querySelectorAll(".qualify-group").forEach(groupEl => {
        updateGroupProgress(groupEl);
        if (groupEl.classList.contains("qualify-group--complete")) groupEl.classList.remove("qualify-group--missing");
    });
    updateOverallProgress();
    refreshCptAndParecer();
}

function renderBulkNo() {
    const isApplied = bulkNoSnapshot !== null;

    bulkNoPanel.classList.toggle("qualify-bulk--applied", isApplied);
    bulkNoApplyButton.hidden = isApplied;
    bulkNoUndoButton.hidden = !isApplied;

    if (!isApplied) {
        bulkNoTitle.textContent = "Beneficiário sem preexistências?";
        bulkNoDescription.textContent = `Responde as ${QUALIFY_QUESTIONS.length} perguntas de uma vez. Peso e altura não mudam.`;
        return;
    }

    // peso e altura não têm Sim/Não, então continuam pendentes depois do atalho
    const missingMeasures = [...qualifyGroupsContainer.querySelectorAll(".qualify-measure-input")]
        .filter(input => input.value.trim() === "")
        .map(input => QUALIFY_ITEM_LABELS.get(input.name).toLowerCase());

    bulkNoTitle.textContent = `${QUALIFY_QUESTIONS.length} perguntas marcadas como Não`;
    bulkNoDescription.textContent = missingMeasures.length > 0
        ? `Falta informar ${missingMeasures.join(" e ")}.`
        : "";
}

function markAllAsNo() {
    bulkNoSnapshot = {
        answers: QUALIFY_QUESTIONS.map(({ key }) => {
            const row = getQualifyRow(key);
            return {
                key,
                value: row.querySelector('input[type="radio"]:checked')?.value ?? null,
                specification: row.querySelector(".qualify-item-specification").value,
            };
        }),
        parecer: parecerGroup.querySelector('input[name="parecer_unimed"]:checked')?.value ?? null,
    };

    QUALIFY_QUESTIONS.forEach(({ key }) => setQualifyAnswer(getQualifyRow(key), "false"));
    refreshQualifyInterviewUI();
    renderBulkNo();
    bulkNoUndoButton.focus({ preventScroll: true });
}

function undoMarkAllAsNo() {
    const { answers, parecer } = bulkNoSnapshot;
    bulkNoSnapshot = null;

    answers.forEach(({ key, value, specification }) => setQualifyAnswer(getQualifyRow(key), value, specification));
    refreshQualifyInterviewUI();

    // devolve o parecer que o atalho desmarcou, sem passar por cima de uma escolha feita depois dele
    if (parecer && !parecerGroup.querySelector('input[name="parecer_unimed"]:checked')) {
        const radio = parecerGroup.querySelector(`input[name="parecer_unimed"][value="${parecer}"]`);
        if (!radio.disabled) radio.checked = true;
    }

    renderBulkNo();
    bulkNoApplyButton.focus({ preventScroll: true });
}

// os dois botões ocupam o mesmo lugar: o segundo clique de um duplo clique cairia no outro botão
// e anularia o primeiro, por isso é ignorado
bulkNoApplyButton.addEventListener("click", (event) => {
    if (event.detail <= 1) markAllAsNo();
});
bulkNoUndoButton.addEventListener("click", (event) => {
    if (event.detail <= 1) undoMarkAllAsNo();
});

// desmarca tudo, esconde/limpa campos de detalhe e medidas e zera contadores (chamado toda vez que o modal abre)
function resetQualifyInterviewUI() {
    bulkNoSnapshot = null;
    qualifyGroupsContainer.querySelectorAll('input[type="radio"]').forEach(radio => { radio.checked = false; });
    qualifyGroupsContainer.querySelectorAll(".qualify-item-specification").forEach(input => {
        input.hidden = true;
        input.value = "";
    });
    qualifyGroupsContainer.querySelectorAll(".qualify-measure-input").forEach(input => { input.value = ""; });
    qualifyGroupsContainer.querySelectorAll(".qualify-item--invalid").forEach(row => row.classList.remove("qualify-item--invalid"));
    qualifyGroupsContainer.querySelectorAll(".qualify-group").forEach(groupEl => {
        groupEl.open = false;
        groupEl.classList.remove("qualify-group--missing");
        updateGroupProgress(groupEl);
    });
    updateImcDisplay();
    updateOverallProgress();
    refreshCptAndParecer();
    renderBulkNo();
}

// lê o estado atual dos toggles/medidas; retorna as respostas e a lista de itens pendentes ou inválidos
function collectQualifyInterviewAnswers() {
    const answers = {};
    const missing = [];

    QUALIFY_INTERVIEW_GROUPS.forEach(group => {
        group.items.forEach(item => {
            if (item.type === "measure") {
                const input = qualifyGroupsContainer.querySelector(`input[name="${item.key}"]`);
                const value = Number(input.value.trim());

                // vazio, não numérico ou fora da faixa esperada conta como pendente
                if (!input.value.trim() || Number.isNaN(value) || value < item.min || value > item.max) {
                    missing.push(item);
                } else {
                    answers[item.key] = value;
                }
                return;
            }

            const checked = qualifyGroupsContainer.querySelector(`input[name="${item.key}"]:checked`);
            if (!checked) {
                missing.push(item);
            } else {
                answers[item.key] = checked.value === "true";
            }
        });
    });

    return { answers, missing };
}

qualifyGroupsContainer.addEventListener("change", (event) => {
    const radio = event.target.closest('input[type="radio"]');
    if (!radio) return;

    const row = radio.closest(".qualify-item");
    const specInput = row.querySelector(".qualify-item-specification");
    const isYes = radio.value === "true";

    specInput.hidden = !isYes;
    if (!isYes) {
        row.classList.remove("qualify-item--invalid");
        specInput.value = "";
    }
    refreshCptAndParecer();

    const groupEl = row.closest(".qualify-group");
    groupEl.classList.remove("qualify-group--missing");
    updateGroupProgress(groupEl);
    updateOverallProgress();

    // resposta alterada na mão: desfazer o atalho agora apagaria essa edição
    bulkNoSnapshot = null;
    renderBulkNo();
});

qualifyGroupsContainer.addEventListener("input", (event) => {
    const measureInput = event.target.closest(".qualify-measure-input");
    if (measureInput) {
        const row = measureInput.closest(".qualify-item");
        row.classList.remove("qualify-item--invalid");
        row.closest(".qualify-group").classList.remove("qualify-group--missing");

        updateImcDisplay();
        updateGroupProgress(row.closest(".qualify-group"));
        updateOverallProgress();
        // a obesidade depende das medidas: muda a CPT e os pareceres disponíveis
        refreshCptAndParecer();
        renderBulkNo();
        return;
    }

    const specInput = event.target.closest(".qualify-item-specification");
    if (!specInput) return;

    const specRow = specInput.closest(".qualify-item");
    specRow.classList.remove("qualify-item--invalid");
    specRow.closest(".qualify-group").classList.remove("qualify-group--missing");

    renderCptObservation();
});

beneficiaryCommentsTextarea.addEventListener("input", refreshCptAndParecer);
commentsToCptCheckbox.addEventListener("change", refreshCptAndParecer);

orientadorGroup.addEventListener("change", () => {
    orientadorGroup.classList.remove("choice-group--missing");
});

parecerGroup.addEventListener("change", () => {
    parecerGroup.classList.remove("choice-group--missing");
});

renderQualifyInterviewGroups();
updateParecerOptions();

// Confere a sessão no backend: { user } quando está válida, { expired: true } quando venceu.
// Qualquer outra falha (rede, 500) vira exceção, porque aí relogar não resolveria
async function checkSession() {
    const response = await fetchWithAuth("/entrevista-adesao/me");

    // sem o cookie o backend redireciona para a tela de login; com o token vencido responde 401
    if (response.redirected || response.status === 401) return { expired: true };
    if (!response.ok) throw new Error(`Erro ${response.status} ao conferir a sessão`);

    const user = await response.json();
    if (!user?.id) throw new Error("Usuário logado sem id");

    return { user };
}

// A sessão é conferida ANTES de abrir: com ela vencida, o entrevistador só descobriria no envio,
// depois de responder todo o questionário
export async function openAnalyzeInterviewModal(applicationForm) {
    if (isCheckingSession) return;
    isCheckingSession = true;

    let session;
    try {
        session = await checkSession();
    } catch (error) {
        console.error("Erro ao conferir a sessão:", error);
        notyf.error("Não foi possível abrir a entrevista. Tente novamente.");
        isCheckingSession = false;
        return;
    }

    if (session.expired) {
        notyf.error("Sua sessão expirou. Entre novamente para continuar.");
        setTimeout(() => {
            // liberado aqui porque o "voltar" do navegador pode restaurar a página como estava
            isCheckingSession = false;
            window.location.href = LOGIN_URL;
        }, LOGIN_REDIRECT_DELAY_MS);
        return;
    }

    isCheckingSession = false;

    formIdLabel.textContent = applicationForm.id;
    renderBeneficiaryInfo(beneficiaryInfoGrid, applicationForm);
    renderScheduleInfo(scheduleInfoGrid, applicationForm);
    interviewAnalysisForm.reset();
    resetQualifyInterviewUI();
    orientadorGroup.classList.remove("choice-group--missing");
    parecerGroup.classList.remove("choice-group--missing");
    finalizeOverlay.hidden = true;
    pendingAnalysisData = null;

    // preenche os campos ocultos que vão junto no envio pro backend
    // o interviewer_id alimenta os DOIS registros que o backend grava na mesma transação
    // (a análise e o inserted_by da entrevista qualificada)
    applicationFormIdInput.value = applicationForm.id;
    interviewerIdInput.value = session.user.id;

    overlay.hidden = false;
    syncBodyScrollLock();
}

function submitForm() {
    interviewAnalysisForm.addEventListener("submit", async (e) => {
        e.preventDefault();

        // o backend usa o interviewer_id também como inserted_by da entrevista qualificada.
        // Vazio aqui viraria usuário 0 e estouraria violação de chave estrangeira já dentro da
        // transação, depois das 146 perguntas preenchidas
        const interviewerId = Number(interviewerIdInput.value);
        if (!Number.isInteger(interviewerId) || interviewerId <= 0) {
            notyf.error("Não foi possível identificar o usuário logado. Não recarregue a página, para não perder as respostas, e contate o suporte.");
            return;
        }

        // exige que todas as perguntas do questionário de saúde tenham sido respondidas
        const { answers: qualifyInterviewAnswers, missing } = collectQualifyInterviewAnswers();
        if (missing.length > 0) {
            notyf.error(`Responda todas as perguntas do questionário de saúde (${missing.length} pendente${missing.length > 1 ? "s" : ""}).`);

            // destaca as medidas pendentes/inválidas, que não têm o par Sim/Não pra sinalizar sozinhas
            missing.filter(item => item.type === "measure").forEach(item => {
                qualifyGroupsContainer.querySelector(`[data-item-key="${item.key}"]`)?.classList.add("qualify-item--invalid");
            });

            const firstMissingRow = qualifyGroupsContainer.querySelector(`[data-item-key="${missing[0].key}"]`);
            const firstMissingGroup = firstMissingRow?.closest(".qualify-group");
            if (firstMissingGroup) {
                firstMissingGroup.open = true;
                firstMissingGroup.classList.add("qualify-group--missing");
            }
            firstMissingRow?.scrollIntoView({ behavior: "smooth", block: "center" });
            return;
        }

        // doença marcada "Sim" exige especificação: é ela que vai para a declaração da CPT no contrato
        const missingSpecifications = [...qualifyGroupsContainer.querySelectorAll(".qualify-item-specification")]
            .filter(input => !input.hidden && !input.value.trim());
        if (missingSpecifications.length > 0) {
            const total = missingSpecifications.length;
            notyf.error(`Especifique as doenças marcadas como "Sim" (${total} pendente${total > 1 ? "s" : ""}).`);

            missingSpecifications.forEach(input => input.closest(".qualify-item").classList.add("qualify-item--invalid"));

            const firstMissingSpecification = missingSpecifications[0];
            const firstMissingGroup = firstMissingSpecification.closest(".qualify-group");
            firstMissingGroup.open = true;
            firstMissingGroup.classList.add("qualify-group--missing");
            firstMissingSpecification.scrollIntoView({ behavior: "smooth", block: "center" });
            firstMissingSpecification.focus({ preventScroll: true });
            return;
        }

        // exige a escolha do médico orientador
        const orientadorChecked = orientadorGroup.querySelector('input[name="escolha_medico_orientador"]:checked');
        if (!orientadorChecked) {
            notyf.error("Selecione uma opção em Escolha do Médico Orientador.");
            orientadorGroup.classList.add("choice-group--missing");
            orientadorGroup.scrollIntoView({ behavior: "smooth", block: "center" });
            return;
        }

        // exige o parecer da Unimed (as opções incompatíveis com o questionário já vêm desabilitadas)
        const parecerChecked = parecerGroup.querySelector('input[name="parecer_unimed"]:checked');
        if (!parecerChecked) {
            notyf.error("Selecione uma opção em Parecer.");
            parecerGroup.classList.add("choice-group--missing");
            parecerGroup.scrollIntoView({ behavior: "smooth", block: "center" });
            return;
        }

        // pega os dados do formulário
        const formData = new FormData(interviewAnalysisForm);

        // validação para remover espaços no inicio e final da string
        for (let [key, value] of formData.entries()) {
            if (typeof value === "string") {
                formData.set(key, value.trim());
            }
        }

        // monta o payload (remove as entradas soltas dos radios do questionário, da escolha do médico orientador
        // e do parecer, já consolidadas acima, a observação da entrevista qualificada e os comentários do
        // beneficiário — vai tudo aninhado dentro de qualify_interview)
        QUALIFY_ITEM_LABELS.forEach((_, key) => formData.delete(key));
        formData.delete("qualify_interview_observation");
        formData.delete("qualify_beneficiary_comments");
        formData.delete("escolha_medico_orientador");
        formData.delete("parecer_unimed");

        const data = Object.fromEntries(formData.entries());
        data.application_form_id = Number(data.application_form_id);
        data.interviewer_id = Number(data.interviewer_id);
        // regra de negócio: toda entrevista analisada é aprovada (o backend também força true)
        data.interview_approved = true;
        data.interview_reviewed_at = new Date().toISOString();
        data.qualify_interview = {
            ...qualifyInterviewAnswers,
            escolha_medico_orientador: orientadorChecked.value,
            parecer_unimed: parecerChecked.value,
            observation: qualifyObservationTextarea.value.trim(),
            beneficiary_comments: beneficiaryCommentsTextarea.value.trim(),
        };

        // só depois de passar por todas as validações acima é que pedimos a confirmação
        // final — dá chance do entrevistador voltar e revisar o questionário com o
        // beneficiário antes de realmente enviar
        pendingAnalysisData = data;

        // mesma regra de destino do backend (ApplicationFormInterviewService.analyze_interview)
        const goesToBackoffice = parecerChecked.value === "sem_preexistencias";
        finalizeToBackoffice.hidden = !goesToBackoffice;
        finalizeToManagement.hidden = goesToBackoffice;

        finalizeOverlay.hidden = false;
    });
}

// envia de fato a análise já confirmada no modal de finalização
async function sendAnalysis(data) {
    // trava o botão durante o envio: a constraint UNIQUE já barra a duplicata no banco,
    // isso só evita que um duplo clique vire um 409 desnecessário na cara do usuário
    setSubmitLoading(finalizeConfirmButton, true);

    try {
        const response = await fetchWithAuth("/entrevista-adesao/application-form-interviews", {
            method: "PUT",
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(data)
        });

        if (!response.ok) {
            const errorJSON = await response.json().catch(() => null);
            const backendMessage = errorJSON?.message;

            // 409: a entrevista já foi analisada. O backend fez rollback, então nada foi
            // gravado em duplicidade — mas insistir aqui não leva a lugar nenhum, então
            // fechamos os modais e recarregamos a tabela pra linha sair da lista
            if (response.status === 409) {
                notyf.error(backendMessage || "Esta entrevista já foi analisada.");
                closeFinalizeModal();
                closeModal();
                await populateAnalyzeInterviewTable();
                return;
            }

            // 400: mensagem de validação do backend, já escrita para o usuário. Mostra como
            // veio, fecha a confirmação e mantém o modal de análise aberto, preservando tudo
            // o que foi preenchido
            if (response.status === 400) {
                notyf.error(backendMessage || "Dados inválidos na análise da entrevista.");
                closeFinalizeModal();
                return;
            }

            // 500 e afins: a mensagem é texto cru de Python/Postgres, não vai para a tela
            console.error("Erro ao enviar a análise da entrevista:", response.status, backendMessage);
            notyf.error("Houve um erro ao enviar a análise. Tente novamente.");
            closeFinalizeModal();
            return;
        }

        closeFinalizeModal();
        closeModal();
        notyf.success("Análise da entrevista enviada com sucesso!");
        await populateAnalyzeInterviewTable();
    } catch (error) {
        // falha de rede ou erro ao processar a resposta
        console.error("Erro ao enviar a análise da entrevista:", error);
        notyf.error("Houve um erro ao enviar a análise. Tente novamente.");
        closeFinalizeModal();
    } finally {
        // reabilita sempre, para que o usuário consiga tentar de novo depois de um erro
        setSubmitLoading(finalizeConfirmButton, false);
    }
}

observationPresets.addEventListener("change", (event) => {
    const presetInput = event.target.closest("input[data-observation-text]");
    if (presetInput) toggleObservationPreset(presetInput.dataset.observationText, presetInput.checked);
});

observationTextarea.addEventListener("input", syncPresetsFromObservation);

closeButton.addEventListener("click", closeModal);
cancelButton.addEventListener("click", closeModal);
bindOverlayDismiss(overlay, closeModal);

finalizeCloseButton.addEventListener("click", closeFinalizeModal);
finalizeBackButton.addEventListener("click", closeFinalizeModal);
bindOverlayDismiss(finalizeOverlay, closeFinalizeModal);
finalizeConfirmButton.addEventListener("click", () => {
    if (pendingAnalysisData) sendAnalysis(pendingAnalysisData);
});

document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    // fecha só o modal de cima: se a confirmação estiver aberta, o de análise continua
    if (!finalizeOverlay.hidden) {
        closeFinalizeModal();
    } else if (!overlay.hidden) {
        closeModal();
    }
});

document.addEventListener("DOMContentLoaded", () => {
    submitForm();
})
