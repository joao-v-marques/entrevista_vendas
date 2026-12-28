import { fetchWithAuth, getErrorMessage } from "../utils/apiHelper.js";
import { escapeHtml, formatValue } from "../utils/detailsView.js";
import { setSubmitLoading } from "../utils/submitLoading.js";
import { bindOverlayDismiss } from "../utils/modalOverlay.js";
import { syncBodyScrollLock } from "../utils/modalControl.js";
import { getStage, renderStageTrail, formatTimeAgo, WITHDRAWABLE_STATUS_IDS } from "../utils/formStages.js";

// Modais do cancelamento da ficha: registrar (status 1/2/3/4/5/13/15 -> 14) e retomar (14 -> etapa em
// que estava). Usados na listagem de formulários, no modal de visualização e na tela de cancelamentos, então
// o markup é criado aqui mesmo, uma vez por página, em vez de repetido em cada template.
//
// `form` é qualquer objeto com id, beneficiary_name, beneficiary_cpf, consultant_name e form_status_id
// (a ficha da listagem ou os dados da ficha que vêm junto do cancelamento).

// espelha OBSERVATION_MAX_LENGTH de services/application_form_withdrawals_services.py
const OBSERVATION_MAX_LENGTH = 2000;

// na auditoria (13) e devolvida por ela para correção (15) o cadastro já foi feito no TOTVS e não é
// desfeito por este sistema
const AUDIT_STATUS_ID = 13;
const RETURNED_STATUS_ID = 15;
const TOTVS_STATUS_IDS = [AUDIT_STATUS_ID, RETURNED_STATUS_ID];

const ICON_CLOSE = `<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" /></svg>`;
const ICON_ALERT = `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 1.8l6.4 11.4H1.6L8 1.8z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M8 6.3v3.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="8" cy="11.4" r=".8" fill="currentColor"/></svg>`;

/* ============================================================
   Markup
   ============================================================ */

function createModal({ id, titleId, title, confirmId, confirmClass, confirmLabel, confirmIcon }) {
    const overlay = document.createElement("div");
    overlay.className = "modal-overlay wd-overlay";
    overlay.id = id;
    overlay.hidden = true;

    overlay.innerHTML = `
        <div class="modal modal--withdrawal" role="dialog" aria-modal="true" aria-labelledby="${titleId}">
            <div class="modal-header">
                <div class="wd-heading">
                    <h2 class="modal-title" id="${titleId}">${title}</h2>
                    <p class="wd-subtitle" data-ref="subtitle"></p>
                </div>
                <button type="button" class="modal-close" data-ref="close" aria-label="Fechar">${ICON_CLOSE}</button>
            </div>
            <div class="modal-body wd-body" data-ref="body"></div>
            <div class="modal-footer">
                <button type="button" class="btn btn--ghost" data-ref="cancel">Voltar</button>
                <button type="button" class="btn ${confirmClass}" id="${confirmId}" data-ref="confirm" disabled>
                    ${confirmIcon}
                    <span>${confirmLabel}</span>
                </button>
            </div>
        </div>`;

    document.body.appendChild(overlay);

    const ref = name => overlay.querySelector(`[data-ref="${name}"]`);

    return {
        overlay,
        subtitle: ref("subtitle"),
        body: ref("body"),
        closeButton: ref("close"),
        cancelButton: ref("cancel"),
        confirmButton: ref("confirm"),
    };
}

function renderWho(form) {
    return `
        <div class="wd-who">
            <p class="wd-who-name">${escapeHtml(form.beneficiary_name || "—")}</p>
            <p class="wd-who-meta">
                <span>CPF <strong>${escapeHtml(formatValue(form.beneficiary_cpf, "cpf"))}</strong></span>
                <span>Consultor <strong>${escapeHtml(form.consultant_name || "—")}</strong></span>
            </p>
        </div>`;
}

function renderObservationField({ id, label, placeholder }) {
    return `
        <div class="form-group wd-observation">
            <div class="wd-observation-head">
                <label class="form-label" for="${id}">${label}</label>
                <span class="wd-counter" data-counter-for="${id}" aria-live="polite">0/${OBSERVATION_MAX_LENGTH}</span>
            </div>
            <textarea id="${id}" class="textarea" rows="3" maxlength="${OBSERVATION_MAX_LENGTH}" placeholder="${placeholder}"></textarea>
        </div>`;
}

