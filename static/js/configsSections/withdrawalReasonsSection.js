// Seção "Motivos de cancelamento" de Configurações: as opções que aparecem ao registrar o cancelamento
// da ficha. Mesmo arranjo da seção de setores (sectorsSection.js).
import { fetchWithAuth, getErrorMessage } from "../utils/apiHelper.js";
import { escapeHtml } from "../utils/htmlEscape.js";
import { setModalVisible, registerModalDismiss } from "../utils/modalControl.js";
import { getFormSubmitButton, setSubmitLoading } from "../utils/submitLoading.js";

// espelha WITHDRAWAL_REASON_NAME_MAX_LENGTH em services/withdrawal_reasons_services.py — o backend
// recusa nomes maiores, então validar aqui evita um round-trip só para tomar 400
const REASON_NAME_MAX_LENGTH = 255;

// Motivos não têm exclusão: o backend só expõe deactivate/reactivate, e os cancelamentos já registrados
// apontam para o motivo (FK ON DELETE RESTRICT). Desativar só tira a opção do registro de novos
// cancelamentos. As duas ações compartilham o mesmo modal de confirmação; este mapa é o que muda entre elas.
const TOGGLE_ACTIONS = {
    deactivate: {
        title: "Desativar motivo",
        confirmLabel: "Desativar",
        confirmClass: "btn--danger",
        loadingLabel: "Desativando...",
        method: "DELETE",
        path: reasonId => `/entrevista-adesao/withdrawal-reasons/${reasonId}/deactivate`,
        successMessage: "Motivo desativado",
        errorMessage: "Erro ao desativar o motivo",
        buildText: safeName => `Desativar o motivo <strong>${safeName}</strong>? Ele deixa de aparecer ao registrar novos cancelamentos. Os cancelamentos que já usaram este motivo continuam com ele no histórico.`,
    },
    reactivate: {
        title: "Reativar motivo",
        confirmLabel: "Reativar",
        confirmClass: "btn--primary",
        loadingLabel: "Reativando...",
        method: "PATCH",
        path: reasonId => `/entrevista-adesao/withdrawal-reasons/${reasonId}/reactivate`,
        successMessage: "Motivo reativado",
        errorMessage: "Erro ao reativar o motivo",
        buildText: safeName => `Reativar o motivo <strong>${safeName}</strong>? Ele volta a aparecer ao registrar um cancelamento.`,
    },
};

// guarda a lista completa carregada; os filtros atuam sobre ela sem novo request
let allReasons = [];

// ordenação atual da tabela; o backend já devolve por nome, mas por status ajuda
// a separar de uma vez os motivos que saíram de uso
let currentSort = { key: "name", dir: "asc" };

// o que o modal de confirmação está prestes a fazer: { reason, action }
let reasonToToggle = null;

// aplica os filtros ativos sobre allReasons e retorna apenas os correspondentes
function getFilteredReasons() {
    const search = document.getElementById("filterReasonName").value.trim().toLowerCase();
    const status = document.getElementById("filterReasonStatus").value; // "1", "0" ou ""

    return allReasons.filter(reason => {
        // o id entra na busca porque a tabela mostra "#12" abaixo do nome
        const haystack = `${reason.name || ""} #${reason.id}`.toLowerCase();
        const matchesSearch = !search || haystack.includes(search);
        const matchesStatus = status === "" || String(reason.is_active ? 1 : 0) === status;

        return matchesSearch && matchesStatus;
    });
}

// valor usado na comparação de cada coluna ordenável
function getSortValue(reason, key) {
    if (key === "status") return reason.is_active ? 1 : 0;
    return reason.name || "";
}

// ordena uma cópia da lista para não mexer na ordem original de allReasons
function sortReasons(reasons) {
    const { key, dir } = currentSort;
    const factor = dir === "desc" ? -1 : 1;

    return [...reasons].sort((a, b) => {
        const valueA = getSortValue(a, key);
        const valueB = getSortValue(b, key);

        const comparison = typeof valueA === "number"
            ? valueA - valueB
            : String(valueA).localeCompare(String(valueB), "pt-BR", { sensitivity: "base" });

        // empate cai para o nome, para a ordem não ficar instável entre renders
        if (comparison === 0 && key !== "name") {
            return String(a.name || "").localeCompare(String(b.name || ""), "pt-BR");
        }

        return comparison * factor;
    });
}

