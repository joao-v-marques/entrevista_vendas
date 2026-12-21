import { fetchWithAuth, getLoggedUser, getErrorMessage } from "./utils/apiHelper.js";
import { escapeHtml, formatCPF } from "./utils/detailsView.js";
import { getStatusPillClass } from "./utils/statusPill.js";
import { formatTimestampDateToBR } from "./utils/dateUtils.js";
import { formatTimeAgo } from "./utils/formStages.js";
import {
    RETURNED_STATUS_ID, LATE_AFTER_DAYS, canResubmit, daysBetween, ordinal,
    getResponsibleLabel, getResponsibleRoles, renderResponsibleRoles, renderReturnRound, isOpenReturn,
} from "./utils/auditReturns.js";
import { openViewFormModal } from "./formsModals/viewFormModal.js";
import { openResubmitModal, ICON_RESUBMIT } from "./auditReturnModals/auditReturnModals.js";

// Tela de devoluções da auditoria: as fichas em correção ("Em correção") e o histórico das que já foram
// corrigidas e reenviadas ("Reenviadas"). Os dois painéis do topo respondem por que a auditoria devolve e quem
// precisa corrigir, e também servem de filtro. "Só as do meu perfil" recorta as pendências indicadas para o
// perfil de quem está logado.

// todas as devoluções que o usuário enxerga (GET /application-form-audit-returns); os filtros atuam sobre ela
let allReturns = [];
// posição de cada devolução na história da ficha (1 = primeira), para sinalizar as reincidentes
let roundById = new Map();
let user = null;
let canResubmitForms = false;

// "open" = em correção; "resolved" = já reenviadas
let currentView = "open";

// em correção, quem espera há mais tempo vem primeiro
let currentSort = { key: "returned", dir: "asc" };
const DESC_FIRST_SORT_KEYS = new Set(["resolved", "items", "days"]);

// linhas abertas para mostrar as pendências
const expanded = new Set();

// hideOnMobile: no celular a coluna some (o que ela mostra continua na linha expandida)
const COLUMNS = {
    open: [
        { label: "Beneficiário", sort: "beneficiary", className: "arp-col-beneficiary" },
        { label: "Pendências", sort: "items", className: "arp-col-items" },
        { label: "Quem corrige", className: "arp-col-roles", hideOnMobile: true },
        { label: "Devolvida", sort: "returned", className: "arp-col-date", hideOnMobile: true },
        { label: "Em correção", sort: "days", className: "arp-col-days" },
        { label: "Ações", className: "actions-column" },
    ],
    resolved: [
        { label: "Beneficiário", sort: "beneficiary", className: "arp-col-beneficiary" },
        { label: "Pendências", sort: "items", className: "arp-col-items", hideOnMobile: true },
        { label: "Devolvida", sort: "returned", className: "arp-col-date", hideOnMobile: true },
        { label: "Reenviada", sort: "resolved", className: "arp-col-date" },
        { label: "Status atual", sort: "status", className: "status-column" },
        { label: "Ações", className: "actions-column" },
    ],
};

// perfis que normalmente corrigem: para eles o recorte "Só as do meu perfil" já começa ligado
const MINE_BY_DEFAULT = ["backoffice_employee", "sales_employee"];

const el = id => document.getElementById(id);

/* ============================================================
   Dados e filtros
   ============================================================ */

function getViewItems(view = currentView) {
    return allReturns.filter(auditReturn => (view === "open") === isOpenReturn(auditReturn));
}

// a ficha no formato que os modais esperam
function toForm(auditReturn) {
    const form = auditReturn.application_form || {};

    return {
        id: auditReturn.application_form_id,
        beneficiary_name: form.beneficiary_name,
        beneficiary_cpf: form.beneficiary_cpf,
        consultant_name: form.consultant_name,
        form_status_id: form.form_status_id,
    };
}

function computeRounds() {
    roundById = new Map();
    const byForm = new Map();

    allReturns.forEach(auditReturn => {
        const list = byForm.get(auditReturn.application_form_id) || [];
        list.push(auditReturn);
        byForm.set(auditReturn.application_form_id, list);
    });

    byForm.forEach(list => {
        list
            .sort((a, b) => new Date(a.returned_at) - new Date(b.returned_at))
            .forEach((auditReturn, index) => roundById.set(auditReturn.id, index + 1));
    });
}