function bindCounter(container, textareaId) {
    const textarea = container.querySelector(`#${textareaId}`);
    const counter = container.querySelector(`[data-counter-for="${textareaId}"]`);

    const update = () => {
        counter.textContent = `${textarea.value.length}/${OBSERVATION_MAX_LENGTH}`;
        counter.classList.toggle("is-near-limit", textarea.value.length > OBSERVATION_MAX_LENGTH * 0.9);
    };

    textarea.addEventListener("input", update);
    update();

    return textarea;
}

// os dois modais compartilham o ciclo de vida: abre, trava o fundo, fecha por X/Voltar/Esc/clique fora
// (menos durante o envio) e devolve o foco a quem abriu
function bindLifecycle(modal, state, onClose) {
    const close = () => {
        if (state.isSubmitting) return;

        modal.overlay.hidden = true;
        syncBodyScrollLock();
        state.openRequestId += 1;
        state.form = null;
        state.onDone = null;
        onClose?.();

        if (state.returnFocus && document.contains(state.returnFocus)) state.returnFocus.focus();
        state.returnFocus = null;
    };

    modal.closeButton.addEventListener("click", close);
    modal.cancelButton.addEventListener("click", close);
    bindOverlayDismiss(modal.overlay, close);
    // na fase de captura e interrompendo a propagação: o modal pode abrir por cima do de visualização,
    // e o Esc deve fechar só o de cima
    document.addEventListener("keydown", (event) => {
        if (event.key !== "Escape" || modal.overlay.hidden) return;

        event.stopImmediatePropagation();
        close();
    }, true);

    return close;
}

function show(modal, state) {
    state.returnFocus = document.activeElement;
    modal.overlay.hidden = false;
    syncBodyScrollLock();
}

/* ============================================================
   Registrar cancelamento
   ============================================================ */

let withdrawModal = null;
const withdrawState = { openRequestId: 0, form: null, onDone: null, isSubmitting: false, returnFocus: null };
let closeWithdrawModal = null;

function ensureWithdrawModal() {
    if (withdrawModal) return withdrawModal;

    withdrawModal = createModal({
        id: "withdrawModalOverlay",
        titleId: "withdrawModalTitle",
        title: "Registrar cancelamento",
        confirmId: "withdrawModalConfirm",
        confirmClass: "btn--danger",
        confirmLabel: "Registrar cancelamento",
        confirmIcon: `<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M5.5 3.5v9M10.5 3.5v9" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`,
    });

    closeWithdrawModal = bindLifecycle(withdrawModal, withdrawState);

    // seleção do motivo e ciência da auditoria liberam o botão
    withdrawModal.body.addEventListener("change", syncWithdrawConfirm);
    withdrawModal.confirmButton.addEventListener("click", submitWithdraw);

    return withdrawModal;
}

function isOtherReason(reason) {
    return String(reason.name || "").trim().toLowerCase() === "outro";
}

function renderReasonsBody(reasons) {
    if (reasons === undefined) {
        return `<p class="wd-reasons-status">Carregando motivos...</p>`;
    }
    if (reasons === null) {
        return `<p class="wd-reasons-status wd-reasons-status--error">Não foi possível carregar os motivos. Feche e abra novamente para tentar de novo.</p>`;
    }
    if (reasons.length === 0) {
        return `<p class="wd-reasons-status wd-reasons-status--error">Nenhum motivo de cancelamento ativo. Um administrador precisa cadastrar os motivos em Configurações.</p>`;
    }

    return `
        <div class="wd-reasons">
            ${reasons.map(reason => `
                <label class="wd-reason">
                    <input type="radio" name="withdrawal_reason_id" value="${escapeHtml(reason.id)}">
                    <span class="wd-reason-mark" aria-hidden="true"></span>
                    <span class="wd-reason-name">${escapeHtml(reason.name)}</span>
                </label>`).join("")}
        </div>`;
}

