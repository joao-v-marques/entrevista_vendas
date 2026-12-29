import { fetchWithAuth, getErrorMessage } from "../utils/apiHelper.js";
import { escapeHtml, formatValue } from "../utils/detailsView.js";
import { setSubmitLoading } from "../utils/submitLoading.js";
import { bindOverlayDismiss } from "../utils/modalOverlay.js";
import { syncBodyScrollLock } from "../utils/modalControl.js";
import {
    AUDIT_STATUS_ID, RETURNED_STATUS_ID, OBSERVATION_MAX_LENGTH, MAX_ITEMS,
    getOpenReturn, getResponsibleLabel, renderReturnedMeta, renderResponsibleRoles,
} from "../utils/auditReturns.js";
import { getRolePillClass } from "../utils/roleLabels.js";

// Modais da devolução pela auditoria: devolver para correção (13 -> 15) e reenviar para a auditoria (15 -> 13).
// Usados na listagem de formulários, no modal de visualização, no modal de confirmar auditoria e na tela de
// devoluções, então o markup é criado aqui mesmo, uma vez por página (mesmo arranjo de withdrawalModals.js).
//
// `form` é qualquer objeto com id, beneficiary_name, beneficiary_cpf, consultant_name e form_status_id.

const ICON_CLOSE = `<svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" /></svg>`;
const ICON_INFO = `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="6.2" stroke="currentColor" stroke-width="1.4"/><path d="M8 7.2v3.6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="8" cy="5" r=".8" fill="currentColor"/></svg>`;
const ICON_TRASH = `<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M2.5 4.5h11M6 4.5V3h4v1.5M4 4.5l.7 9h6.6l.7-9" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON_PLUS = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 3v10M3 8h10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`;

export const ICON_RETURN = `<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M5.5 3L2.5 6l3 3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M2.8 6h6.7a3.5 3.5 0 0 1 0 7H7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
export const ICON_RESUBMIT = `<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M2.2 8.2L13.6 2.6 10.4 13.8 7.6 9 2.2 8.2z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M7.6 9l6-6.4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`;

/* ============================================================
   Estrutura comum
   ============================================================ */

function createModal({ id, titleId, title, confirmId, confirmClass, confirmLabel, confirmIcon }) {
    const overlay = document.createElement("div");
    overlay.className = "modal-overlay wd-overlay";
    overlay.id = id;
    overlay.hidden = true;

    overlay.innerHTML = `
        <div class="modal modal--withdrawal modal--audit-return" role="dialog" aria-modal="true" aria-labelledby="${titleId}">
            <div class="modal-header">
                <div class="wd-heading">
                    <h2 class="modal-title" id="${titleId}">${title}</h2>
                    <p class="wd-subtitle" data-ref="subtitle"></p>
                </div>
                <button type="button" class="modal-close" data-ref="close" aria-label="Fechar">${ICON_CLOSE}</button>
            </div>
            <div class="modal-body wd-body" data-ref="body"></div>
            <div class="modal-footer">
                <span class="arb-missing" data-ref="missing" aria-live="polite"></span>
                <button type="button" class="btn btn--ghost" data-ref="cancel">Cancelar</button>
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
        missing: ref("missing"),
        closeButton: ref("close"),
        cancelButton: ref("cancel"),
        confirmButton: ref("confirm"),
    };
}

