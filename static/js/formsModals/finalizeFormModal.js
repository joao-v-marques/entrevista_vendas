import { fetchWithAuth } from "../utils/apiHelper.js";
import { escapeHtml, formatAge, renderCommercialTags } from "../utils/detailsView.js";
import { textOrDash, isDependent, getInitials } from "../utils/formCardsView.js";
import { setSubmitLoading } from "../utils/submitLoading.js";
import { bindOverlayDismiss } from "../utils/modalOverlay.js";
import { syncBodyScrollLock } from "../utils/modalControl.js";
import { openViewFormModal } from "./viewFormModal.js";
import { openReturnModal } from "../auditReturnModals/auditReturnModals.js";
import { renderReturnRound } from "../utils/auditReturns.js";
import { PRE_BILLING_STATUS_ID, PRE_BILLING_OBSERVATION_MAX_LENGTH } from "../utils/preBilling.js";

// Modal de conferência das três últimas etapas da ficha: concluir o cadastro no Backoffice (5 -> 13), confirmar a
// auditoria do cadastro (13 -> 16) e confirmar o Faturamento Pré (16 -> 6). O que se confere é o mesmo; mudam os
// textos, a rota e, no Faturamento Pré, os dados de cobrança e a observação opcional.

const overlay = document.getElementById("finalizeFormModalOverlay");
const dialog = overlay.querySelector(".modal--finalize");
const body = overlay.querySelector(".finalize-body");
const columns = overlay.querySelector(".finalize-columns");
const titleLabel = document.getElementById("finalizeFormModalTitle");
const idLabel = document.getElementById("finalizeFormModalId");
const content = document.getElementById("finalizeFormModalContent");
const warning = document.getElementById("finalizeFormWarning");
const warningText = document.getElementById("finalizeFormWarningText");
const ackCheckbox = document.getElementById("finalizeFormAck");
const ackLabel = document.getElementById("finalizeFormAckLabel");
const closeButton = document.getElementById("finalizeFormModalClose");
const cancelButton = document.getElementById("finalizeFormModalCancel");
const confirmButton = document.getElementById("finalizeFormModalConfirm");
// só na auditoria: "Encontrei pendências" troca a confirmação pela devolução da ficha
const returnButton = document.getElementById("finalizeFormModalReturn");
// só no Faturamento Pré: observação opcional gravada junto com a confirmação
const observationSection = document.getElementById("finalizeFormObservationSection");
const observationInput = document.getElementById("finalizeFormObservation");
observationInput.maxLength = PRE_BILLING_OBSERVATION_MAX_LENGTH;

// requiredStatusId é o status em que o backend aceita o POST de cada etapa
const STEPS = {
    // 5. Aguardando Cadastro no Backoffice -> 13. Aguardando Auditoria do Cadastro
    finalize: {
        requiredStatusId: 5,
        endpoint: "finalize",
        title: "Concluir cadastro no Backoffice",
        warningHtml: `Ao concluir, a ficha sai da fila do Backoffice e passa para <strong>Aguardando Auditoria do
            Cadastro</strong>. Ela só será finalizada depois da auditoria e do Faturamento Pré. Confira se os dados
            acima batem com o cadastro feito no TOTVS antes de continuar.`,
        ackText: "Conferi os dados e o cadastro já foi feito no TOTVS.",
        confirmText: "Concluir cadastro",
        loadingText: "Concluindo...",
        successMessage: "Cadastro concluído e enviado para auditoria",
        errorMessage: "Erro ao concluir o cadastro",
    },
    // 13. Aguardando Auditoria do Cadastro -> 16. Aguardando Faturamento Pré
    audit: {
        requiredStatusId: 13,
        endpoint: "confirm-audit",
        title: "Confirmar auditoria do cadastro",
        warningHtml: `Ao confirmar, a ficha passa para <strong>Aguardando Faturamento Pré</strong> e não poderá mais ser
            devolvida para correção nem cancelada. Se encontrar alguma divergência, corrija o cadastro no TOTVS antes
            de continuar.`,
        ackText: "Conferi os dados cadastrados no TOTVS e eles estão corretos.",
        confirmText: "Confirmar auditoria",
        loadingText: "Confirmando...",
        successMessage: "Auditoria confirmada e ficha enviada para o Faturamento Pré",
        errorMessage: "Erro ao confirmar a auditoria do cadastro",
    },
    // 16. Aguardando Faturamento Pré -> 6. Finalizado
    preBilling: {
        requiredStatusId: PRE_BILLING_STATUS_ID,
        endpoint: "confirm-pre-billing",
        title: "Confirmar Faturamento Pré",
        warningHtml: `Ao confirmar, a ficha passa para <strong>Finalizado</strong> e não poderá mais ser editada.
            Confira os dados acima antes de continuar.`,
        ackText: "Conferi os dados e o Faturamento Pré desta ficha está concluído.",
        confirmText: "Confirmar faturamento",
        loadingText: "Confirmando...",
        successMessage: "Faturamento Pré confirmado e ficha finalizada com sucesso",
        errorMessage: "Erro ao confirmar o Faturamento Pré",
    },
};