// "YYYY-MM-DD" no fuso local, para comparar com o <input type="date"> (returned_at é timestamptz)
function toLocalISODate(value) {
    const date = new Date(value);
    if (isNaN(date)) return "";

    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");

    return `${date.getFullYear()}-${month}-${day}`;
}

function getActiveFilters() {
    return {
        search: el("filterAuditReturnSearch").value.trim().toLowerCase(),
        reason: el("filterAuditReturnReason").value,
        role: el("filterAuditReturnRole").value,
        consultant: el("filterAuditReturnConsultant").value,
        auditor: el("filterAuditReturnAuditor").value,
        dateFrom: el("filterAuditReturnDateFrom").value,
        dateTo: el("filterAuditReturnDateTo").value,
        mine: el("filterAuditReturnMine").checked,
    };
}

// o recorte do perfil não conta como "filtro" para o botão Limpar: é uma preferência de visão
function hasActiveFilters(filters) {
    return Boolean(filters.search || filters.reason || filters.role || filters.consultant
        || filters.auditor || filters.dateFrom || filters.dateTo);
}

// `ignore` deixa um filtro de fora: cada painel conta com os *demais* filtros
function filterItems(items, filters, { ignore = null } = {}) {
    return items.filter(auditReturn => {
        const form = auditReturn.application_form || {};
        const pendencies = auditReturn.items || [];
        const cpf = form.beneficiary_cpf || "";
        const haystack = [
            form.beneficiary_name, cpf, formatCPF(cpf), `#${auditReturn.application_form_id}`,
            auditReturn.general_observation, ...pendencies.map(item => item.description),
        ].join(" ").toLowerCase();
        const date = toLocalISODate(auditReturn.returned_at);

        return (!filters.search || haystack.includes(filters.search))
            && (ignore === "reason" || !filters.reason || pendencies.some(item => item.audit_return_reason_name === filters.reason))
            && (ignore === "role" || !filters.role || pendencies.some(item => item.responsible_role_name === filters.role))
            && (!filters.mine || pendencies.some(item => item.responsible_role_name === user?.role_name))
            && (!filters.consultant || form.consultant_name === filters.consultant)
            && (!filters.auditor || auditReturn.returned_by_name === filters.auditor)
            && (!filters.dateFrom || (date && date >= filters.dateFrom))
            && (!filters.dateTo || (date && date <= filters.dateTo));
    });
}

function getSortValue(auditReturn, key) {
    const time = value => {
        const parsed = new Date(value).getTime();
        return isNaN(parsed) ? 0 : parsed;
    };

    if (key === "returned") return time(auditReturn.returned_at);
    if (key === "resolved") return time(auditReturn.resolved_at);
    if (key === "days") return daysBetween(auditReturn.returned_at) ?? 0;
    if (key === "items") return (auditReturn.items || []).length;
    if (key === "status") return auditReturn.application_form?.form_status_name || "";
    return auditReturn.application_form?.beneficiary_name || "";
}

function sortItems(items) {
    const { key, dir } = currentSort;
    const factor = dir === "desc" ? -1 : 1;

    return [...items].sort((a, b) => {
        const valueA = getSortValue(a, key);
        const valueB = getSortValue(b, key);

        const comparison = typeof valueA === "number"
            ? valueA - valueB
            : String(valueA).localeCompare(String(valueB), "pt-BR", { sensitivity: "base" });

        // empate cai na devolução mais antiga, para a ordem não ficar instável entre renders
        if (comparison === 0) return getSortValue(a, "returned") - getSortValue(b, "returned");

        return comparison * factor;
    });
}

/* ============================================================
   Opções dos selects
   ============================================================ */

function fillSelect(select, values, labelOf = value => value) {
    const previous = select.value;

    select.innerHTML = `<option value="">Todos</option>` + values
        .map(value => `<option value="${escapeHtml(value)}">${escapeHtml(labelOf(value))}</option>`)
        .join("");

    if (values.map(String).includes(previous)) select.value = previous;
}