// abre, trava o fundo, fecha por X/Cancelar/Esc/clique fora (menos durante o envio) e devolve o foco a quem abriu.
// `canClose` pode segurar o fechamento (ex.: pendências preenchidas que seriam perdidas)
function bindLifecycle(modal, state, { onClose, canClose } = {}) {
    const close = ({ force = false } = {}) => {
        if (state.isSubmitting) return;
        if (!force && canClose && !canClose()) return;

        modal.overlay.hidden = true;
        syncBodyScrollLock();
        state.openRequestId += 1;
        state.form = null;
        state.onDone = null;
        onClose?.();

        if (state.returnFocus && document.contains(state.returnFocus)) state.returnFocus.focus();
        state.returnFocus = null;
    };

    modal.closeButton.addEventListener("click", () => close());
    modal.cancelButton.addEventListener("click", () => close());
    bindOverlayDismiss(modal.overlay, () => close());
    // na fase de captura: o modal pode abrir por cima do de visualização, e o Esc deve fechar só o de cima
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

function renderStatus(message, isError = false) {
    return `<p class="wd-reasons-status${isError ? " wd-reasons-status--error" : ""}">${escapeHtml(message)}</p>`;
}

function bindCounter(textarea, counter) {
    const update = () => {
        counter.textContent = `${textarea.value.length}/${OBSERVATION_MAX_LENGTH}`;
        counter.classList.toggle("is-near-limit", textarea.value.length > OBSERVATION_MAX_LENGTH * 0.9);
    };

    textarea.addEventListener("input", update);
    update();
}

// 409: a ficha mudou de status depois que a tela foi carregada; fecha e recarrega quem abriu
async function handleSubmitError(error, { state, close, button, fallback, resync }) {
    notyf.error(error.message || fallback);
    setSubmitLoading(button, false);
    state.isSubmitting = false;

    if (error.status === 409) {
        const callback = state.onDone;
        close({ force: true });
        await callback?.();
        return;
    }

    resync();
}

/* ============================================================
   Devolver para correção (13 -> 15)
   ============================================================ */

// ordem em que os perfis aparecem no select: os que mais corrigem primeiro, administração por último
const ROLE_ORDER = ["backoffice_employee", "sales_employee", "interview_employee", "finance_employee", "audit_employee", "pre_billing_employee", "sales_manager", "director", "administrator"];

// sugestão de quem corrige a partir do motivo, só quando o perfil ainda está vazio: documento é com quem
// lançou a ficha (vendas), divergência de cadastro é com o Backoffice. É só um ponto de partida, editável
function suggestRoleName(reasonName) {
    const name = String(reasonName || "").toLowerCase();
    if (name.includes("documento")) return "sales_employee";
    if (name.includes("divergente")) return "backoffice_employee";
    return null;
}

function isOtherReason(reason) {
    return String(reason.name || "").trim().toLowerCase() === "outro";
}

let returnModal = null;
const returnState = {
    openRequestId: 0, form: null, onDone: null, isSubmitting: false, returnFocus: null,
    reasons: null, roles: null, rowSeq: 0,
};
let closeReturnModal = null;

function ensureReturnModal() {
    if (returnModal) return returnModal;

    returnModal = createModal({
        id: "auditReturnModalOverlay",
        titleId: "auditReturnModalTitle",
        title: "Devolver para correção",
        confirmId: "auditReturnModalConfirm",
        confirmClass: "btn--rust",
        confirmLabel: "Devolver para correção",
        confirmIcon: ICON_RETURN,
    });

    closeReturnModal = bindLifecycle(returnModal, returnState, {
        // pendências já escritas não somem por um clique fora ou um Esc sem querer
        canClose: () => !isReturnDirty() || window.confirm("Descartar as pendências preenchidas? A ficha não será devolvida."),
        onClose: () => {
            returnState.reasons = null;
            returnState.roles = null;
        },
    });

    returnModal.body.addEventListener("input", syncReturnConfirm);
    returnModal.body.addEventListener("change", handleReturnChange);
    returnModal.body.addEventListener("click", handleReturnClick);
    returnModal.confirmButton.addEventListener("click", submitReturn);

    return returnModal;
}

function renderReasonOptions(reasons) {
    return `<option value="">Selecione o motivo</option>` + reasons
        .map(reason => `<option value="${escapeHtml(reason.id)}">${escapeHtml(reason.name)}</option>`)
        .join("");
}

function renderRoleOptions(roles) {
    return `<option value="">Selecione quem corrige</option>` + roles
        .map(role => `<option value="${escapeHtml(role.id)}" data-role-name="${escapeHtml(role.name)}">${escapeHtml(getResponsibleLabel(role.name, role.description))}</option>`)
        .join("");
}

function renderBuilderRow(rowId) {
    const reasonId = `arbReason${rowId}`;
    const roleId = `arbRole${rowId}`;
    const descId = `arbDesc${rowId}`;

    return `
        <li class="arb-row" data-row="${rowId}">
            <span class="arb-row-num" aria-hidden="true"></span>
            <div class="arb-field arb-field--reason">
                <label class="arb-field-label" for="${reasonId}">Motivo</label>
                <select id="${reasonId}" class="select" data-field="reason">${renderReasonOptions(returnState.reasons)}</select>
            </div>
            <div class="arb-field arb-field--role">
                <label class="arb-field-label" for="${roleId}">Quem corrige</label>
                <select id="${roleId}" class="select" data-field="role">${renderRoleOptions(returnState.roles)}</select>
            </div>
            <button type="button" class="icon-btn arb-remove" data-action="remove-row" title="Remover pendência" aria-label="Remover pendência">${ICON_TRASH}</button>
            <div class="arb-field arb-field--desc">
                <div class="arb-desc-head">
                    <label class="arb-field-label" for="${descId}">O que precisa ser alterado ou adicionado</label>
                    <span class="wd-counter" data-counter></span>
                </div>
                <textarea id="${descId}" class="textarea" rows="2" maxlength="${OBSERVATION_MAX_LENGTH}" data-field="desc"
                    placeholder="Ex.: a data de nascimento no TOTVS está 12/03/1990, na ficha é 21/03/1990"></textarea>
            </div>
        </li>`;
}

function renderReturnBody(form, state) {
    // state: undefined = carregando, null = falhou, "empty-reasons" / "empty-roles" = sem opções, "ready"
    let pendencies;

    if (state === undefined) pendencies = renderStatus("Carregando motivos e perfis...");
    else if (state === null) pendencies = renderStatus("Não foi possível carregar os motivos e os perfis. Feche e abra novamente para tentar de novo.", true);
    else if (state === "empty-reasons") pendencies = renderStatus("Nenhum motivo de devolução ativo. Um administrador precisa cadastrar os motivos em Configurações.", true);
    else if (state === "empty-roles") pendencies = renderStatus("Nenhum perfil ativo para indicar quem corrige. Um administrador precisa ativar os cargos em Configurações.", true);
    else {
        pendencies = `
            <ol class="arb-rows" data-ref="rows"></ol>
            <div class="arb-add-bar">
                <button type="button" class="btn btn--outline btn--sm" data-action="add-row">${ICON_PLUS} Adicionar pendência</button>
                <span class="arb-limit" data-ref="limit" aria-live="polite"></span>
            </div>`;
    }

    return `
        ${renderWho(form)}

        <section class="wd-block" aria-labelledby="arbPendenciesTitle" aria-busy="${state === undefined}">
            <h3 class="wd-block-title" id="arbPendenciesTitle">Pendências encontradas</h3>
            <p class="wd-hint">Uma pendência por correção, dizendo exatamente o que está diferente e quem deve corrigir.</p>
            ${pendencies}
        </section>

        <div class="form-group wd-observation">
            <div class="wd-observation-head">
                <label class="form-label" for="arbGeneralObservation">Observação geral (opcional)</label>
                <span class="wd-counter" data-counter-general></span>
            </div>
            <textarea id="arbGeneralObservation" class="textarea" rows="2" maxlength="${OBSERVATION_MAX_LENGTH}"
                placeholder="Ex.: conferir também o e-mail de cobrança depois de corrigir"></textarea>
        </div>

        <div class="wd-alert wd-alert--rust" role="note">
            <div class="wd-alert-head">${ICON_INFO}<strong>A ficha vai para "Devolvido pela Auditoria"</strong></div>
            <p>Ela continua editável e com os documentos liberados. Depois de corrigida, quem corrigiu reenvia e
            ela volta para a fila da auditoria.</p>
        </div>`;
}

function getRows() {
    return [...returnModal.body.querySelectorAll(".arb-row")];
}

function readRow(row) {
    return {
        reasonId: row.querySelector("[data-field='reason']").value,
        roleId: row.querySelector("[data-field='role']").value,
        description: row.querySelector("[data-field='desc']").value.trim(),
    };
}

function isReturnDirty() {
    if (!returnModal || returnModal.overlay.hidden) return false;

    const general = returnModal.body.querySelector("#arbGeneralObservation")?.value.trim();
    return Boolean(general) || getRows().some(row => {
        const { reasonId, roleId, description } = readRow(row);
        return reasonId || roleId || description;
    });
}

function addRow({ focus = true } = {}) {
    const list = returnModal.body.querySelector("[data-ref='rows']");
    if (!list || getRows().length >= MAX_ITEMS) return;

    returnState.rowSeq += 1;
    list.insertAdjacentHTML("beforeend", renderBuilderRow(returnState.rowSeq));

    const row = list.lastElementChild;
    bindCounter(row.querySelector("[data-field='desc']"), row.querySelector("[data-counter]"));

    renumberRows();
    syncReturnConfirm();
    if (focus) row.querySelector("[data-field='reason']").focus();
}

function renumberRows() {
    const rows = getRows();

    rows.forEach((row, index) => {
        row.querySelector(".arb-row-num").textContent = index + 1;
        row.setAttribute("aria-label", `Pendência ${index + 1}`);
        // com uma pendência só não há o que remover
        row.querySelector("[data-action='remove-row']").disabled = rows.length === 1;
    });

    const limit = returnModal.body.querySelector("[data-ref='limit']");
    const addButton = returnModal.body.querySelector("[data-action='add-row']");
    const isFull = rows.length >= MAX_ITEMS;

    if (limit) {
        limit.textContent = isFull ? `Limite de ${MAX_ITEMS} pendências atingido` : `${rows.length} de ${MAX_ITEMS}`;
        limit.classList.toggle("is-full", isFull);
    }
    if (addButton) addButton.disabled = isFull;
}

function handleReturnClick(event) {
    if (event.target.closest("[data-action='add-row']")) {
        addRow();
        return;
    }

    const removeButton = event.target.closest("[data-action='remove-row']");
    if (!removeButton) return;

    const row = removeButton.closest(".arb-row");
    const sibling = row.nextElementSibling || row.previousElementSibling;
    row.remove();

    renumberRows();
    syncReturnConfirm();
    // o foco não pode se perder no botão que acabou de sumir
    sibling?.querySelector("[data-field='reason']")?.focus();
}

function handleReturnChange(event) {
    const select = event.target;
    const row = select.closest(".arb-row");

    if (row && select.dataset.field === "reason") {
        const roleSelect = row.querySelector("[data-field='role']");
        const reason = returnState.reasons.find(item => String(item.id) === select.value);
        const suggested = suggestRoleName(reason?.name);
        const option = suggested && roleSelect.querySelector(`option[data-role-name="${suggested}"]`);

        if (!roleSelect.value && option) {
            roleSelect.value = option.value;
            roleSelect.dataset.suggested = "true";
        }
    }

    if (row && select.dataset.field === "role") delete select.dataset.suggested;

    syncReturnConfirm();
}

// o botão só libera com todas as pendências completas; o que falta é dito ao lado dele
function syncReturnConfirm() {
    const rows = getRows();
    const incomplete = rows.filter(row => {
        const { reasonId, roleId, description } = readRow(row);
        return !reasonId || !roleId || !description;
    }).length;

    const ready = rows.length > 0 && incomplete === 0;

    returnModal.confirmButton.disabled = !ready || returnState.isSubmitting;
    returnModal.missing.textContent = rows.length === 0 || ready
        ? ""
        : incomplete === 1 && rows.length === 1
            ? "Preencha motivo, quem corrige e o que alterar"
            : `${incomplete} ${incomplete === 1 ? "pendência incompleta" : "pendências incompletas"}`;
}

const byRoleOrder = (a, b) => {
    const indexOf = role => {
        const index = ROLE_ORDER.indexOf(role.name);
        return index === -1 ? ROLE_ORDER.length : index;
    };
    return indexOf(a) - indexOf(b) || String(a.name).localeCompare(String(b.name), "pt-BR");
};

export async function openReturnModal(form, { onDone } = {}) {
    const modal = ensureReturnModal();

    if (Number(form.form_status_id) !== AUDIT_STATUS_ID) {
        notyf.error("Só é possível devolver fichas aguardando auditoria do cadastro");
        return;
    }

    returnState.openRequestId += 1;
    const requestId = returnState.openRequestId;
    returnState.form = form;
    returnState.onDone = onDone || null;
    returnState.reasons = null;
    returnState.roles = null;

    modal.subtitle.textContent = `Ficha #${form.id}`;
    modal.body.innerHTML = renderReturnBody(form, undefined);
    bindCounter(modal.body.querySelector("#arbGeneralObservation"), modal.body.querySelector("[data-counter-general]"));
    modal.confirmButton.disabled = true;
    modal.missing.textContent = "";

    show(modal, returnState);
    modal.cancelButton.focus();

    try {
        const [reasonsResponse, rolesResponse] = await Promise.all([
            fetchWithAuth("/entrevista-adesao/audit-return-reasons/active"),
            fetchWithAuth("/entrevista-adesao/roles"),
        ]);

        if (!reasonsResponse.ok) throw new Error(await getErrorMessage(reasonsResponse, "Erro ao carregar os motivos de devolução"));
        if (!rolesResponse.ok) throw new Error(await getErrorMessage(rolesResponse, "Erro ao carregar os perfis"));

        // "Outro" é a saída quando nenhum motivo serve: fica por último, depois da ordem alfabética do backend
        const reasons = (await reasonsResponse.json()).sort((a, b) => Number(isOtherReason(a)) - Number(isOtherReason(b)));
        const roles = (await rolesResponse.json()).filter(role => role.is_active).sort(byRoleOrder);
        if (requestId !== returnState.openRequestId) return;

        returnState.reasons = reasons;
        returnState.roles = roles;

        const general = modal.body.querySelector("#arbGeneralObservation").value;
        const bodyState = reasons.length === 0 ? "empty-reasons" : roles.length === 0 ? "empty-roles" : "ready";

        modal.body.innerHTML = renderReturnBody(form, bodyState);
        const generalField = modal.body.querySelector("#arbGeneralObservation");
        generalField.value = general;
        bindCounter(generalField, modal.body.querySelector("[data-counter-general]"));

        // a primeira pendência já vem aberta, com o foco no motivo
        if (bodyState === "ready") addRow();
    } catch (error) {
        if (requestId !== returnState.openRequestId) return;

        modal.body.innerHTML = renderReturnBody(form, null);
        bindCounter(modal.body.querySelector("#arbGeneralObservation"), modal.body.querySelector("[data-counter-general]"));
        notyf.error(error.message || "Erro ao carregar os motivos de devolução");
    }
}

async function submitReturn() {
    const form = returnState.form;
    if (!form || returnState.isSubmitting || returnModal.confirmButton.disabled) return;

    const items = getRows().map(readRow).map(row => ({
        audit_return_reason_id: Number(row.reasonId),
        description: row.description,
        responsible_role_id: Number(row.roleId),
    }));
    const generalObservation = returnModal.body.querySelector("#arbGeneralObservation").value.trim();
    const button = returnModal.confirmButton;

    returnState.isSubmitting = true;
    returnModal.missing.textContent = "";
    setSubmitLoading(button, true, "Devolvendo...");

    try {
        const response = await fetchWithAuth(`/entrevista-adesao/application-forms/${form.id}/return-audit`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ general_observation: generalObservation || null, items }),
        });

        if (!response.ok) {
            const error = new Error(await getErrorMessage(response, "Erro ao devolver a ficha"));
            error.status = response.status;
            throw error;
        }

        const callback = returnState.onDone;
        setSubmitLoading(button, false);
        returnState.isSubmitting = false;
        closeReturnModal({ force: true });

        notyf.success(`Ficha devolvida para correção com ${items.length} ${items.length === 1 ? "pendência" : "pendências"}`);
        await callback?.();
    } catch (error) {
        await handleSubmitError(error, {
            state: returnState,
            close: closeReturnModal,
            button,
            fallback: "Erro ao devolver a ficha",
            resync: syncReturnConfirm,
        });
    }
}

