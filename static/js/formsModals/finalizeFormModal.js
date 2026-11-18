import { fetchWithAuth } from "../utils/apiHelper.js";
import { escapeHtml, formatAge, renderCommercialTags } from "../utils/detailsView.js";
import { textOrDash, isDependent, getInitials } from "../utils/formCardsView.js";
import { setSubmitLoading } from "../utils/submitLoading.js";
import { bindOverlayDismiss } from "../utils/modalOverlay.js";
import { syncBodyScrollLock } from "../utils/modalControl.js";
import { openViewFormModal } from "./viewFormModal.js";

const overlay = document.getElementById("finalizeFormModalOverlay");
const idLabel = document.getElementById("finalizeFormModalId");
const content = document.getElementById("finalizeFormModalContent");
const warning = document.getElementById("finalizeFormWarning");
const ackCheckbox = document.getElementById("finalizeFormAck");
const closeButton = document.getElementById("finalizeFormModalClose");
const cancelButton = document.getElementById("finalizeFormModalCancel");
const confirmButton = document.getElementById("finalizeFormModalConfirm");

// status em que o backend aceita o POST /finalize (5. Aguardando Cadastro no Backoffice)
const STATUS_AWAITING_BACKOFFICE = 5;

// cada abertura ganha um número; a resposta dos responsáveis só vale se ainda for da abertura atual
let openRequestId = 0;
let currentApplicationFormId = null;
let onFinalizedCallback = null;
// a ficha carregou e ainda está no status 5: só então o checkbox libera a confirmação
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

function renderBeneficiary(form) {
    const dependent = isDependent(form);
    const age = formatAge(form.beneficiary_birth_date);

    const facts = [
        renderFact("Plano", textOrDash(form.plan_type)),
        renderFact("Contratação", textOrDash(form.contract_type)),
        renderFact("Inclusão", `${textOrDash(form.inclusion_type)} em ${textOrDash(form.inclusion_date, "date")}`),
        renderFact("Consultor", textOrDash(form.consultant_name)),
    ];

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
    onFinalizedCallback = null;
}

// `form` é a ficha como veio da listagem (GET /application-forms), que já traz todos os dados
// do beneficiário; só os responsáveis pela inclusão são buscados ao abrir
export async function openFinalizeFormModal(form, { onFinalized } = {}) {
    openRequestId += 1;
    const requestId = openRequestId;

    currentApplicationFormId = form.id;
    onFinalizedCallback = onFinalized || null;

    idLabel.textContent = form.id;
    content.innerHTML = renderBeneficiary(form) + renderResponsibles(undefined);
    ackCheckbox.checked = false;
    setConfirmable(false);

    overlay.hidden = false;
    syncBodyScrollLock();
    // a ação é irreversível: o foco começa na saída segura, não no botão de finalizar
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
        setConfirmable(form.form_status_id === STATUS_AWAITING_BACKOFFICE);
    } catch (error) {
        if (requestId !== openRequestId) return;

        updateResponsibles(null);
        notyf.error(error.message || "Houve um erro ao carregar os responsáveis pela inclusão");
    }
}

confirmButton.addEventListener("click", async () => {
    if (!currentApplicationFormId || !canConfirm || !ackCheckbox.checked || isSubmitting) return;

    isSubmitting = true;
    ackCheckbox.disabled = true;
    setSubmitLoading(confirmButton, true, "Finalizando...");

    try {
        const response = await fetchWithAuth(`/entrevista-adesao/application-forms/${currentApplicationFormId}/finalize`, {
            method: "POST",
        });

        if (!response.ok) {
            const errorJSON = await response.json().catch(() => null);
            const error = new Error(errorJSON?.message || "Erro ao finalizar o cadastro");
            error.status = response.status;
            throw error;
        }

        const callback = onFinalizedCallback;

        setSubmitLoading(confirmButton, false);
        isSubmitting = false;
        closeModal();

        notyf.success("Cadastro finalizado com sucesso");
        // o formulário continua na lista, agora como Finalizado
        await callback?.();
    } catch (error) {
        notyf.error(error.message || "Houve um erro ao finalizar o cadastro");
        setSubmitLoading(confirmButton, false);
        isSubmitting = false;

        // 409: a ficha saiu do status 5 depois que a lista foi carregada (outra pessoa já
        // finalizou, por exemplo). Fecha e recarrega a lista para refletir o status atual
        if (error.status === 409) {
            const callback = onFinalizedCallback;
            closeModal();
            await callback?.();
            return;
        }

        ackCheckbox.disabled = !canConfirm;
        syncConfirmButton();
    }
});

ackCheckbox.addEventListener("change", syncConfirmButton);

content.addEventListener("click", (event) => {
    if (!event.target.closest("[data-action='view-form']")) return;

    const applicationFormId = currentApplicationFormId;
    closeModal();
    openViewFormModal(applicationFormId);
});

closeButton.addEventListener("click", closeModal);
cancelButton.addEventListener("click", closeModal);
bindOverlayDismiss(overlay, closeModal);
document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !overlay.hidden) closeModal();
});
