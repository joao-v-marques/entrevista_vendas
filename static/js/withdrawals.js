import { fetchWithAuth, getLoggedUser, getErrorMessage } from "./utils/apiHelper.js";
import { escapeHtml, formatCPF } from "./utils/detailsView.js";
import { getStatusPillClass } from "./utils/statusPill.js";
import { formatTimestampDateToBR } from "./utils/dateUtils.js";
import {
    FORM_STAGES, getStage, canWithdraw, formatTimeAgo,
    renderStageDots, renderStageFunnel, WITHDRAWN_STATUS_ID,
} from "./utils/formStages.js";
import { openViewFormModal } from "./formsModals/viewFormModal.js";
import { openResumeModal } from "./withdrawalModals/withdrawalModals.js";

// Tela de desistências: as fichas pausadas porque o beneficiário desistiu ("Em desistência") e o histórico das
// que foram retomadas ("Retomadas"). Os dois painéis do topo respondem onde e por que os beneficiários
// desistem e também servem de filtro.

// todas as desistências que o usuário enxerga (GET /application-form-withdrawals); os filtros atuam sobre
// ela sem novo request
let allWithdrawals = [];
let canResume = false;

// "active" = ainda não retomadas; "reverted" = histórico de retomadas
let currentView = "active";

let currentSort = { key: "registered", dir: "desc" };
const DESC_FIRST_SORT_KEYS = new Set(["registered", "reverted"]);

// colunas de cada aba. `sort` é a chave usada em getSortValue
const COLUMNS = {
    active: [
        { label: "Beneficiário", sort: "beneficiary", className: "wdp-col-beneficiary" },
        { label: "Parou em", sort: "stage", className: "wdp-col-stage" },
        { label: "Motivo", sort: "reason", className: "wdp-col-reason" },
        { label: "Desistência", sort: "registered", className: "wdp-col-date" },
        { label: "Ações", className: "actions-column" },
    ],
    reverted: [
        { label: "Beneficiário", sort: "beneficiary", className: "wdp-col-beneficiary" },
        { label: "Parou em", sort: "stage", className: "wdp-col-stage" },
        { label: "Motivo", sort: "reason", className: "wdp-col-reason" },
        { label: "Desistência", sort: "registered", className: "wdp-col-date" },
        { label: "Retomada", sort: "reverted", className: "wdp-col-date" },
        { label: "Status atual", sort: "status", className: "status-column" },
        { label: "Ações", className: "actions-column" },
    ],
};

const el = id => document.getElementById(id);

/* ============================================================
   Dados e filtros
   ============================================================ */

const isActive = withdrawal => !withdrawal.reverted_at;

function getViewItems(view = currentView) {
    return allWithdrawals.filter(withdrawal => (view === "active") === isActive(withdrawal));
}

// a ficha no formato que os modais esperam
function toForm(withdrawal) {
    const form = withdrawal.application_form || {};

    return {
        id: withdrawal.application_form_id,
        beneficiary_name: form.beneficiary_name,
        beneficiary_cpf: form.beneficiary_cpf,
        consultant_name: form.consultant_name,
        form_status_id: form.form_status_id,
    };
}

// "YYYY-MM-DD" no fuso local, para comparar com o <input type="date"> (registered_at é timestamptz)
function toLocalISODate(value) {
    const date = new Date(value);
    if (isNaN(date)) return "";

    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");

    return `${date.getFullYear()}-${month}-${day}`;
}

function getActiveFilters() {
    return {
        search: el("filterWithdrawalSearch").value.trim().toLowerCase(),
        stage: el("filterWithdrawalStage").value,
        reason: el("filterWithdrawalReason").value,
        consultant: el("filterWithdrawalConsultant").value,
        dateFrom: el("filterWithdrawalDateFrom").value,
        dateTo: el("filterWithdrawalDateTo").value,
    };
}

function hasActiveFilters(filters) {
    return Object.values(filters).some(Boolean);
}