/* ============================================================
   Reenviar para a auditoria (15 -> 13)
   ============================================================ */

let resubmitModal = null;
const resubmitState = { openRequestId: 0, form: null, onDone: null, isSubmitting: false, returnFocus: null, auditReturn: null };
let closeResubmitModal = null;

function ensureResubmitModal() {
    if (resubmitModal) return resubmitModal;

    resubmitModal = createModal({
        id: "auditResubmitModalOverlay",
        titleId: "auditResubmitModalTitle",
        title: "Reenviar para auditoria",
        confirmId: "auditResubmitModalConfirm",
        confirmClass: "btn--primary",
        confirmLabel: "Reenviar para auditoria",
        confirmIcon: ICON_RESUBMIT,
    });

    closeResubmitModal = bindLifecycle(resubmitModal, resubmitState, {
        canClose: () => {
            const text = resubmitModal.body.querySelector("#arcObservation")?.value.trim();
            return !text || window.confirm("Descartar o que foi escrito? A ficha não será reenviada.");
        },
        onClose: () => { resubmitState.auditReturn = null; },
    });

    resubmitModal.body.addEventListener("change", syncResubmitConfirm);
    resubmitModal.body.addEventListener("input", syncResubmitConfirm);
    resubmitModal.confirmButton.addEventListener("click", submitResubmit);

    return resubmitModal;
}