// rótulo curto de cada perfil que aparece nas pendências (o nome técnico é a chave dos filtros)
let roleLabels = new Map();

function populateFilterOptions() {
    const sortPtBr = (a, b) => a.localeCompare(b, "pt-BR");
    const allItems = allReturns.flatMap(auditReturn => auditReturn.items || []);

    roleLabels = new Map(getResponsibleRoles(allItems).map(role => [role.name, role.label]));

    const reasons = [...new Set(allItems.map(item => item.audit_return_reason_name).filter(Boolean))].sort(sortPtBr);
    const roles = [...roleLabels.keys()].sort((a, b) => sortPtBr(roleLabels.get(a), roleLabels.get(b)));
    const consultants = [...new Set(allReturns.map(item => item.application_form?.consultant_name).filter(Boolean))].sort(sortPtBr);
    const auditors = [...new Set(allReturns.map(item => item.returned_by_name).filter(Boolean))].sort(sortPtBr);

    fillSelect(el("filterAuditReturnReason"), reasons);
    fillSelect(el("filterAuditReturnRole"), roles, name => roleLabels.get(name) || name);
    fillSelect(el("filterAuditReturnConsultant"), consultants);
    fillSelect(el("filterAuditReturnAuditor"), auditors);
}

/* ============================================================
   Painéis: por que devolvem e quem precisa corrigir
   ============================================================ */

// barras por pendência (uma devolução pode ter vários motivos e perfis). `keyOf` dá a chave do filtro e
// `labelOf` o texto exibido
function renderBarsPanel(container, items, { keyOf, labelOf, activeKey, dataAttr, emptyText }) {
    const counts = new Map();
    items.flatMap(auditReturn => auditReturn.items || []).forEach(item => {
        const key = keyOf(item);
        if (key) counts.set(key, (counts.get(key) || 0) + 1);
    });

    if (counts.size === 0) {
        container.innerHTML = `<li class="wdp-reasons-empty">${escapeHtml(emptyText)}</li>`;
        return;
    }

    const total = [...counts.values()].reduce((sum, value) => sum + value, 0);
    const entries = [...counts.entries()].sort((a, b) => b[1] - a[1] || labelOf(a[0]).localeCompare(labelOf(b[0]), "pt-BR"));
    const max = entries[0][1];
    const min = entries[entries.length - 1][1];

    container.innerHTML = entries.map(([key, count]) => {
        const isActive = activeKey === key;
        const isPeak = count === max && max > min;
        const share = Math.round((count / total) * 100);

        return `
            <li>
                <button type="button" class="wdp-reason${isActive ? " is-active" : ""}${isPeak ? " is-peak" : ""}" ${dataAttr}="${escapeHtml(key)}" aria-pressed="${isActive}">
                    <span class="wdp-reason-name">${escapeHtml(labelOf(key))}</span>
                    <span class="wdp-reason-count">${count} <span class="wdp-reason-share">${share}%</span></span>
                    <span class="wdp-reason-bar" aria-hidden="true"><span style="width: ${Math.max(4, (count / max) * 100)}%"></span></span>
                </button>
            </li>`;
    }).join("");
}

function renderPanels(items, filters) {
    renderBarsPanel(el("arpReasons"), filterItems(items, filters, { ignore: "reason" }), {
        keyOf: item => item.audit_return_reason_name,
        labelOf: key => key,
        activeKey: filters.reason,
        dataAttr: "data-reason",
        emptyText: "Sem pendências para mostrar.",
    });

    renderBarsPanel(el("arpRoles"), filterItems(items, filters, { ignore: "role" }), {
        keyOf: item => item.responsible_role_name,
        labelOf: key => roleLabels.get(key) || key,
        activeKey: filters.role,
        dataAttr: "data-role",
        emptyText: "Sem pendências para mostrar.",
    });
}

/* ============================================================
   Tabela
   ============================================================ */