// `ignore` deixa um filtro de fora: cada painel conta com os *demais* filtros, senão ao filtrar por uma
// etapa todas as outras zerariam
function filterItems(items, filters, { ignore = null } = {}) {
    return items.filter(withdrawal => {
        const form = withdrawal.application_form || {};
        const cpf = form.beneficiary_cpf || "";
        const haystack = `${form.beneficiary_name || ""} ${cpf} ${formatCPF(cpf)} #${withdrawal.application_form_id}`.toLowerCase();
        const date = toLocalISODate(withdrawal.registered_at);

        return (!filters.search || haystack.includes(filters.search))
            && (ignore === "stage" || !filters.stage || String(withdrawal.previous_form_status_id) === filters.stage)
            && (ignore === "reason" || !filters.reason || withdrawal.withdrawal_reason_name === filters.reason)
            && (!filters.consultant || form.consultant_name === filters.consultant)
            && (!filters.dateFrom || (date && date >= filters.dateFrom))
            && (!filters.dateTo || (date && date <= filters.dateTo));
    });
}

function getSortValue(withdrawal, key) {
    const time = value => {
        const parsed = new Date(value).getTime();
        return isNaN(parsed) ? 0 : parsed;
    };

    if (key === "registered") return time(withdrawal.registered_at);
    if (key === "reverted") return time(withdrawal.reverted_at);
    // pela ordem do fluxo, e não pelo nome da etapa
    if (key === "stage") return FORM_STAGES.findIndex(stage => stage.id === withdrawal.previous_form_status_id);
    if (key === "reason") return withdrawal.withdrawal_reason_name || "";
    if (key === "status") return withdrawal.application_form?.form_status_name || "";
    return withdrawal.application_form?.beneficiary_name || "";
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

        // empate cai na desistência mais recente, para a ordem não ficar instável entre renders
        if (comparison === 0) return getSortValue(b, "registered") - getSortValue(a, "registered");

        return comparison * factor;
    });
}

/* ============================================================
   Opções dos selects
   ============================================================ */

function fillSelect(select, values, labelOf = value => value, allLabel = "Todos") {
    const previous = select.value;

    select.innerHTML = `<option value="">${allLabel}</option>` + values
        .map(value => `<option value="${escapeHtml(value)}">${escapeHtml(labelOf(value))}</option>`)
        .join("");

    if (values.map(String).includes(previous)) select.value = previous;
}

function populateFilterOptions() {
    const sortPtBr = (a, b) => a.localeCompare(b, "pt-BR");

    const reasons = [...new Set(allWithdrawals.map(item => item.withdrawal_reason_name).filter(Boolean))].sort(sortPtBr);
    const consultants = [...new Set(allWithdrawals.map(item => item.application_form?.consultant_name).filter(Boolean))].sort(sortPtBr);

    fillSelect(el("filterWithdrawalStage"), FORM_STAGES.map(stage => String(stage.id)), id => getStage(id).name, "Todas");
    fillSelect(el("filterWithdrawalReason"), reasons);
    fillSelect(el("filterWithdrawalConsultant"), consultants);
}

/* ============================================================
   Painéis: onde e por que desistem
   ============================================================ */

function renderStagesPanel(items, filters) {
    const counts = new Map();
    filterItems(items, filters, { ignore: "stage" }).forEach(withdrawal => {
        counts.set(withdrawal.previous_form_status_id, (counts.get(withdrawal.previous_form_status_id) || 0) + 1);
    });

    el("wdpStages").innerHTML = renderStageFunnel(counts, filters.stage || null);
}