// reflete a ordenação atual nos cabeçalhos (seta + aria-sort para leitores de tela)
function updateSortIndicators() {
    document.querySelectorAll(".reasons-table th.is-sortable").forEach(th => {
        const isActive = th.dataset.sort === currentSort.key;

        th.classList.toggle("is-sorted-asc", isActive && currentSort.dir === "asc");
        th.classList.toggle("is-sorted-desc", isActive && currentSort.dir === "desc");
        th.setAttribute("aria-sort", isActive ? (currentSort.dir === "asc" ? "ascending" : "descending") : "none");
    });
}

// "7 motivos" quando não há filtro; "3 de 7 motivos" quando há
function updateReasonsCount(shown, total) {
    const counter = document.getElementById("reasonsCount");
    const label = total === 1 ? "motivo" : "motivos";

    counter.textContent = shown === total ? `${total} ${label}` : `${shown} de ${total} ${label}`;
}

// renderiza a tabela a partir de uma lista já filtrada e ordenada
function renderReasonsTable(reasons) {
    const tbody = document.getElementById("tbodyReasons");
    tbody.innerHTML = "";

    if (reasons.length === 0) {
        tbody.innerHTML = `<tr class="forms-empty-row"><td colspan="3">Nenhum motivo encontrado.</td></tr>`;
        return;
    }

    const fragment = document.createDocumentFragment();

    reasons.forEach(reason => {
        const tr = document.createElement("tr");
        const statusPill = reason.is_active
            ? `<span class="pill pill--green">Ativo</span>`
            : `<span class="pill pill--gray">Inativo</span>`;

        // um motivo ativo só pode ser desativado, e vice-versa
        const toggleButton = reason.is_active
            ? `<button class="icon-btn icon-btn--danger btn-toggle-reason" data-id="${escapeHtml(reason.id)}" data-action="deactivate" title="Desativar" aria-label="Desativar">
                    <svg viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.4"/><path d="M4.2 4.2l7.6 7.6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
               </button>`
            : `<button class="icon-btn btn-toggle-reason" data-id="${escapeHtml(reason.id)}" data-action="reactivate" title="Reativar" aria-label="Reativar">
                    <svg viewBox="0 0 16 16" fill="none"><path d="M13.2 8a5.2 5.2 0 1 1-1.7-3.85" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><path d="M13.4 2.4v3.1h-3.1" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
               </button>`;

        tr.innerHTML = `
            <td>
                <div class="sector-cell">
                    <span class="sector-cell-name">${escapeHtml(reason.name)}</span>
                    <span class="sector-cell-meta">#${escapeHtml(reason.id)}</span>
                </div>
            </td>
            <td class="status-column">${statusPill}</td>
            <td class="actions-column">
                <div class="table-actions">
                    <button class="icon-btn btn-edit-reason" data-id="${escapeHtml(reason.id)}" title="Editar" aria-label="Editar">
                        <svg viewBox="0 0 16 16" fill="none"><path d="M11.5 2.5l2 2L6 12l-2.7.7L4 10l7.5-7.5z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>
                    </button>
                    ${toggleButton}
                </div>
            </td>
        `;

        fragment.appendChild(tr);
    });

    tbody.appendChild(fragment);
}

function applyFilters() {
    const filtered = getFilteredReasons();

    renderReasonsTable(sortReasons(filtered));
    updateSortIndicators();
    updateReasonsCount(filtered.length, allReasons.length);
}

async function populateReasonsTable() {
    const tbody = document.getElementById("tbodyReasons");
    try {
        const response = await fetchWithAuth("/entrevista-adesao/withdrawal-reasons");

        if (!response.ok) {
            const errorJSON = await response.json().catch(() => null);
            throw new Error(errorJSON?.message || "Erro ao carregar os motivos de cancelamento");
        }

        allReasons = await response.json();
        applyFilters();
    } catch (error) {
        console.log(error);
        tbody.innerHTML = `<tr class="forms-empty-row"><td colspan="3">Não foi possível carregar os motivos. Recarregue a página para tentar de novo.</td></tr>`;
    }
}

