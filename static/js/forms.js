import { fetchWithAuth, getLoggedUser } from "./utils/apiHelper.js";
import { formatDateToBR } from "./utils/dateUtils.js";
import { escapeHtml, formatCPF } from "./utils/detailsView.js";
import { openViewFormModal } from "./formsModals/viewFormModal.js";
import { openEditFormModal } from "./formsModals/editFormModal.js";
import { openFinalizeFormModal, openAuditFormModal, openPreBillingFormModal } from "./formsModals/finalizeFormModal.js";
import { getStatusPillClass } from "./utils/statusPill.js";
import { PRE_BILLING_STATUS_ID } from "./utils/preBilling.js";
import { canWithdraw, WITHDRAWABLE_STATUS_IDS, WITHDRAWN_STATUS_ID } from "./utils/formStages.js";
import { openWithdrawModal, openResumeModal } from "./withdrawalModals/withdrawalModals.js";
import {
    AUDIT_STATUS_ID, RETURNED_STATUS_ID, LATE_AFTER_DAYS,
    canReturn, canResubmit, canViewReturns, daysBetween, ordinal,
} from "./utils/auditReturns.js";
import { openReturnModal, openResubmitModal, ICON_RETURN, ICON_RESUBMIT } from "./auditReturnModals/auditReturnModals.js";
import { openRowActionsMenu, closeRowActionsMenu } from "./utils/rowActionsMenu.js";

// guarda a lista completa carregada do backend; os filtros atuam sobre ela sem novo request
let allForms = [];

// quem conclui o cadastro no backoffice — espelha o @role_required de
// POST /application-forms/<id>/finalize. Financeiro e Entrevistas só visualizam e baixam.
const ROLES_FINALIZE = ["administrator", "director", "sales_employee", "backoffice_employee"];

// quem confirma a auditoria do cadastro — espelha o @role_required de
// POST /application-forms/<id>/confirm-audit
const ROLES_AUDIT = ["administrator", "director", "audit_employee"];

// quem confirma o Faturamento Pré — espelha o @role_required de
// POST /application-forms/<id>/confirm-pre-billing
const ROLES_PRE_BILLING = ["administrator", "director", "pre_billing_employee"];

// quem edita a ficha — espelha o @role_required de PUT /application-forms/<id>
const ROLES_EDIT = ["administrator", "director", "sales_manager"];

// resolvido antes da primeira renderização, já que os filtros re-renderizam as linhas
let canFinalize = false;
let canAudit = false;
let canPreBill = false;
let canEdit = false;
let canManageWithdrawal = false;
let canReturnForms = false;
let canResubmitForms = false;
let canSeeReturns = false;

// devolução aberta de cada ficha em correção (15), para o selo "há X dias · N pendências" e para o modal de
// reenvio abrir sem esperar o servidor. Vem de GET /application-form-audit-returns; se falhar, só o selo some
let openReturnsByForm = new Map();