// cada abertura ganha um número; a resposta dos responsáveis só vale se ainda for da abertura atual
let openRequestId = 0;
let currentStep = null;
let currentApplicationFormId = null;
let currentForm = null;
let onConfirmedCallback = null;
// a ficha carregou e ainda está no status da etapa: só então o checkbox libera a confirmação
let canConfirm = false;
// enquanto o POST está em andamento o modal não fecha
let isSubmitting = false;

/* ============================================================
   Renderização
   ============================================================ */

function renderFact(label, value) {
    return `
        <div class="finalize-fact">
            <dt>${escapeHtml(label)}</dt>
            <dd>${value}</dd>
        </div>`;
}

function renderBeneficiary(form, step) {
    const dependent = isDependent(form);
    const age = formatAge(form.beneficiary_birth_date);

    const facts = [
        renderFact("Plano", textOrDash(form.plan_type)),
        renderFact("Contratação", textOrDash(form.contract_type)),
        renderFact("Inclusão", `${textOrDash(form.inclusion_type)} em ${textOrDash(form.inclusion_date, "date")}`),
        renderFact("Consultor", textOrDash(form.consultant_name)),
    ];

    if (step === STEPS.preBilling) {
        facts.push(
            renderFact("Vencimento", textOrDash(form.expiration_month)),
            renderFact("E-mail de cobrança", textOrDash(form.billing_email)),
        );
    }

    // dependente precisa ser conferido junto com o titular a que está vinculado
    if (dependent) {
        facts.push(
            renderFact("Titular", textOrDash(form.secondary_beneficiary_primary_name)),
            renderFact("Parentesco", textOrDash(form.secondary_beneficiary_kinship)),
        );
    }

    return `
        <section class="finalize-beneficiary" aria-label="Beneficiário">
            <div class="finalize-beneficiary-head">
                <span class="finalize-avatar" aria-hidden="true">${escapeHtml(getInitials(form.beneficiary_name))}</span>
                <div class="finalize-beneficiary-id">
                    <p class="finalize-beneficiary-name">${textOrDash(form.beneficiary_name)}</p>
                    <p class="finalize-beneficiary-meta">
                        CPF <strong>${textOrDash(form.beneficiary_cpf, "cpf")}</strong>
                        <span aria-hidden="true">·</span>
                        ${escapeHtml(age)}${form.beneficiary_birth_date ? ` (nasc. ${textOrDash(form.beneficiary_birth_date, "date")})` : ""}
                    </p>
                    <div class="finalize-beneficiary-tags">
                        <span class="pill ${dependent ? "pill--amber" : "pill--green"}">${textOrDash(form.beneficiary_type, "beneficiaryType")}</span>
                        ${renderCommercialTags(form)}
                    </div>
                </div>
            </div>
            <dl class="finalize-facts">${facts.join("")}</dl>
            <button type="button" class="finalize-view-link" data-action="view-form">
                Ver ficha completa
            </button>
        </section>`;
}

// responsibles: undefined = carregando, null = falhou, array = carregado
function renderResponsiblesBody(responsibles) {
    if (responsibles === undefined) {
        return `<p class="finalize-empty finalize-empty--loading">Carregando responsáveis...</p>`;
    }
    if (responsibles === null) {
        return `<p class="finalize-empty finalize-empty--error">Não foi possível carregar os responsáveis pela inclusão. Feche e abra novamente para tentar de novo.</p>`;
    }
    if (responsibles.length === 0) {
        return `<p class="finalize-empty">Nenhum responsável pela inclusão cadastrado.</p>`;
    }

    return `
        <ul class="finalize-responsibles">
            ${responsibles.map(responsible => `
                <li class="finalize-responsible">
                    <span class="finalize-responsible-name">${textOrDash(responsible.name)}</span>
                    <span class="finalize-responsible-cpf">${textOrDash(responsible.cpf, "cpf")}</span>
                    <span class="finalize-responsible-extra">${textOrDash(responsible.marital_state)} · ${textOrDash(responsible.profession)}</span>
                </li>`).join("")}
        </ul>`;
}