function renderWithdrawBody(form) {
    const stage = getStage(form.form_status_id);
    const isAudit = TOTVS_STATUS_IDS.includes(Number(form.form_status_id));
    const isReturned = Number(form.form_status_id) === RETURNED_STATUS_ID;

    return `
        ${renderWho(form)}

        <section class="wd-block" aria-labelledby="withdrawStageTitle">
            <h3 class="wd-block-title" id="withdrawStageTitle">Etapa atual</h3>
            ${renderStageTrail(form.form_status_id, { caption: "Para aqui" })}
            <p class="wd-hint">
                A ficha fica pausada e não pode ser editada. Se o processo for reaberto, ela pode ser retomada
                e volta para <strong>${escapeHtml(stage?.name || "a etapa atual")}</strong>.
            </p>
        </section>

        <div class="wd-decision">
            <fieldset class="wd-block wd-reasons-fieldset" aria-busy="true">
                <legend class="wd-block-title">Qual o motivo do cancelamento?</legend>
                <div data-ref="reasons">${renderReasonsBody(undefined)}</div>
            </fieldset>

            ${renderObservationField({
                id: "withdrawObservation",
                label: "Detalhes (opcional)",
                placeholder: "Ex.: fechou com outra operadora por um valor menor",
            })}
        </div>

        ${isAudit ? `
            <div class="wd-alert wd-alert--danger" role="note">
                <div class="wd-alert-text">
                    <div class="wd-alert-head">${ICON_ALERT}<strong>O cadastro já foi feito no TOTVS</strong></div>
                    <p>${isReturned ? "A ficha foi devolvida pela auditoria para correção" : "A ficha está na auditoria"}.
                    O cancelamento da ficha não desfaz o cadastro no TOTVS: ele precisa ser desfeito manualmente por quem tem acesso.</p>
                </div>
                <label class="wd-ack">
                    <input type="checkbox" data-ref="ack">
                    <span>Estou ciente de que o cadastro no TOTVS precisa ser desfeito manualmente.</span>
                </label>
            </div>` : ""}`;
}

function getSelectedReasonId() {
    return withdrawModal.body.querySelector("input[name='withdrawal_reason_id']:checked")?.value || null;
}

function syncWithdrawConfirm() {
    const ack = withdrawModal.body.querySelector("[data-ref='ack']");
    const ready = Boolean(getSelectedReasonId()) && (!ack || ack.checked);

    withdrawModal.confirmButton.disabled = !ready || withdrawState.isSubmitting;
}

export async function openWithdrawModal(form, { onDone } = {}) {
    const modal = ensureWithdrawModal();

    if (!WITHDRAWABLE_STATUS_IDS.includes(Number(form.form_status_id))) {
        notyf.error("Só é possível registrar o cancelamento de fichas em andamento");
        return;
    }

    withdrawState.openRequestId += 1;
    const requestId = withdrawState.openRequestId;
    withdrawState.form = form;
    withdrawState.onDone = onDone || null;

    modal.subtitle.textContent = `Ficha #${form.id}`;
    modal.body.innerHTML = renderWithdrawBody(form);
    bindCounter(modal.body, "withdrawObservation");
    modal.confirmButton.disabled = true;

    show(modal, withdrawState);
    modal.cancelButton.focus();

    const reasonsSlot = modal.body.querySelector("[data-ref='reasons']");
    const fieldset = modal.body.querySelector(".wd-reasons-fieldset");

    try {
        const response = await fetchWithAuth("/entrevista-adesao/withdrawal-reasons/active");

        if (!response.ok) {
            throw new Error(await getErrorMessage(response, "Erro ao carregar os motivos de cancelamento"));
        }

        // "Outro" é a saída quando nenhum motivo serve: fica por último, depois da ordem alfabética do backend
        const reasons = (await response.json())
            .sort((a, b) => Number(isOtherReason(a)) - Number(isOtherReason(b)));
        if (requestId !== withdrawState.openRequestId) return;

        reasonsSlot.innerHTML = renderReasonsBody(reasons);
        fieldset.setAttribute("aria-busy", "false");
        // escolher o motivo é o primeiro passo: o foco já começa nele
        reasonsSlot.querySelector("input")?.focus();
    } catch (error) {
        if (requestId !== withdrawState.openRequestId) return;

        reasonsSlot.innerHTML = renderReasonsBody(null);
        fieldset.setAttribute("aria-busy", "false");
        notyf.error(error.message || "Erro ao carregar os motivos de cancelamento");
    }
}