// ícones das ações da linha (os de devolver e reenviar vêm de auditReturnModals.js)
const ICON_VIEW = `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M1 8s2.7-5 7-5 7 5 7 5-2.7 5-7 5-7-5-7-5z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><circle cx="8" cy="8" r="2.2" stroke="currentColor" stroke-width="1.4"/></svg>`;
const ICON_EDIT = `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M10.8 2.7a1.6 1.6 0 012.3 2.3L5.6 12.5l-3.1.8.8-3.1 7.5-7.5z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M9.5 4l2.5 2.5" stroke="currentColor" stroke-width="1.4"/></svg>`;
const ICON_DOWNLOAD = `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 1.5v8.5M8 10l-2.8-2.8M8 10l2.8-2.8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M2.5 12v1.3a1 1 0 001 1h9a1 1 0 001-1V12" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON_FINALIZE = `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3 8.5l3 3 7-7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON_AUDIT = `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 1.5l5.5 2v4c0 3.3-2.2 5.9-5.5 7-3.3-1.1-5.5-3.7-5.5-7v-4l5.5-2z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M5.5 8l1.8 1.8 3.2-3.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON_PRE_BILLING = `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3 1.8h10v12.4l-2-1.3-1.5 1.3L8 12.9l-1.5 1.3L5 12.9l-2 1.3V1.8z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M5.7 7l1.6 1.6 3-3.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON_WITHDRAW = `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.4"/><path d="M6.4 5.6v4.8M9.6 5.6v4.8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>`;
const ICON_RESUME = `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M5 3.2v9.6L12.5 8 5 3.2z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
const ICON_MORE = `<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="3" cy="8" r="1.4"/><circle cx="8" cy="8" r="1.4"/><circle cx="13" cy="8" r="1.4"/></svg>`;

// ordenação atual da tabela: a mais recente primeiro, que é o que se espera de uma
// listagem de fichas. O desempate cai no id, que segue a ordem de inclusão.
let currentSort = { key: "date", dir: "desc" };

// colunas cujo primeiro clique já faz mais sentido em ordem decrescente
const DESC_FIRST_SORT_KEYS = new Set(["date"]);

// normaliza a data de inclusão (que vem como "Mon, 01 Jan 2001 00:00:00 GMT")
// para "YYYY-MM-DD" em UTC, mesmo formato do <input type="date">
function getFormDateISO(form) {
    if (!form.inclusion_date) return "";

    const date = new Date(form.inclusion_date);
    if (isNaN(date)) return "";

    const year = date.getUTCFullYear();
    const month = String(date.getUTCMonth() + 1).padStart(2, "0");
    const day = String(date.getUTCDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
}

// preenche os selects de status e consultor com os valores presentes nos dados carregados
function populateFilterOptions(forms) {
    const statusSelect = document.getElementById("filterStatus");
    const consultantSelect = document.getElementById("filterConsultant");

    const statuses = [...new Set(forms.map(form => form.form_status_name).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR"));
    const consultants = [...new Set(forms.map(form => form.consultant_name).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR"));

    // mantém o valor selecionado ao recarregar a lista
    const previousStatus = statusSelect.value;
    const previousConsultant = consultantSelect.value;

    statusSelect.innerHTML = `<option value="">Todos</option>` +
        statuses.map(status => `<option value="${escapeHtml(status)}">${escapeHtml(status)}</option>`).join("");
    consultantSelect.innerHTML = `<option value="">Todos</option>` +
        consultants.map(consultant => `<option value="${escapeHtml(consultant)}">${escapeHtml(consultant)}</option>`).join("");

    if (statuses.includes(previousStatus)) statusSelect.value = previousStatus;
    if (consultants.includes(previousConsultant)) consultantSelect.value = previousConsultant;
}

// lê de uma vez os valores dos filtros, já normalizados para a comparação
function getActiveFilters() {
    return {
        search: document.getElementById("filterBeneficiary").value.trim().toLowerCase(),
        status: document.getElementById("filterStatus").value,
        consultant: document.getElementById("filterConsultant").value,
        dateFrom: document.getElementById("filterDateFrom").value, // "YYYY-MM-DD" ou ""
        dateTo: document.getElementById("filterDateTo").value,
    };
}

function hasActiveFilters(filters) {
    return Boolean(filters.search || filters.status || filters.consultant || filters.dateFrom || filters.dateTo);
}

// aplica os filtros sobre allForms. `ignoreStatus` é usado para contar os chips:
// cada chip mostra quantas fichas daquele status sobram com os *demais* filtros.
function getFilteredForms(filters, { ignoreStatus = false } = {}) {
    return allForms.filter(form => {
        // a busca cobre nome e CPF, cru e mascarado, para achar "12345678900" e "123.456.789-00"
        const cpf = form.beneficiary_cpf || "";
        const haystack = `${form.beneficiary_name || ""} ${cpf} ${formatCPF(cpf)}`.toLowerCase();
        const matchesSearch = !filters.search || haystack.includes(filters.search);
        const matchesStatus = ignoreStatus || !filters.status || form.form_status_name === filters.status;
        const matchesConsultant = !filters.consultant || form.consultant_name === filters.consultant;

        // período de inclusão: comparação lexicográfica funciona no formato "YYYY-MM-DD",
        // e os dois extremos entram no resultado
        const formDate = getFormDateISO(form);
        const matchesDateFrom = !filters.dateFrom || (formDate && formDate >= filters.dateFrom);
        const matchesDateTo = !filters.dateTo || (formDate && formDate <= filters.dateTo);

        return matchesSearch && matchesStatus && matchesConsultant && matchesDateFrom && matchesDateTo;
    });
}

// valor usado na comparação de cada coluna ordenável
function getSortValue(form, key) {
    if (key === "date") {
        const time = new Date(form.inclusion_date).getTime();
        return isNaN(time) ? 0 : time;
    }
    if (key === "type") return form.inclusion_type || "";
    if (key === "consultant") return form.consultant_name || "";
    if (key === "status") return form.form_status_name || "";
    if (key === "id") return Number(form.id) || 0;
    return form.beneficiary_name || "";
}

// ordena uma cópia da lista para não mexer na ordem original de allForms
function sortForms(forms) {
    const { key, dir } = currentSort;
    const factor = dir === "desc" ? -1 : 1;

    return [...forms].sort((a, b) => {
        const valueA = getSortValue(a, key);
        const valueB = getSortValue(b, key);

        const comparison = typeof valueA === "number"
            ? valueA - valueB
            : String(valueA).localeCompare(String(valueB), "pt-BR", { sensitivity: "base" });

        // empate cai para o id mais recente, para a ordem não ficar instável entre renders
        if (comparison === 0) return Number(b.id) - Number(a.id);

        return comparison * factor;
    });
}

// reflete a ordenação atual nos cabeçalhos (seta + aria-sort para leitores de tela)
function updateSortIndicators() {
    document.querySelectorAll(".forms-table th.is-sortable").forEach(th => {
        const isActive = th.dataset.sort === currentSort.key;

        th.classList.toggle("is-sorted-asc", isActive && currentSort.dir === "asc");
        th.classList.toggle("is-sorted-desc", isActive && currentSort.dir === "desc");
        th.setAttribute("aria-sort", isActive ? (currentSort.dir === "asc" ? "ascending" : "descending") : "none");
    });
}

// "12 formulários" quando não há filtro; "5 de 12 formulários" quando há
function updateFormsCount(shown, total) {
    const counter = document.getElementById("formsCount");
    const label = total === 1 ? "formulário" : "formulários";

    counter.textContent = shown === total ? `${total} ${label}` : `${shown} de ${total} ${label}`;
}

// desenha os atalhos de status: "Todos" + um chip por status presente nos dados
function renderStatusChips(filters) {
    const container = document.getElementById("statusChips");

    // as contagens ignoram o status selecionado, senão todos os outros chips zerariam
    const scoped = getFilteredForms(filters, { ignoreStatus: true });

    const counts = new Map();
    scoped.forEach(form => {
        const status = form.form_status_name;
        if (status) counts.set(status, (counts.get(status) || 0) + 1);
    });

    const statuses = [...new Set(allForms.map(form => form.form_status_name).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, "pt-BR"));

    const allChip = `
        <button type="button" class="pill forms-status-chip forms-status-chip--all${filters.status ? "" : " is-active"}"
                data-status="" aria-pressed="${filters.status ? "false" : "true"}">
            Todos<span class="forms-status-chip-count">${scoped.length}</span>
        </button>`;

    const statusChips = statuses.map(status => {
        const isActive = filters.status === status;

        return `
        <button type="button" class="pill ${getStatusPillClass(status)} forms-status-chip${isActive ? " is-active" : ""}"
                data-status="${escapeHtml(status)}" aria-pressed="${isActive}">
            ${escapeHtml(status)}<span class="forms-status-chip-count">${counts.get(status) || 0}</span>
        </button>`;
    }).join("");

    container.innerHTML = allChip + statusChips;
}

// a próxima etapa da ficha, quando ela acontece nesta tela e a role permite: é a única ação que vira
// botão com nome na linha. label é o texto do botão; title, o nome completo quando o label é abreviado
function getPrimaryAction(form) {
    // aguardando cadastro no Backoffice
    if (form.form_status_id === 5 && canFinalize) {
        return { action: "finalize", label: "Concluir cadastro", icon: ICON_FINALIZE };
    }

    if (form.form_status_id === AUDIT_STATUS_ID && canAudit) {
        return { action: "audit", label: "Confirmar auditoria", icon: ICON_AUDIT };
    }

    if (form.form_status_id === PRE_BILLING_STATUS_ID && canPreBill) {
        return { action: "pre-billing", label: "Confirmar faturamento", title: "Confirmar Faturamento Pré", icon: ICON_PRE_BILLING };
    }

    if (form.form_status_id === RETURNED_STATUS_ID && canResubmitForms) {
        return { action: "resubmit", label: "Reenviar", title: "Reenviar para auditoria", icon: ICON_RESUBMIT };
    }

    if (form.form_status_id === WITHDRAWN_STATUS_ID && canManageWithdrawal) {
        return { action: "resume", label: "Retomar ficha", icon: ICON_RESUME };
    }

    return null;
}

// demais ações, no menu "⋯": primeiro consultar e editar; depois do divisor, as que tiram a ficha do fluxo
function getMenuActions(form) {
    const actions = [{ action: "view", label: "Visualizar", icon: ICON_VIEW }];

    // edição só para quem tem permissão e fora dos status em que o backend a bloqueia
    // (6. Finalizado, 8/10/12. Negociação Encerrada e 14. Cancelado)
    if (canEdit && ![6, 8, 10, 12, 14].includes(form.form_status_id)) {
        actions.push({ action: "edit", label: "Editar formulário", icon: ICON_EDIT });
    }

    actions.push({ action: "download", label: "Baixar documentos", icon: ICON_DOWNLOAD });

    const exits = [];

    if (form.form_status_id === AUDIT_STATUS_ID && canReturnForms) {
        exits.push({ action: "return", label: "Devolver para correção", icon: ICON_RETURN, tone: "return" });
    }

    if (canManageWithdrawal && WITHDRAWABLE_STATUS_IDS.includes(form.form_status_id)) {
        exits.push({ action: "withdraw", label: "Registrar cancelamento", icon: ICON_WITHDRAW, tone: "withdraw" });
    }

    if (exits.length > 0) exits[0].separated = true;

    return [...actions, ...exits];
}

function renderRowActions(form) {
    const primary = getPrimaryAction(form);
    const primaryTitle = primary ? primary.title || primary.label : "";

    // no celular o texto some e fica só o ícone: por isso o aria-label e o title
    const primaryButton = primary ? `
                    <button type="button" class="row-primary-btn" data-action="${primary.action}" title="${primaryTitle}" aria-label="${primaryTitle}">
                        ${primary.icon}
                        <span class="row-primary-btn-label">${primary.label}</span>
                    </button>` : "";

    return `${primaryButton}
                    <button type="button" class="icon-btn row-menu-trigger" data-action="menu" title="Mais ações" aria-label="Mais ações de ${escapeHtml(form.beneficiary_name)}" aria-haspopup="menu" aria-expanded="false">
                        ${ICON_MORE}
                    </button>`;
}

// renderiza a tabela a partir de uma lista já filtrada e ordenada
function renderFormsTable(forms, filters) {
    // as linhas são recriadas: um menu aberto ficaria preso a um botão que não existe mais
    closeRowActionsMenu();

    const tbodyForms = document.getElementById("tbodyForms");
    tbodyForms.innerHTML = ``;

    if (forms.length === 0) {
        // sem resultado por causa dos filtros é diferente de não haver ficha nenhuma
        tbodyForms.innerHTML = hasActiveFilters(filters)
            ? `<tr class="forms-empty-row"><td colspan="6">
                   <div class="forms-empty-state">
                       <span>Nenhum formulário encontrado para os filtros selecionados.</span>
                       <button type="button" class="btn btn--outline btn--sm" id="emptyClearFilters">Limpar filtros</button>
                   </div>
               </td></tr>`
            : `<tr class="forms-empty-row"><td colspan="6">Nenhum formulário cadastrado até o momento.</td></tr>`;
        return;
    }

    const formsFragment = document.createDocumentFragment();

    forms.forEach(form => {
        const trForms = document.createElement("tr");

        // a linha inteira abre o modal de visualização (ver delegação no DOMContentLoaded)
        trForms.dataset.id = form.id;
        trForms.tabIndex = 0;

        const cpf = form.beneficiary_cpf ? formatCPF(form.beneficiary_cpf) : "";

        trForms.innerHTML = `
            <td>
                <div class="beneficiary-cell">
                    <span class="beneficiary-cell-name">${escapeHtml(form.beneficiary_name)}</span>
                    <span class="beneficiary-cell-meta">${cpf ? `${escapeHtml(cpf)} · ` : ""}#${escapeHtml(form.id)}</span>
                </div>
            </td>
            <td class="forms-cell-type">${escapeHtml(form.inclusion_type)}</td>
            <td class="forms-cell-consultant">${escapeHtml(form.consultant_name)}</td>
            <td class="forms-cell-date">${formatDateToBR(form.inclusion_date)}</td>
            <td class="status-column">
                <div class="status-cell-stack">
                    <span class="pill ${getStatusPillClass(form.form_status_name)}">${escapeHtml(form.form_status_name)}</span>
                    ${renderAuditReturnNote(form)}
                </div>
            </td>
            <td class="actions-column">
                <div class="table-actions">
                    ${renderRowActions(form)}
                </div>
            </td>
        `;

        formsFragment.appendChild(trForms);
    });

    tbodyForms.appendChild(formsFragment);
}

// selo sob o pill: na ficha em correção (15), há quanto tempo e quantas pendências; na que voltou para a
// auditoria depois de corrigida (13 com devoluções), que é uma reconferência
function renderAuditReturnNote(form) {
    if (form.form_status_id === RETURNED_STATUS_ID) {
        const open = openReturnsByForm.get(form.id);
        if (!open) return "";

        const days = daysBetween(open.returned_at);
        const items = open.items?.length || 0;
        const when = days === 0 ? "hoje" : `há ${days} ${days === 1 ? "dia" : "dias"}`;
        const isLate = days !== null && days >= LATE_AFTER_DAYS;

        return `<span class="ar-status-note${isLate ? " is-late" : ""}" title="Devolvida por ${escapeHtml(open.returned_by_name || "—")}">
            Devolvida ${escapeHtml(when)} · ${items} ${items === 1 ? "pendência" : "pendências"}</span>`;
    }

    const rounds = Number(form.audit_returns_count) || 0;
    if (form.form_status_id === AUDIT_STATUS_ID && rounds > 0) {
        return `<span class="ar-status-note ar-status-note--recheck">Reenviada · ${ordinal(rounds + 1)} conferência</span>`;
    }

    return "";
}

// aplica os filtros, reordena e re-renderiza tudo que depende deles
function applyFilters() {
    const filters = getActiveFilters();
    const filtered = getFilteredForms(filters);

    renderStatusChips(filters);
    renderFormsTable(sortForms(filtered), filters);
    updateSortIndicators();
    updateFormsCount(filtered.length, allForms.length);

    document.getElementById("filterClear").classList.toggle("is-hidden", !hasActiveFilters(filters));
}

// zera todos os filtros e volta ao estado padrão da listagem
function clearFilters() {
    document.getElementById("filterBeneficiary").value = "";
    document.getElementById("filterStatus").value = "";
    document.getElementById("filterConsultant").value = "";
    document.getElementById("filterDateFrom").value = "";
    document.getElementById("filterDateTo").value = "";
    applyFilters();
}

async function populateFormsTable() {
    const tbodyForms = document.getElementById("tbodyForms");

    try {
        const response = await fetchWithAuth("/entrevista-adesao/application-forms")

        if (!response.ok) {
            const errorJSON = await response.json().catch(() => null);
            throw new Error(errorJSON?.message || "Erro ao carregar os formulários");
        }

        allForms = await response.json();
        await loadOpenReturns();

        populateFilterOptions(allForms);
        applyFilters();

    } catch (error) {
        // sem isso a tabela ficava presa em "Carregando..." e o erro só aparecia no console
        tbodyForms.innerHTML = `<tr class="forms-empty-row"><td colspan="6">Não foi possível carregar os formulários.</td></tr>`;
        notyf.error(error.message || "Houve um erro ao carregar os formulários");
    }
}

// devoluções abertas indexadas pela ficha; só busca quando há ficha em correção na lista e o perfil enxerga a rota
async function loadOpenReturns() {
    openReturnsByForm = new Map();
    if (!canSeeReturns || !allForms.some(form => form.form_status_id === RETURNED_STATUS_ID)) return;

    try {
        const response = await fetchWithAuth("/entrevista-adesao/application-form-audit-returns");
        if (!response.ok) return;

        (await response.json())
            .filter(auditReturn => !auditReturn.resolved_at)
            .forEach(auditReturn => openReturnsByForm.set(auditReturn.application_form_id, auditReturn));
    } catch (error) {
        console.error(error);
    }
}

// baixa, em um único .zip, todos os documentos anexados ao formulário
async function downloadFormDocuments(applicationFormId, button) {
    // evita múltiplos cliques enquanto o download é preparado
    if (button.dataset.loading === "true") return;
    button.dataset.loading = "true";
    button.disabled = true;

    // o menu já fechou: o próprio "⋯" da linha mostra que o arquivo está sendo preparado
    const originalContent = button.innerHTML;
    button.innerHTML = `<span class="btn-spinner" aria-hidden="true"></span>`;
    button.setAttribute("aria-busy", "true");

    try {
        const response = await fetchWithAuth(`/entrevista-adesao/application-form-documents/${applicationFormId}/download`);

        if (!response.ok) {
            const errorJSON = await response.json().catch(() => null);
            throw new Error(errorJSON?.message || "Erro ao baixar os documentos");
        }

        const blob = await response.blob();

        // tenta reaproveitar o nome de arquivo enviado pelo backend (Content-Disposition)
        const disposition = response.headers.get("Content-Disposition") || "";
        const match = disposition.match(/filename="?([^"]+)"?/);
        const filename = match ? match[1] : `documentos_${applicationFormId}.zip`;

        const url = window.URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.URL.revokeObjectURL(url);
    } catch (error) {
        notyf.error(error.message || "Houve um erro ao baixar os documentos");
    } finally {
        button.dataset.loading = "false";
        button.disabled = false;
        button.innerHTML = originalContent;
        button.removeAttribute("aria-busy");
    }
}

// executa a ação escolhida na linha, venha ela do botão principal ou do menu; trigger é o "⋯" da linha.
// Os modais recebem a ficha já carregada, para abrir sem esperar o servidor
function runFormAction(action, form, trigger) {
    if (action === "view") openViewFormModal(form.id, { onChanged: populateFormsTable });
    if (action === "edit") openEditFormModal(form.id, { onSaved: populateFormsTable });
    if (action === "download") downloadFormDocuments(form.id, trigger);
    if (action === "finalize") openFinalizeFormModal(form, { onConfirmed: populateFormsTable });
    if (action === "audit") openAuditFormModal(form, { onConfirmed: populateFormsTable });
    if (action === "pre-billing") openPreBillingFormModal(form, { onConfirmed: populateFormsTable });
    if (action === "return") openReturnModal(form, { onDone: populateFormsTable });
    if (action === "resubmit") openResubmitModal(form, { auditReturn: openReturnsByForm.get(form.id), onDone: populateFormsTable });
    if (action === "withdraw") openWithdrawModal(form, { onDone: populateFormsTable });
    if (action === "resume") openResumeModal(form, { onDone: populateFormsTable });
}

document.addEventListener("DOMContentLoaded", async () => {
    const user = await getLoggedUser();
    canFinalize = ROLES_FINALIZE.includes(user?.role_name);
    canAudit = ROLES_AUDIT.includes(user?.role_name);
    canPreBill = ROLES_PRE_BILLING.includes(user?.role_name);
    canEdit = ROLES_EDIT.includes(user?.role_name);
    canManageWithdrawal = canWithdraw(user);
    canReturnForms = canReturn(user);
    canResubmitForms = canResubmit(user);
    canSeeReturns = canViewReturns(user);

    populateFormsTable();

    // ---------- Filtros ----------
    const filterBeneficiary = document.getElementById("filterBeneficiary");
    const filterStatus = document.getElementById("filterStatus");
    const filterConsultant = document.getElementById("filterConsultant");
    const filterDateFrom = document.getElementById("filterDateFrom");
    const filterDateTo = document.getElementById("filterDateTo");
    const filterClear = document.getElementById("filterClear");

    // "input" no campo de texto reage a cada tecla; "change" nos selects/datas
    filterBeneficiary.addEventListener("input", applyFilters);
    filterStatus.addEventListener("change", applyFilters);
    filterConsultant.addEventListener("change", applyFilters);
    filterDateFrom.addEventListener("change", applyFilters);
    filterDateTo.addEventListener("change", applyFilters);

    filterClear.addEventListener("click", clearFilters);

    // ---------- Atalhos de status ----------
    // os chips são só um atalho: quem guarda o status escolhido continua sendo o select
    document.getElementById("statusChips").addEventListener("click", (event) => {
        const chip = event.target.closest(".forms-status-chip");
        if (!chip) return;

        filterStatus.value = chip.dataset.status;
        applyFilters();
    });

    // ---------- Ordenação (delegação no thead) ----------
    const thead = document.querySelector(".forms-table thead");

    function toggleSort(th) {
        const key = th.dataset.sort;

        // clicar de novo na mesma coluna inverte; trocar de coluna recomeça na direção padrão dela
        currentSort = key === currentSort.key
            ? { key, dir: currentSort.dir === "asc" ? "desc" : "asc" }
            : { key, dir: DESC_FIRST_SORT_KEYS.has(key) ? "desc" : "asc" };

        applyFilters();
    }

    thead.addEventListener("click", (event) => {
        const th = event.target.closest("th.is-sortable");
        if (th) toggleSort(th);
    });

    // os cabeçalhos são focáveis (role="button"), então precisam responder ao teclado
    thead.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;

        const th = event.target.closest("th.is-sortable");
        if (!th) return;

        event.preventDefault(); // espaço rolaria a página
        toggleSort(th);
    });

    // ---------- Ações da tabela (delegação de evento) ----------
    // o tbody é recriado a cada render, mas o listener no elemento pai permanece
    const tbodyForms = document.getElementById("tbodyForms");

    tbodyForms.addEventListener("click", (event) => {
        const actionButton = event.target.closest(".table-actions [data-action]");
        if (actionButton) {
            const formId = actionButton.closest("tr").dataset.id;
            const form = allForms.find(item => String(item.id) === formId);
            if (!form) return;

            if (actionButton.dataset.action === "menu") {
                openRowActionsMenu(actionButton, getMenuActions(form), action => runFormAction(action, form, actionButton));
                return;
            }

            runFormAction(actionButton.dataset.action, form, actionButton);
            return;
        }

        if (event.target.closest("#emptyClearFilters")) {
            clearFilters();
            return;
        }

        // clique em qualquer outro ponto da linha abre a visualização; a área dos
        // botões fica de fora para um clique que erra o alvo não abrir o modal
        if (event.target.closest(".table-actions")) return;

        const row = event.target.closest("tr[data-id]");
        if (row) openViewFormModal(row.dataset.id, { onChanged: populateFormsTable });
    });

    // as linhas são focáveis, então Enter também abre a visualização
    tbodyForms.addEventListener("keydown", (event) => {
        if (event.key !== "Enter") return;

        const row = event.target.closest("tr[data-id]");
        if (row && event.target === row) openViewFormModal(row.dataset.id, { onChanged: populateFormsTable });
    });
})