function renderResponsibles(responsibles) {
    const count = Array.isArray(responsibles) && responsibles.length > 0
        ? `<span class="finalize-count">${responsibles.length}</span>`
        : "";

    return `
        <section class="finalize-section" aria-labelledby="finalizeResponsiblesTitle" aria-busy="${responsibles === undefined}">
            <h3 class="finalize-section-title" id="finalizeResponsiblesTitle">
                Responsáveis pela inclusão
                ${count}
            </h3>
            ${renderResponsiblesBody(responsibles)}
        </section>`;
}

// ficha que já foi devolvida e voltou corrigida: a última rodada no topo, para o auditor conferir exatamente
// o que foi pedido e o que foi corrigido. rounds: undefined = carregando, null = falhou, array = carregado
function renderRecheck(rounds, total) {
    const title = `Reenviada após ${total} ${total === 1 ? "devolução" : "devoluções"}`;
    let body;

    if (rounds === undefined) body = `<p class="finalize-empty finalize-empty--loading">Carregando a última devolução...</p>`;
    else if (rounds === null || rounds.length === 0) body = `<p class="finalize-empty finalize-empty--error">Não foi possível carregar a última devolução. Ela continua na aba Auditoria da ficha completa.</p>`;
    else body = renderReturnRound(rounds[0], { number: rounds.length, headingLevel: 4 });

    return `
        <section class="finalize-recheck" aria-label="${escapeHtml(title)}" aria-busy="${rounds === undefined}">
            <h3 class="finalize-recheck-title">${escapeHtml(title)}</h3>
            <p class="finalize-recheck-hint">Confira se o que foi pedido na última devolução está correto no TOTVS.</p>
            ${body}
        </section>`;
}

function updateRecheck(rounds, total) {
    const section = content.querySelector(".finalize-recheck");
    if (section) section.outerHTML = renderRecheck(rounds, total);
}

// só a seção de responsáveis depende do servidor; o beneficiário já está na tela
function updateResponsibles(responsibles) {
    const section = content.querySelector(".finalize-section");
    if (section) section.outerHTML = renderResponsibles(responsibles);
}

function setConfirmable(value) {
    canConfirm = value;
    ackCheckbox.disabled = !value;
    warning.classList.toggle("is-inactive", !value);
    syncConfirmButton();
}

function syncConfirmButton() {
    confirmButton.disabled = !(canConfirm && ackCheckbox.checked) || isSubmitting;
}

/* ============================================================
   Abertura, fechamento e confirmação
   ============================================================ */

function closeModal() {
    if (isSubmitting) return;

    overlay.hidden = true;
    syncBodyScrollLock();
    // invalida uma resposta dos responsáveis que ainda esteja a caminho
    openRequestId += 1;
    currentApplicationFormId = null;
    currentForm = null;
    onConfirmedCallback = null;
}

// o rótulo do botão é buscado a cada abertura: o setSubmitLoading recria o conteúdo do botão
function renderStepTexts(step) {
    titleLabel.textContent = step.title;
    warningText.innerHTML = step.warningHtml;
    ackLabel.textContent = step.ackText;
    document.getElementById("finalizeFormModalConfirmLabel").textContent = step.confirmText;
}

// `form` é a ficha como veio da listagem (GET /application-forms), que já traz todos os dados
// do beneficiário; só os responsáveis pela inclusão são buscados ao abrir
async function openModal(step, form, onConfirmed) {
    openRequestId += 1;
    const requestId = openRequestId;

    currentStep = step;
    currentApplicationFormId = form.id;
    currentForm = form;
    onConfirmedCallback = onConfirmed || null;

    const isAudit = step === STEPS.audit;
    const isPreBilling = step === STEPS.preBilling;
    const previousReturns = isAudit ? Number(form.audit_returns_count) || 0 : 0;
    returnButton.hidden = !isAudit;
    returnButton.disabled = false;

    observationSection.hidden = !isPreBilling;
    observationInput.value = "";
    observationInput.disabled = false;

    // a auditoria e o Faturamento Pré usam o layout largo, em colunas; concluir cadastro segue na coluna única
    dialog.classList.toggle("modal--finalize-wide", isAudit || isPreBilling);
    dialog.classList.toggle("has-recheck", previousReturns > 0);
    dialog.classList.toggle("has-observation", isPreBilling);

    renderStepTexts(step);
    idLabel.textContent = form.id;
    content.innerHTML = `
        ${previousReturns > 0 ? renderRecheck(undefined, previousReturns) : ""}
        <div class="finalize-side">
            ${renderBeneficiary(form, step)}
            ${renderResponsibles(undefined)}
        </div>`;

    if (previousReturns > 0) loadRecheck(form.id, requestId, previousReturns);
    ackCheckbox.checked = false;
    setConfirmable(false);

    overlay.hidden = false;
    // os elementos são os mesmos entre uma abertura e outra e guardariam a rolagem da ficha anterior
    body.scrollTop = 0;
    columns.scrollTop = 0;
    syncBodyScrollLock();
    // a ação é irreversível: o foco começa na saída segura, não no botão de confirmar
    cancelButton.focus();

    try {
        const response = await fetchWithAuth(`/entrevista-adesao/application-forms/${form.id}/responsibles`);

        if (!response.ok) {
            const errorJSON = await response.json().catch(() => null);
            throw new Error(errorJSON?.message || "Erro ao carregar os responsáveis pela inclusão");
        }

        const responsibles = await response.json();
        if (requestId !== openRequestId) return;

        updateResponsibles(responsibles);
        // a ciência só libera depois que tudo o que precisa ser conferido está na tela
        setConfirmable(form.form_status_id === step.requiredStatusId);
    } catch (error) {
        if (requestId !== openRequestId) return;

        updateResponsibles(null);
        notyf.error(error.message || "Houve um erro ao carregar os responsáveis pela inclusão");
    }
}