function renderChecklistItem(item, index) {
    const label = getResponsibleLabel(item.responsible_role_name, item.responsible_role_description);
    const tone = getRolePillClass(item.responsible_role_name).replace("pill--", "");

    return `
        <li class="ar-item" data-tone="${escapeHtml(tone)}">
            <label class="arc-check">
                <input type="checkbox" data-check>
                <span class="ar-item-num" aria-hidden="true">${index + 1}</span>
                <span class="ar-item-body">
                    <span class="ar-item-head">
                        <span class="ar-item-reason">${escapeHtml(item.audit_return_reason_name || "Motivo não informado")}</span>
                        <span class="pill ${getRolePillClass(item.responsible_role_name)} ar-item-role">${escapeHtml(label)}</span>
                    </span>
                    <span class="ar-item-desc">${escapeHtml(item.description || "")}</span>
                </span>
            </label>
        </li>`;
}

function renderResubmitBody(form, auditReturn) {
    if (auditReturn === undefined) return `${renderWho(form)}${renderStatus("Carregando a devolução...")}`;
    if (auditReturn === null) {
        return `${renderWho(form)}${renderStatus("Não foi encontrada a devolução aberta desta ficha. Feche e abra novamente para tentar de novo.", true)}`;
    }

    const items = auditReturn.items || [];
    const general = (auditReturn.general_observation || "").trim();

    return `
        ${renderWho(form)}

        <section class="wd-block" aria-labelledby="arcWhyTitle">
            <h3 class="wd-block-title" id="arcWhyTitle">Devolução</h3>
            <p class="wd-hint">${renderReturnedMeta(auditReturn)}.</p>
            <div class="vf-returned-banner-roles">Quem corrige: ${renderResponsibleRoles(items)}</div>
            ${general ? `<blockquote class="ar-quote">${escapeHtml(general)}</blockquote>` : ""}
        </section>

        <fieldset class="wd-block">
            <legend class="wd-block-title">Confirme cada pendência corrigida</legend>
            <div class="arc-progress" data-ref="progress" aria-live="polite">
                <span data-ref="progress-text"></span>
                <span class="arc-progress-bar" aria-hidden="true"><span data-ref="progress-bar"></span></span>
            </div>
            <ol class="ar-items arc-list">${items.map(renderChecklistItem).join("")}</ol>
        </fieldset>

        <div class="form-group wd-observation">
            <div class="wd-observation-head">
                <label class="form-label required" for="arcObservation">O que foi corrigido</label>
                <span class="wd-counter" data-counter-resolution></span>
            </div>
            <textarea id="arcObservation" class="textarea" rows="3" maxlength="${OBSERVATION_MAX_LENGTH}"
                placeholder="Ex.: data de nascimento corrigida no TOTVS e comprovante de residência anexado"></textarea>
        </div>

        <div class="wd-alert wd-alert--warning" role="note">
            <div class="wd-alert-head">${ICON_INFO}<strong>A auditoria confere de novo</strong></div>
            <p>A ficha volta para <strong>Aguardando Auditoria do Cadastro</strong>. Confira se as correções também
            foram feitas no TOTVS antes de reenviar.</p>
        </div>`;
}