function renderReasonsPanel(items, filters) {
    const scoped = filterItems(items, filters, { ignore: "reason" });
    const counts = new Map();
    scoped.forEach(withdrawal => {
        const name = withdrawal.withdrawal_reason_name || "Sem motivo";
        counts.set(name, (counts.get(name) || 0) + 1);
    });

    const container = el("wdpReasons");

    if (counts.size === 0) {
        container.innerHTML = `<li class="wdp-reasons-empty">Sem desistências para mostrar.</li>`;
        return;
    }

    const entries = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "pt-BR"));
    const max = entries[0][1];
    // destaca o(s) motivo(s) mais frequentes só quando se sobressaem dos demais
    const min = entries[entries.length - 1][1];

    container.innerHTML = entries.map(([name, count]) => {
        const isActive = filters.reason === name;
        const isPeak = count === max && max > min;
        const share = Math.round((count / scoped.length) * 100);

        return `
            <li>
                <button type="button" class="wdp-reason${isActive ? " is-active" : ""}${isPeak ? " is-peak" : ""}" data-reason="${escapeHtml(name)}" aria-pressed="${isActive}">
                    <span class="wdp-reason-name">${escapeHtml(name)}</span>
                    <span class="wdp-reason-count">${count} <span class="wdp-reason-share">${share}%</span></span>
                    <span class="wdp-reason-bar" aria-hidden="true"><span style="width: ${Math.max(4, (count / max) * 100)}%"></span></span>
                </button>
            </li>`;
    }).join("");
}

/* ============================================================
   Tabela
   ============================================================ */

function renderHead() {
    el("withdrawalsHead").innerHTML = `
        <tr>
            ${COLUMNS[currentView].map(column => column.sort
                ? `<th class="${column.className} is-sortable" data-sort="${column.sort}" role="button" tabindex="0" aria-sort="none">${column.label}<span class="sort-indicator" aria-hidden="true"></span></th>`
                : `<th class="${column.className}">${column.label}</th>`
            ).join("")}
        </tr>`;
}

function updateSortIndicators() {
    document.querySelectorAll("#withdrawalsHead th.is-sortable").forEach(th => {
        const isSorted = th.dataset.sort === currentSort.key;

        th.classList.toggle("is-sorted-asc", isSorted && currentSort.dir === "asc");
        th.classList.toggle("is-sorted-desc", isSorted && currentSort.dir === "desc");
        th.setAttribute("aria-sort", isSorted ? (currentSort.dir === "asc" ? "ascending" : "descending") : "none");
    });
}

const ICON_VIEW = `<svg viewBox="0 0 16 16" fill="none"><path d="M1 8s2.7-5 7-5 7 5 7 5-2.7 5-7 5-7-5-7-5z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><circle cx="8" cy="8" r="2.2" stroke="currentColor" stroke-width="1.4"/></svg>`;
const ICON_RESUME = `<svg viewBox="0 0 16 16" fill="none"><path d="M5 3.2v9.6L12.5 8 5 3.2z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>`;

function renderBeneficiaryCell(withdrawal) {
    const form = withdrawal.application_form || {};
    const cpf = form.beneficiary_cpf ? formatCPF(form.beneficiary_cpf) : "";

    return `
        <td>
            <div class="beneficiary-cell">
                <span class="beneficiary-cell-name">${escapeHtml(form.beneficiary_name || "—")}</span>
                <span class="beneficiary-cell-meta">${cpf ? `${escapeHtml(cpf)} · ` : ""}#${escapeHtml(withdrawal.application_form_id)}</span>
                <span class="beneficiary-cell-meta">Consultor: ${escapeHtml(form.consultant_name || "—")}</span>
            </div>
        </td>`;
}

function renderStageCell(withdrawal) {
    const stage = getStage(withdrawal.previous_form_status_id);

    return `
        <td>
            <div class="wdp-stage-cell">
                ${renderStageDots(withdrawal.previous_form_status_id)}
                <span>${escapeHtml(stage?.name || withdrawal.previous_form_status_name || "—")}</span>
            </div>
        </td>`;
}

function renderReasonCell(withdrawal) {
    const observation = (withdrawal.observations || "").trim();

    return `
        <td>
            <div class="wdp-reason-cell">
                <span class="wdp-reason-cell-name">${escapeHtml(withdrawal.withdrawal_reason_name || "—")}</span>
                ${observation ? `<span class="wdp-reason-cell-note" title="${escapeHtml(observation)}">${escapeHtml(observation)}</span>` : ""}
            </div>
        </td>`;
}