async function loadRecheck(applicationFormId, requestId, total) {
    try {
        const response = await fetchWithAuth(`/entrevista-adesao/application-forms/${applicationFormId}/audit-returns`);
        if (!response.ok) throw new Error();

        const rounds = await response.json();
        if (requestId !== openRequestId) return;

        updateRecheck(rounds, total);
    } catch {
        if (requestId !== openRequestId) return;
        updateRecheck(null, total);
    }
}

export function openFinalizeFormModal(form, { onConfirmed } = {}) {
    return openModal(STEPS.finalize, form, onConfirmed);
}

export function openAuditFormModal(form, { onConfirmed } = {}) {
    return openModal(STEPS.audit, form, onConfirmed);
}

export function openPreBillingFormModal(form, { onConfirmed } = {}) {
    return openModal(STEPS.preBilling, form, onConfirmed);
}

confirmButton.addEventListener("click", async () => {
    if (!currentApplicationFormId || !canConfirm || !ackCheckbox.checked || isSubmitting) return;

    const step = currentStep;

    // só o Faturamento Pré envia corpo; as outras etapas gravam apenas quem confirmou, que vem do token
    const options = { method: "POST" };
    if (step === STEPS.preBilling) {
        options.headers = { "Content-Type": "application/json" };
        options.body = JSON.stringify({ observation: observationInput.value.trim() });
    }

    isSubmitting = true;
    ackCheckbox.disabled = true;
    observationInput.disabled = true;
    returnButton.disabled = true;
    setSubmitLoading(confirmButton, true, step.loadingText);

    try {
        const response = await fetchWithAuth(`/entrevista-adesao/application-forms/${currentApplicationFormId}/${step.endpoint}`, options);

        if (!response.ok) {
            const errorJSON = await response.json().catch(() => null);
            const error = new Error(errorJSON?.message || step.errorMessage);
            error.status = response.status;
            throw error;
        }

        const callback = onConfirmedCallback;

        setSubmitLoading(confirmButton, false);
        isSubmitting = false;
        closeModal();

        notyf.success(step.successMessage);
        // o formulário continua na lista, agora no status seguinte
        await callback?.();
    } catch (error) {
        notyf.error(error.message || step.errorMessage);
        setSubmitLoading(confirmButton, false);
        isSubmitting = false;
        returnButton.disabled = false;
        observationInput.disabled = false;

        // 409: a ficha saiu do status da etapa depois que a lista foi carregada (outra pessoa já
        // confirmou, por exemplo). Fecha e recarrega a lista para refletir o status atual
        if (error.status === 409) {
            const callback = onConfirmedCallback;
            closeModal();
            await callback?.();
            return;
        }

        ackCheckbox.disabled = !canConfirm;
        syncConfirmButton();
    }
});

ackCheckbox.addEventListener("change", syncConfirmButton);

returnButton.addEventListener("click", () => {
    if (isSubmitting || !currentForm) return;

    const form = currentForm;
    const callback = onConfirmedCallback;
    closeModal();
    openReturnModal(form, { onDone: callback });
});

content.addEventListener("click", (event) => {
    if (!event.target.closest("[data-action='view-form']")) return;

    const applicationFormId = currentApplicationFormId;
    const callback = onConfirmedCallback;
    closeModal();
    // a ficha pode mudar pela visualização (cancelamento): quem abriu este modal recarrega a lista
    openViewFormModal(applicationFormId, { onChanged: callback });
});

closeButton.addEventListener("click", closeModal);
cancelButton.addEventListener("click", closeModal);
bindOverlayDismiss(overlay, closeModal);
document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !overlay.hidden) closeModal();
});