function paintResubmit(form, auditReturn) {
    resubmitModal.body.innerHTML = renderResubmitBody(form, auditReturn);

    const textarea = resubmitModal.body.querySelector("#arcObservation");
    if (textarea) bindCounter(textarea, resubmitModal.body.querySelector("[data-counter-resolution]"));

    syncResubmitConfirm();
}

function syncResubmitConfirm() {
    const checks = [...resubmitModal.body.querySelectorAll("[data-check]")];
    const done = checks.filter(check => check.checked).length;
    const observation = resubmitModal.body.querySelector("#arcObservation")?.value.trim() || "";
    const ready = Boolean(resubmitState.auditReturn) && checks.length > 0 && done === checks.length && Boolean(observation);

    const progress = resubmitModal.body.querySelector("[data-ref='progress']");
    if (progress) {
        progress.classList.toggle("is-done", done === checks.length);
        progress.querySelector("[data-ref='progress-text']").textContent =
            `${done} de ${checks.length} ${checks.length === 1 ? "corrigida" : "corrigidas"}`;
        progress.querySelector("[data-ref='progress-bar']").style.width = `${checks.length ? (done / checks.length) * 100 : 0}%`;
    }

    resubmitModal.confirmButton.disabled = !ready || resubmitState.isSubmitting;

    if (!resubmitState.auditReturn || ready) {
        resubmitModal.missing.textContent = "";
        return;
    }

    const missing = [];
    if (done < checks.length) {
        const left = checks.length - done;
        missing.push(`marque ${left} ${left === 1 ? "pendência" : "pendências"}`);
    }
    if (!observation) missing.push("descreva o que foi corrigido");

    const text = missing.join(" e ");
    resubmitModal.missing.textContent = text.charAt(0).toUpperCase() + text.slice(1);
}