function renderWhenCell(at, by, note = "") {
    const timeAgo = formatTimeAgo(at);

    return `
        <td>
            <div class="wdp-when-cell">
                <span class="wdp-when-date">${escapeHtml(formatTimestampDateToBR(at) || "—")}${timeAgo ? ` <span class="wdp-when-ago">${escapeHtml(timeAgo)}</span>` : ""}</span>
                <span class="wdp-when-by">por ${escapeHtml(by || "—")}</span>
                ${note ? `<span class="wdp-reason-cell-note" title="${escapeHtml(note)}">${escapeHtml(note)}</span>` : ""}
            </div>
        </td>`;
}

function renderRow(withdrawal) {
    const form = withdrawal.application_form || {};
    const id = withdrawal.id;

    // só a desistência ativa de uma ficha que ainda está em 14 pode ser retomada
    const resumeButton = canResume && isActive(withdrawal) && form.form_status_id === WITHDRAWN_STATUS_ID ? `
        <button type="button" class="btn btn--outline btn--sm wdp-resume" data-resume="${id}">
            <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M5 3.2v9.6L12.5 8 5 3.2z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>
            Retomar
        </button>` : "";

    const cells = [
        renderBeneficiaryCell(withdrawal),
        renderStageCell(withdrawal),
        renderReasonCell(withdrawal),
        renderWhenCell(withdrawal.registered_at, withdrawal.registered_by_name),
    ];

    if (currentView === "reverted") {
        cells.push(
            renderWhenCell(withdrawal.reverted_at, withdrawal.reverted_by_name, (withdrawal.reversal_observation || "").trim()),
            `<td class="status-column"><span class="pill ${getStatusPillClass(form.form_status_name)}">${escapeHtml(form.form_status_name || "—")}</span></td>`,
        );
    }

    cells.push(`
        <td class="actions-column">
            <div class="table-actions">
                <button type="button" class="icon-btn" data-view="${id}" title="Visualizar ficha" aria-label="Visualizar ficha">${ICON_VIEW}</button>
                ${resumeButton}
            </div>
        </td>`);

    return `<tr data-id="${id}" tabindex="0">${cells.join("")}</tr>`;
}

function renderEmptyRow(filters) {
    const colspan = COLUMNS[currentView].length;
    let content;

    if (hasActiveFilters(filters)) {
        content = `
            <div class="forms-empty-state">
                <span>Nenhuma desistência encontrada para os filtros selecionados.</span>
                <button type="button" class="btn btn--outline btn--sm" data-clear-filters>Limpar filtros</button>
            </div>`;
    } else if (currentView === "active") {
        content = `
            <div class="forms-empty-state">
                <span>Nenhuma ficha em desistência. Quando um beneficiário desistir, registre pela lista de Formulários.</span>
                <a class="btn btn--outline btn--sm" href="/entrevista-adesao/fichas">Ir para Formulários</a>
            </div>`;
    } else {
        content = `Nenhuma ficha foi retomada até agora.`;
    }

    return `<tr class="forms-empty-row"><td colspan="${colspan}">${content}</td></tr>`;
}

function renderTable(items, filters) {
    el("withdrawalsBody").innerHTML = items.length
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
    const total = getViewItems("active").length;
    el("withdrawalsCount").textContent = `${total} ${total === 1 ? "ficha" : "fichas"} em desistência`;
}

function updateResultCount(shown, total) {
    el("withdrawalsResult").textContent = shown === total
        ? `${total} ${total === 1 ? "registro" : "registros"}`
        : `${shown} de ${total} registros`;
}

function applyFilters() {
    const filters = getActiveFilters();
    const items = getViewItems();
    const filtered = filterItems(items, filters);

    renderViewSwitch();
    renderStagesPanel(items, filters);
    renderReasonsPanel(items, filters);
    renderTable(sortItems(filtered), filters);
    updateSortIndicators();
    updateResultCount(filtered.length, items.length);

    el("filterWithdrawalClear").classList.toggle("is-hidden", !hasActiveFilters(filters));
}