async function refreshReasons() {
    await populateReasonsTable();
}

// valida o nome nos dois formulários; devolve o nome limpo ou null se inválido
function getValidatedName(formData) {
    const name = String(formData.get("name") || "").trim();

    if (!name) {
        notyf.error("O campo nome não pode estar vazio");
        return null;
    }

    if (name.length > REASON_NAME_MAX_LENGTH) {
        notyf.error(`O nome do motivo deve ter no máximo ${REASON_NAME_MAX_LENGTH} caracteres`);
        return null;
    }

    return name;
}

// ---------- Modal de cadastro ----------
function openCreateModal() {
    setModalVisible("createReasonModalOverlay", true);
    document.getElementById("createReasonName").focus();
}

function closeCreateModal() {
    setModalVisible("createReasonModalOverlay", false);
}

// ---------- Modal de edição ----------
function openEditModal(reason) {
    document.getElementById("editReasonId").value = reason.id ?? "";
    document.getElementById("editReasonNameInput").value = reason.name ?? "";
    document.getElementById("editReasonStatus").value = reason.is_active ? "1" : "0";

    setModalVisible("editReasonModalOverlay", true);
}

function closeEditModal() {
    setModalVisible("editReasonModalOverlay", false);
}

// ---------- Modal de ativação / desativação ----------
function openToggleModal(reason, action) {
    const config = TOGGLE_ACTIONS[action];
    if (!config) return;

    reasonToToggle = { reason, action };

    const confirmButton = document.getElementById("toggleReasonConfirm");

    document.getElementById("toggleReasonTitle").textContent = config.title;
    document.getElementById("toggleReasonText").innerHTML = config.buildText(escapeHtml(reason.name));
    confirmButton.textContent = config.confirmLabel;
    confirmButton.classList.toggle("btn--danger", config.confirmClass === "btn--danger");
    confirmButton.classList.toggle("btn--primary", config.confirmClass === "btn--primary");

    setModalVisible("toggleReasonModalOverlay", true);
}

function closeToggleModal() {
    reasonToToggle = null;
    setModalVisible("toggleReasonModalOverlay", false);
}