// `auditReturn` é a devolução aberta, quando já está em mãos (tela de devoluções, modal de visualização);
// senão é buscada
export async function openResubmitModal(form, { auditReturn, onDone } = {}) {
    const modal = ensureResubmitModal();

    if (Number(form.form_status_id) !== RETURNED_STATUS_ID) {
        notyf.error("Só é possível reenviar fichas devolvidas pela auditoria");
        return;
    }

    resubmitState.openRequestId += 1;
    const requestId = resubmitState.openRequestId;
    resubmitState.form = form;
    resubmitState.onDone = onDone || null;
    resubmitState.auditReturn = auditReturn || null;

    modal.subtitle.textContent = `Ficha #${form.id}`;
    paintResubmit(form, auditReturn || undefined);

    show(modal, resubmitState);

    if (auditReturn) {
        modal.body.querySelector("[data-check]")?.focus();
        return;
    }

    modal.cancelButton.focus();

    try {
        const response = await fetchWithAuth(`/entrevista-adesao/application-forms/${form.id}/audit-returns`);

        if (!response.ok) throw new Error(await getErrorMessage(response, "Erro ao carregar a devolução"));

        const open = getOpenReturn(await response.json());
        if (requestId !== resubmitState.openRequestId) return;

        resubmitState.auditReturn = open;
        paintResubmit(form, open);
        modal.body.querySelector("[data-check]")?.focus();
    } catch (error) {
        if (requestId !== resubmitState.openRequestId) return;

        paintResubmit(form, null);
        notyf.error(error.message || "Erro ao carregar a devolução");
    }
}

async function submitResubmit() {
    const form = resubmitState.form;
    if (!form || resubmitState.isSubmitting || resubmitModal.confirmButton.disabled) return;

    const observation = resubmitModal.body.querySelector("#arcObservation").value.trim();
    const button = resubmitModal.confirmButton;

    resubmitState.isSubmitting = true;
    resubmitModal.missing.textContent = "";
    setSubmitLoading(button, true, "Reenviando...");

    try {
        const response = await fetchWithAuth(`/entrevista-adesao/application-forms/${form.id}/resubmit-audit`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ resolution_observation: observation }),
        });

        if (!response.ok) {
            const error = new Error(await getErrorMessage(response, "Erro ao reenviar a ficha"));
            error.status = response.status;
            throw error;
        }

        const callback = resubmitState.onDone;
        setSubmitLoading(button, false);
        resubmitState.isSubmitting = false;
        closeResubmitModal({ force: true });

        notyf.success("Ficha reenviada para a auditoria");
        await callback?.();
    } catch (error) {
        await handleSubmitError(error, {
            state: resubmitState,
            close: closeResubmitModal,
            button,
            fallback: "Erro ao reenviar a ficha",
            resync: syncResubmitConfirm,
        });
    }
}