function renderHead() {
    el("auditReturnsHead").innerHTML = `
        <tr>
            ${COLUMNS[currentView].map(column => {
                const mobile = column.hideOnMobile ? " data-hide-mobile" : "";
                return column.sort
                    ? `<th class="${column.className} is-sortable" data-sort="${column.sort}" role="button" tabindex="0" aria-sort="none"${mobile}>${column.label}<span class="sort-indicator" aria-hidden="true"></span></th>`
                    : `<th class="${column.className}"${mobile}>${column.label}</th>`;
            }).join("")}
        </tr>`;
}

function updateSortIndicators() {
    document.querySelectorAll("#auditReturnsHead th.is-sortable").forEach(th => {
        const isSorted = th.dataset.sort === currentSort.key;

        th.classList.toggle("is-sorted-asc", isSorted && currentSort.dir === "asc");
        th.classList.toggle("is-sorted-desc", isSorted && currentSort.dir === "desc");
        th.setAttribute("aria-sort", isSorted ? (currentSort.dir === "asc" ? "ascending" : "descending") : "none");
    });
}

const ICON_VIEW = `<svg viewBox="0 0 16 16" fill="none"><path d="M1 8s2.7-5 7-5 7 5 7 5-2.7 5-7 5-7-5-7-5z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><circle cx="8" cy="8" r="2.2" stroke="currentColor" stroke-width="1.4"/></svg>`;
const ICON_CHEVRON = `<svg viewBox="0 0 16 16" fill="none"><path d="M4 6l4 4 4-4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

function renderBeneficiaryCell(auditReturn) {
    const form = auditReturn.application_form || {};
    const cpf = form.beneficiary_cpf ? formatCPF(form.beneficiary_cpf) : "";
    const round = roundById.get(auditReturn.id) || 1;
    const roundTag = round > 1
        ? `<span class="arp-round-tag" title="Esta ficha já foi devolvida ${round - 1} ${round - 1 === 1 ? "vez" : "vezes"} antes">${ordinal(round)} devolução</span>`
        : "";

    return `
        <td>
            <div class="beneficiary-cell">
                <span class="beneficiary-cell-name">${escapeHtml(form.beneficiary_name || "—")}${roundTag}</span>
                <span class="beneficiary-cell-meta">${cpf ? `${escapeHtml(cpf)} · ` : ""}#${escapeHtml(auditReturn.application_form_id)}</span>
                <span class="beneficiary-cell-meta">Consultor: ${escapeHtml(form.consultant_name || "—")}</span>
            </div>
        </td>`;
}

function renderItemsCell(auditReturn) {
    const items = auditReturn.items || [];
    const reasons = [...new Set(items.map(item => item.audit_return_reason_name).filter(Boolean))].join(", ");

    return `
        <td>
            <div class="arp-items-cell">
                <span class="arp-items-count">${items.length} ${items.length === 1 ? "pendência" : "pendências"}</span>
                ${reasons ? `<span class="arp-items-reasons" title="${escapeHtml(reasons)}">${escapeHtml(reasons)}</span>` : ""}
            </div>
        </td>`;
}

// showAgo: em "Em correção" a coluna de dias já diz há quanto tempo, então a data vai sem o "há X"
function renderWhenCell(at, by, note = "", showAgo = true) {
    const timeAgo = showAgo ? formatTimeAgo(at) : "";

    return `
        <td>
            <div class="wdp-when-cell">
                <span class="wdp-when-date">${escapeHtml(formatTimestampDateToBR(at) || "—")}${timeAgo ? ` <span class="wdp-when-ago">${escapeHtml(timeAgo)}</span>` : ""}</span>
                <span class="wdp-when-by">por ${escapeHtml(by || "—")}</span>
                ${note ? `<span class="wdp-reason-cell-note" title="${escapeHtml(note)}">${escapeHtml(note)}</span>` : ""}
            </div>
        </td>`;
}

function renderDaysCell(auditReturn) {
    const days = daysBetween(auditReturn.returned_at);
    const isLate = days !== null && days >= LATE_AFTER_DAYS;
    const value = days === 0 ? "Hoje" : String(days ?? "—");
    const unit = days === 0 ? "" : days === 1 ? "dia" : "dias";

    return `
        <td>
            <span class="arp-days${isLate ? " is-late" : ""}"${isLate ? ` title="Em correção há ${LATE_AFTER_DAYS} dias ou mais"` : ""}>
                ${escapeHtml(value)}${unit ? `<span class="arp-days-unit">${unit}</span>` : ""}
            </span>
        </td>`;
}

function renderRow(auditReturn) {
    const form = auditReturn.application_form || {};
    const id = auditReturn.id;
    const isExpanded = expanded.has(id);
    const detailId = `arpDetail${id}`;

    // só a devolução aberta de uma ficha que ainda está em 15 pode ser reenviada
    const resubmitButton = canResubmitForms && isOpenReturn(auditReturn) && form.form_status_id === RETURNED_STATUS_ID ? `
        <button type="button" class="btn btn--outline btn--sm wdp-resume arp-resubmit" data-resubmit="${id}" aria-label="Reenviar para auditoria" title="Reenviar para auditoria">
            ${ICON_RESUBMIT}
            <span class="arp-resubmit-label">Reenviar</span>
        </button>` : "";

    const cells = [renderBeneficiaryCell(auditReturn), renderItemsCell(auditReturn)];

    if (currentView === "open") {
        cells.push(
            `<td><div class="arp-roles-cell">${renderResponsibleRoles(auditReturn.items)}</div></td>`,
            renderWhenCell(auditReturn.returned_at, auditReturn.returned_by_name, "", false),
            renderDaysCell(auditReturn),
        );
    } else {
        cells.push(
            renderWhenCell(auditReturn.returned_at, auditReturn.returned_by_name),
            renderWhenCell(auditReturn.resolved_at, auditReturn.resolved_by_name, (auditReturn.resolution_observation || "").trim()),
            `<td class="status-column"><span class="pill ${getStatusPillClass(form.form_status_name)}">${escapeHtml(form.form_status_name || "—")}</span></td>`,
        );
    }

    cells.push(`
        <td class="actions-column">
            <div class="table-actions">
                <button type="button" class="icon-btn arp-toggle" data-toggle="${id}" aria-expanded="${isExpanded}" aria-controls="${detailId}"
                        title="${isExpanded ? "Esconder pendências" : "Ver pendências"}" aria-label="${isExpanded ? "Esconder pendências" : "Ver pendências"}">${ICON_CHEVRON}</button>
                <button type="button" class="icon-btn" data-view="${id}" title="Visualizar ficha" aria-label="Visualizar ficha">${ICON_VIEW}</button>
                ${resubmitButton}
            </div>
        </td>`);

    // marca as células das colunas que somem no celular, na mesma ordem do cabeçalho
    const markedCells = cells.map((cell, index) => COLUMNS[currentView][index]?.hideOnMobile
        ? cell.replace("<td", "<td data-hide-mobile")
        : cell);

    const row = `<tr data-id="${id}" tabindex="0"${isExpanded ? ` class="is-expanded"` : ""}>${markedCells.join("")}</tr>`;

    if (!isExpanded) return row;

    const detail = `
        <tr class="arp-detail-row" id="${detailId}">
            <td colspan="${COLUMNS[currentView].length}">
                <div class="arp-detail">
                    ${renderReturnRound(auditReturn, { number: roundById.get(id) || 1, headingLevel: 4 })}
                </div>
            </td>
        </tr>`;

    return row + detail;
}

function renderEmptyRow(filters) {
    const colspan = COLUMNS[currentView].length;
    let content;

    if (hasActiveFilters(filters)) {
        content = `
            <div class="forms-empty-state">
                <span>Nenhuma devolução encontrada para os filtros selecionados.</span>
                <button type="button" class="btn btn--outline btn--sm" data-clear-filters>Limpar filtros</button>
            </div>`;
    } else if (filters.mine && getViewItems().length > 0) {
        content = `
            <div class="forms-empty-state">
                <span>Nenhuma pendência indicada para o seu perfil.</span>
                <button type="button" class="btn btn--outline btn--sm" data-show-all>Ver todas as devoluções</button>
            </div>`;
    } else if (currentView === "open") {
        content = `Nenhuma ficha em correção. Quando a auditoria devolver uma ficha, ela aparece aqui.`;
    } else {
        content = `Nenhuma ficha foi corrigida e reenviada até agora.`;
    }

    return `<tr class="forms-empty-row"><td colspan="${colspan}">${content}</td></tr>`;
}

function renderTable(items, filters) {
    el("auditReturnsBody").innerHTML = items.length
        ? items.map(renderRow).join("")
        : renderEmptyRow(filters);
}

/* ============================================================
   Render geral
   ============================================================ */

function renderViewSwitch() {
    document.querySelectorAll("[data-view-switch]").forEach(button => {
        const view = button.dataset.viewSwitch;
        const isCurrent = view === currentView;

        button.classList.toggle("is-active", isCurrent);
        button.setAttribute("aria-pressed", String(isCurrent));
        button.querySelector(".wdp-switch-count").textContent = getViewItems(view).length;
    });
}

function updateHeaderCount() {
    const open = getViewItems("open");
    const late = open.filter(auditReturn => (daysBetween(auditReturn.returned_at) ?? 0) >= LATE_AFTER_DAYS).length;

    el("auditReturnsCount").textContent = `${open.length} ${open.length === 1 ? "ficha" : "fichas"} em correção`
        + (late ? ` · ${late} há ${LATE_AFTER_DAYS} dias ou mais` : "");
}

function updateResultCount(shown, total) {
    el("auditReturnsResult").textContent = shown === total
        ? `${total} ${total === 1 ? "registro" : "registros"}`
        : `${shown} de ${total} registros`;
}

function applyFilters() {
    const filters = getActiveFilters();
    const items = getViewItems();
    const filtered = filterItems(items, filters);

    renderViewSwitch();
    renderPanels(items, filters);
    renderTable(sortItems(filtered), filters);
    updateSortIndicators();
    updateResultCount(filtered.length, items.length);

    el("filterAuditReturnClear").classList.toggle("is-hidden", !hasActiveFilters(filters));
}

function clearFilters() {
    ["filterAuditReturnSearch", "filterAuditReturnReason", "filterAuditReturnRole", "filterAuditReturnConsultant",
        "filterAuditReturnAuditor", "filterAuditReturnDateFrom", "filterAuditReturnDateTo"]
        .forEach(id => { el(id).value = ""; });

    applyFilters();
}

async function loadReturns() {
    try {
        const response = await fetchWithAuth("/entrevista-adesao/application-form-audit-returns");

        if (!response.ok) {
            throw new Error(await getErrorMessage(response, "Erro ao carregar as devoluções"));
        }

        allReturns = await response.json();

        computeRounds();
        populateFilterOptions();
        updateHeaderCount();
        applyFilters();
    } catch (error) {
        el("auditReturnsBody").innerHTML = `<tr class="forms-empty-row"><td colspan="${COLUMNS[currentView].length}">Não foi possível carregar as devoluções. Recarregue a página para tentar de novo.</td></tr>`;
        notyf.error(error.message || "Erro ao carregar as devoluções");
    }
}

function setView(view) {
    if (view === currentView) return;

    currentView = view;
    // em correção, a mais antiga primeiro; reenviadas, a mais recente primeiro
    currentSort = view === "resolved" ? { key: "resolved", dir: "desc" } : { key: "returned", dir: "asc" };
    expanded.clear();

    renderHead();
    applyFilters();
}

function toggleSort(th) {
    const key = th.dataset.sort;

    currentSort = key === currentSort.key
        ? { key, dir: currentSort.dir === "asc" ? "desc" : "asc" }
        : { key, dir: DESC_FIRST_SORT_KEYS.has(key) ? "desc" : "asc" };

    applyFilters();
}

function findReturn(id) {
    return allReturns.find(item => String(item.id) === String(id));
}

function openView(auditReturn) {
    openViewFormModal(auditReturn.application_form_id, { onChanged: loadReturns });
}

// "Só as do meu perfil": só faz sentido para quem aparece como responsável em alguma pendência
function setupMineToggle() {
    const label = el("arpMineLabel");
    const checkbox = el("filterAuditReturnMine");
    const roleLabel = getResponsibleLabel(user?.role_name);

    el("arpMineHint").textContent = user?.role_name ? `(${roleLabel})` : "";
    checkbox.checked = MINE_BY_DEFAULT.includes(user?.role_name);
    label.hidden = !user?.role_name;
}

document.addEventListener("DOMContentLoaded", async () => {
    renderHead();

    user = await getLoggedUser();
    canResubmitForms = canResubmit(user);
    setupMineToggle();

    loadReturns();

    // ---------- Filtros ----------
    el("filterAuditReturnSearch").addEventListener("input", applyFilters);
    ["filterAuditReturnReason", "filterAuditReturnRole", "filterAuditReturnConsultant", "filterAuditReturnAuditor",
        "filterAuditReturnDateFrom", "filterAuditReturnDateTo", "filterAuditReturnMine"]
        .forEach(id => el(id).addEventListener("change", applyFilters));
    el("filterAuditReturnClear").addEventListener("click", clearFilters);

    // ---------- Painéis como atalho de filtro (clicar de novo desfaz) ----------
    el("arpReasons").addEventListener("click", (event) => {
        const button = event.target.closest("[data-reason]");
        if (!button) return;

        const select = el("filterAuditReturnReason");
        select.value = select.value === button.dataset.reason ? "" : button.dataset.reason;
        applyFilters();
    });

    el("arpRoles").addEventListener("click", (event) => {
        const button = event.target.closest("[data-role]");
        if (!button) return;

        const select = el("filterAuditReturnRole");
        select.value = select.value === button.dataset.role ? "" : button.dataset.role;
        applyFilters();
    });

    // ---------- Abas ----------
    document.querySelectorAll("[data-view-switch]").forEach(button => {
        button.addEventListener("click", () => setView(button.dataset.viewSwitch));
    });

    // ---------- Ordenação ----------
    const head = el("auditReturnsHead");
    head.addEventListener("click", (event) => {
        const th = event.target.closest("th.is-sortable");
        if (th) toggleSort(th);
    });
    head.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;

        const th = event.target.closest("th.is-sortable");
        if (!th) return;

        event.preventDefault();
        toggleSort(th);
    });

    // ---------- Linhas ----------
    const body = el("auditReturnsBody");
    body.addEventListener("click", (event) => {
        if (event.target.closest("[data-clear-filters]")) {
            clearFilters();
            return;
        }

        if (event.target.closest("[data-show-all]")) {
            el("filterAuditReturnMine").checked = false;
            applyFilters();
            return;
        }

        const toggleButton = event.target.closest("[data-toggle]");
        if (toggleButton) {
            const id = Number(toggleButton.dataset.toggle);
            if (expanded.has(id)) expanded.delete(id);
            else expanded.add(id);

            applyFilters();
            // o botão foi recriado: o foco volta para ele, para o teclado não se perder
            body.querySelector(`[data-toggle="${id}"]`)?.focus();
            return;
        }

        const resubmitButton = event.target.closest("[data-resubmit]");
        if (resubmitButton) {
            const auditReturn = findReturn(resubmitButton.dataset.resubmit);
            if (auditReturn) openResubmitModal(toForm(auditReturn), { auditReturn, onDone: loadReturns });
            return;
        }

        const viewButton = event.target.closest("[data-view]");
        if (viewButton) {
            const auditReturn = findReturn(viewButton.dataset.view);
            if (auditReturn) openView(auditReturn);
            return;
        }

        if (event.target.closest(".table-actions, a, .arp-detail-row")) return;

        const row = event.target.closest("tr[data-id]");
        const auditReturn = row && findReturn(row.dataset.id);
        if (auditReturn) openView(auditReturn);
    });

    body.addEventListener("keydown", (event) => {
        if (event.key !== "Enter") return;

        const row = event.target.closest("tr[data-id]");
        const auditReturn = row && event.target === row && findReturn(row.dataset.id);
        if (auditReturn) openView(auditReturn);
    });
});