async function submitWithdraw() {
    const form = withdrawState.form;
    const reasonId = getSelectedReasonId();
    if (!form || !reasonId || withdrawState.isSubmitting) return;

    const button = withdrawModal.confirmButton;
    const observations = withdrawModal.body.querySelector("#withdrawObservation").value.trim();

    withdrawState.isSubmitting = true;
    setSubmitLoading(button, true, "Registrando...");

    try {
        const response = await fetchWithAuth(`/entrevista-adesao/application-forms/${form.id}/withdraw`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ withdrawal_reason_id: Number(reasonId), observations: observations || null }),
        });

        if (!response.ok) {
            const error = new Error(await getErrorMessage(response, "Erro ao registrar o cancelamento"));
            error.status = response.status;
            throw error;
        }

        const callback = withdrawState.onDone;
        setSubmitLoading(button, false);
        withdrawState.isSubmitting = false;
        closeWithdrawModal();

        notyf.success("Cancelamento registrado. A ficha está pausada até ser retomada.");
        await callback?.();
    } catch (error) {
        notyf.error(error.message || "Erro ao registrar o cancelamento");
        setSubmitLoading(button, false);
        withdrawState.isSubmitting = false;

        // 409: a ficha mudou de status depois que a lista foi carregada; fecha e recarrega para refletir
        if (error.status === 409) {
            const callback = withdrawState.onDone;
            closeWithdrawModal();
            await callback?.();
            return;
        }

        syncWithdrawConfirm();
    }
}

/* ============================================================
   Retomar ficha
   ============================================================ */

let resumeModal = null;
const resumeState = { openRequestId: 0, form: null, onDone: null, isSubmitting: false, returnFocus: null, withdrawal: null };
let closeResumeModal = null;

function ensureResumeModal() {
    if (resumeModal) return resumeModal;

    resumeModal = createModal({
        id: "resumeModalOverlay",
        titleId: "resumeModalTitle",
        title: "Retomar ficha",
        confirmId: "resumeModalConfirm",
        confirmClass: "btn--primary",
        confirmLabel: "Retomar ficha",
        confirmIcon: `<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M5 3.2v9.6L12.5 8 5 3.2z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>`,
    });

    closeResumeModal = bindLifecycle(resumeModal, resumeState, () => { resumeState.withdrawal = null; });
    resumeModal.confirmButton.addEventListener("click", submitResume);

    return resumeModal;
}

// resumo do cancelamento que está sendo desfeito
export function renderWithdrawalSummary(withdrawal) {
    const timeAgo = formatTimeAgo(withdrawal.registered_at);
    const observation = (withdrawal.observations || "").trim();

    return `
        <div class="wd-summary">
            <p class="wd-summary-reason">${escapeHtml(withdrawal.withdrawal_reason_name || "Motivo não informado")}</p>
            <p class="wd-summary-meta">
                Registrado por <strong>${escapeHtml(withdrawal.registered_by_name || "—")}</strong>
                em ${escapeHtml(formatValue(withdrawal.registered_at, "datetime"))}${timeAgo ? ` (${escapeHtml(timeAgo)})` : ""}
            </p>
            ${observation ? `<blockquote class="wd-summary-quote">${escapeHtml(observation)}</blockquote>` : ""}
        </div>`;
}