// Inicializa a seção "Motivos de cancelamento" da página de Configurações. O markup da seção já
// está no DOM quando esta função roda, então não há nada a adiar.
export function initWithdrawalReasonsSection() {
    populateReasonsTable();

    // ---------- Filtros ----------
    const filterReasonName = document.getElementById("filterReasonName");
    const filterReasonStatus = document.getElementById("filterReasonStatus");
    const filterReasonClear = document.getElementById("filterReasonClear");

    filterReasonName.addEventListener("input", applyFilters);
    filterReasonStatus.addEventListener("change", applyFilters);
    filterReasonClear.addEventListener("click", () => {
        filterReasonName.value = "";
        filterReasonStatus.value = "";
        applyFilters();
    });

    // ---------- Ordenação (delegação no thead) ----------
    document.querySelector(".reasons-table thead").addEventListener("click", (event) => {
        const th = event.target.closest("th.is-sortable");
        if (!th) return;

        const key = th.dataset.sort;

        // clicar de novo na mesma coluna inverte; trocar de coluna recomeça em asc
        currentSort = key === currentSort.key
            ? { key, dir: currentSort.dir === "asc" ? "desc" : "asc" }
            : { key, dir: "asc" };

        applyFilters();
    });

    // ---------- Ações da tabela (delegação de evento) ----------
    const tbody = document.getElementById("tbodyReasons");
    tbody.addEventListener("click", (event) => {
        const editBtn = event.target.closest(".btn-edit-reason");
        if (editBtn) {
            const reason = allReasons.find(s => String(s.id) === editBtn.dataset.id);
            if (reason) openEditModal(reason);
            return;
        }

        const toggleBtn = event.target.closest(".btn-toggle-reason");
        if (toggleBtn) {
            const reason = allReasons.find(s => String(s.id) === toggleBtn.dataset.id);
            if (reason) openToggleModal(reason, toggleBtn.dataset.action);
            return;
        }
    });

    // ---------- Modal de cadastro ----------
    document.getElementById("btnOpenCreateReason").addEventListener("click", openCreateModal);
    document.getElementById("createReasonModalClose").addEventListener("click", closeCreateModal);

    const createForm = document.getElementById("createReasonForm");
    const createSubmitButton = getFormSubmitButton(createForm);
    createForm.addEventListener("submit", async (event) => {
        event.preventDefault();

        try {
            const name = getValidatedName(new FormData(createForm));
            if (!name) return;

            setSubmitLoading(createSubmitButton, true, "Cadastrando...");
            const response = await fetchWithAuth("/entrevista-adesao/withdrawal-reasons", {
                method: "POST",
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ name })
            });

            if (!response.ok) {
                throw new Error(await getErrorMessage(response, "Erro ao cadastrar o motivo"));
            }

            createForm.reset();
            closeCreateModal();
            notyf.success("Motivo cadastrado");
            await refreshReasons(); // o motivo novo já aparece na lista
        } catch (error) {
            notyf.error(error.message);
        } finally {
            setSubmitLoading(createSubmitButton, false);
        }
    });

    // ---------- Modal de edição ----------
    document.getElementById("editReasonModalClose").addEventListener("click", closeEditModal);
    document.getElementById("editReasonCancel").addEventListener("click", closeEditModal);

    const editForm = document.getElementById("editReasonForm");
    const editSubmitButton = getFormSubmitButton(editForm);
    editForm.addEventListener("submit", async (event) => {
        event.preventDefault();

        try {
            const formData = new FormData(editForm);
            const name = getValidatedName(formData);
            if (!name) return;

            const reasonId = formData.get("id");

            setSubmitLoading(editSubmitButton, true, "Salvando...");
            const response = await fetchWithAuth(`/entrevista-adesao/withdrawal-reasons/${reasonId}`, {
                method: "PUT",
                headers: {
                    'Content-Type': 'application/json'
                },
                // o select de status envia "1"/"0"; o backend espera um booleano
                body: JSON.stringify({ name, is_active: formData.get("is_active") === "1" })
            });

            if (!response.ok) {
                throw new Error(await getErrorMessage(response, "Erro ao salvar o motivo"));
            }

            closeEditModal();
            notyf.success("Motivo salvo");
            await refreshReasons();
        } catch (error) {
            notyf.error(error.message);
        } finally {
            setSubmitLoading(editSubmitButton, false);
        }
    });

    // ---------- Modal de ativação / desativação ----------
    document.getElementById("toggleReasonModalClose").addEventListener("click", closeToggleModal);
    document.getElementById("toggleReasonCancel").addEventListener("click", closeToggleModal);

    const toggleConfirmButton = document.getElementById("toggleReasonConfirm");
    toggleConfirmButton.addEventListener("click", async () => {
        if (!reasonToToggle) {
            notyf.error("Nenhum motivo foi selecionado");
            return;
        }

        const { reason, action } = reasonToToggle;
        const config = TOGGLE_ACTIONS[action];

        try {
            setSubmitLoading(toggleConfirmButton, true, config.loadingLabel);
            const response = await fetchWithAuth(config.path(reason.id), {
                method: config.method
            });

            if (!response.ok) {
                throw new Error(await getErrorMessage(response, config.errorMessage));
            }

            closeToggleModal();
            notyf.success(config.successMessage);
            await refreshReasons();
        } catch (error) {
            notyf.error(error.message);
        } finally {
            setSubmitLoading(toggleConfirmButton, false);
        }
    });

    // fecha os modais desta seção ao clicar fora do conteúdo ou pressionar Esc
    registerModalDismiss("createReasonModalOverlay", closeCreateModal);
    registerModalDismiss("editReasonModalOverlay", closeEditModal);
    registerModalDismiss("toggleReasonModalOverlay", closeToggleModal);
}