function clearFilters() {
    ["filterWithdrawalSearch", "filterWithdrawalStage", "filterWithdrawalReason",
        "filterWithdrawalConsultant", "filterWithdrawalDateFrom", "filterWithdrawalDateTo"]
        .forEach(id => { el(id).value = ""; });

    applyFilters();
}

async function loadWithdrawals() {
    try {
        const response = await fetchWithAuth("/entrevista-adesao/application-form-withdrawals");

        if (!response.ok) {
            throw new Error(await getErrorMessage(response, "Erro ao carregar as desistências"));
        }

        allWithdrawals = await response.json();

        populateFilterOptions();
        updateHeaderCount();
        applyFilters();
    } catch (error) {
        el("withdrawalsBody").innerHTML = `<tr class="forms-empty-row"><td colspan="${COLUMNS[currentView].length}">Não foi possível carregar as desistências. Recarregue a página para tentar de novo.</td></tr>`;
        notyf.error(error.message || "Erro ao carregar as desistências");
    }
}

function setView(view) {
    if (view === currentView) return;

    currentView = view;
    // cada aba começa pela sua data mais recente
    currentSort = { key: view === "reverted" ? "reverted" : "registered", dir: "desc" };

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

function findWithdrawal(id) {
    return allWithdrawals.find(item => String(item.id) === String(id));
}

function openView(withdrawal) {
    openViewFormModal(withdrawal.application_form_id, { onChanged: loadWithdrawals });
}

document.addEventListener("DOMContentLoaded", async () => {
    renderHead();

    const user = await getLoggedUser();
    canResume = canWithdraw(user);

    loadWithdrawals();

    // ---------- Filtros ----------
    el("filterWithdrawalSearch").addEventListener("input", applyFilters);
    ["filterWithdrawalStage", "filterWithdrawalReason", "filterWithdrawalConsultant",
        "filterWithdrawalDateFrom", "filterWithdrawalDateTo"]
        .forEach(id => el(id).addEventListener("change", applyFilters));
    el("filterWithdrawalClear").addEventListener("click", clearFilters);

    // ---------- Painéis como atalho de filtro (clicar de novo desfaz) ----------
    el("wdpStages").addEventListener("click", (event) => {
        const button = event.target.closest("[data-stage]");
        if (!button) return;

        const select = el("filterWithdrawalStage");
        select.value = select.value === button.dataset.stage ? "" : button.dataset.stage;
        applyFilters();
    });

    el("wdpReasons").addEventListener("click", (event) => {
        const button = event.target.closest("[data-reason]");
        if (!button) return;

        const select = el("filterWithdrawalReason");
        select.value = select.value === button.dataset.reason ? "" : button.dataset.reason;
        applyFilters();
    });

    // ---------- Abas ----------
    document.querySelectorAll("[data-view-switch]").forEach(button => {
        button.addEventListener("click", () => setView(button.dataset.viewSwitch));
    });

    // ---------- Ordenação ----------
    const head = el("withdrawalsHead");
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
    const body = el("withdrawalsBody");
    body.addEventListener("click", (event) => {
        if (event.target.closest("[data-clear-filters]")) {
            clearFilters();
            return;
        }

        const resumeButton = event.target.closest("[data-resume]");
        if (resumeButton) {
            const withdrawal = findWithdrawal(resumeButton.dataset.resume);
            if (withdrawal) openResumeModal(toForm(withdrawal), { withdrawal, onDone: loadWithdrawals });
            return;
        }

        const viewButton = event.target.closest("[data-view]");
        if (viewButton) {
            const withdrawal = findWithdrawal(viewButton.dataset.view);
            if (withdrawal) openView(withdrawal);
            return;
        }

        if (event.target.closest(".table-actions, a")) return;

        const row = event.target.closest("tr[data-id]");
        const withdrawal = row && findWithdrawal(row.dataset.id);
        if (withdrawal) openView(withdrawal);
    });

    body.addEventListener("keydown", (event) => {
        if (event.key !== "Enter") return;

        const row = event.target.closest("tr[data-id]");
        const withdrawal = row && event.target === row && findWithdrawal(row.dataset.id);
        if (withdrawal) openView(withdrawal);
    });
});