function renderResumeBody(form, withdrawal) {
    if (withdrawal === undefined) {
        return `${renderWho(form)}<p class="wd-reasons-status">Carregando o cancelamento...</p>`;
    }
    if (withdrawal === null) {
        return `${renderWho(form)}<p class="wd-reasons-status wd-reasons-status--error">Não foi encontrado o registro do cancelamento desta ficha. Feche e abra novamente para tentar de novo.</p>`;
    }

    const stage = getStage(withdrawal.previous_form_status_id);
    const backToAudit = TOTVS_STATUS_IDS.includes(Number(withdrawal.previous_form_status_id));
    const backToCorrection = Number(withdrawal.previous_form_status_id) === RETURNED_STATUS_ID;

    return `
        ${renderWho(form)}

        <section class="wd-block" aria-labelledby="resumeWhyTitle">
            <h3 class="wd-block-title" id="resumeWhyTitle">Cancelamento</h3>
            ${renderWithdrawalSummary(withdrawal)}
        </section>

        <section class="wd-block" aria-labelledby="resumeStageTitle">
            <h3 class="wd-block-title" id="resumeStageTitle">Para onde a ficha volta</h3>
            ${renderStageTrail(withdrawal.previous_form_status_id, { caption: "Volta para cá", tone: "resume" })}
            <p class="wd-hint">
                A ficha volta para <strong>${escapeHtml(stage?.name || withdrawal.previous_form_status_name || "a etapa em que estava")}</strong>
                e segue o fluxo normal a partir dela.
            </p>
        </section>

        ${backToAudit ? `
            <div class="wd-alert wd-alert--warning" role="note">
                <div class="wd-alert-head">${ICON_ALERT}<strong>Confira o cadastro no TOTVS</strong></div>
                <p>${backToCorrection
                    ? "A ficha volta para a correção pedida pela auditoria, com a devolução ainda aberta."
                    : "A ficha volta para a auditoria."} Se o cadastro foi desfeito no TOTVS quando a ficha
                foi cancelada, ele precisa ser refeito antes da auditoria ser confirmada.</p>
            </div>` : ""}

        ${renderObservationField({
            id: "resumeObservation",
            label: "Observação da retomada (opcional)",
            placeholder: "Ex.: beneficiário retornou o contato e quer seguir com a adesão",
        })}`;
}

function paintResume(form, withdrawal) {
    resumeModal.body.innerHTML = renderResumeBody(form, withdrawal);
    if (withdrawal) bindCounter(resumeModal.body, "resumeObservation");

    resumeModal.confirmButton.disabled = !withdrawal || resumeState.isSubmitting;
}

// `withdrawal` é o cancelamento ativo, quando já está em mãos (tela de cancelamentos); senão é buscado
export async function openResumeModal(form, { withdrawal, onDone } = {}) {
    const modal = ensureResumeModal();

    resumeState.openRequestId += 1;
    const requestId = resumeState.openRequestId;
    resumeState.form = form;
    resumeState.onDone = onDone || null;
    resumeState.withdrawal = withdrawal || null;

    modal.subtitle.textContent = `Ficha #${form.id}`;
    paintResume(form, withdrawal || undefined);

    show(modal, resumeState);
    modal.cancelButton.focus();

    if (withdrawal) return;

    try {
        const response = await fetchWithAuth(`/entrevista-adesao/application-forms/${form.id}/withdrawals`);

        if (!response.ok) {
            throw new Error(await getErrorMessage(response, "Erro ao carregar o cancelamento"));
        }

        const withdrawals = await response.json();
        if (requestId !== resumeState.openRequestId) return;

        const active = withdrawals.find(item => !item.reverted_at) || null;
        resumeState.withdrawal = active;
        paintResume(form, active);
    } catch (error) {
        if (requestId !== resumeState.openRequestId) return;

        paintResume(form, null);
        notyf.error(error.message || "Erro ao carregar o cancelamento");
    }
}

async function submitResume() {
    const form = resumeState.form;
    if (!form || !resumeState.withdrawal || resumeState.isSubmitting) return;

    const button = resumeModal.confirmButton;
    const observation = resumeModal.body.querySelector("#resumeObservation")?.value.trim() || "";

    resumeState.isSubmitting = true;
    setSubmitLoading(button, true, "Retomando...");

    try {
        const response = await fetchWithAuth(`/entrevista-adesao/application-forms/${form.id}/resume`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ reversal_observation: observation || null }),
        });

        if (!response.ok) {
            const error = new Error(await getErrorMessage(response, "Erro ao retomar a ficha"));
            error.status = response.status;
            throw error;
        }

        const { form_status_id: statusId } = await response.json();
        const stage = getStage(statusId);
        const callback = resumeState.onDone;

        setSubmitLoading(button, false);
        resumeState.isSubmitting = false;
        closeResumeModal();

        notyf.success(stage ? `Ficha retomada em ${stage.name}` : "Ficha retomada");
        await callback?.();
    } catch (error) {
        notyf.error(error.message || "Erro ao retomar a ficha");
        setSubmitLoading(button, false);
        resumeState.isSubmitting = false;

        if (error.status === 409) {
            const callback = resumeState.onDone;
            closeResumeModal();
            await callback?.();
            return;
        }

        button.disabled = !resumeState.withdrawal;
    }
}
