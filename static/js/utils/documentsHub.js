import { fetchWithAuth } from "./apiHelper.js";
import { escapeHtml, formatBytes, formatValue } from "./detailsView.js";
import { bindOverlayDismiss } from "./modalOverlay.js";
import { setSubmitLoading } from "./submitLoading.js";
import {
    DOCUMENT_TYPES,
    MAX_UPLOAD_BYTES,
    getAcceptedReferenceMonths,
    getDocumentType,
    getFileExtension,
} from "./documentTypes.js";

// Aba Documentos dos modais de visualização (/fichas) e de análise da gerência (/aprovar-gerencia): a lista por
// tipo fica à esquerda e o painel à direita mostra o documento aberto ou a ação em andamento (adicionar, editar,
// substituir, excluir). O estilo fica em documents_hub.css.

const API = "/entrevista-adesao/application-form-documents";

// quem gerencia documentos: espelha o @role_required das rotas de alteração de /application-form-documents
const ROLES_MANAGE = ["administrator", "director", "sales_manager", "sales_employee"];

// quem abre os arquivos: espelha o @role_required de GET /application-form-documents/<id>/file
const ROLES_OPEN = ["administrator", "director", "sales_manager", "sales_employee", "backoffice_employee", "audit_employee", "pre_billing_employee"];

// 8/10/12. Negociação Encerrada: o backend recusa qualquer alteração
const LOCKED_STATUS_IDS = [8, 10, 12];

// quem não vê os anexos com dados de saúde, e quais são eles (o /details já vem sem esses tipos)
const ROLES_WITHOUT_HEALTH_DATA = ["finance_employee", "pre_billing_employee"];
const HEALTH_DATA_TYPES = ["entrevista_assinada", "laudo_medico"];

const DELETION_REASONS = ["Arquivo errado", "Duplicado", "Ilegível"];

// em uma coluna (mesmo limite de documents_hub.css) o painel fica abaixo da lista e é preciso rolar até ele
const SINGLE_COLUMN = window.matchMedia("(max-width: 960px)");

const LOADING_LABELS = { add: "Adicionando...", edit: "Salvando...", replace: "Substituindo...", delete: "Excluindo..." };

const icon = (paths, size = 16) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" aria-hidden="true">${paths}</svg>`;

const TRASH_PATH = `<path d="M2.5 4.5h11M6 4.5V3a.8.8 0 0 1 .8-.8h2.4A.8.8 0 0 1 10 3v1.5M4 4.5l.6 8.2a1 1 0 0 0 1 .9h4.8a1 1 0 0 0 1-.9l.6-8.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`;

const ICONS = {
    add: icon(`<path d="M8 3v10M3 8h10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>`, 14),
    download: icon(`<path d="M8 2v8m0 0L5 7m3 3l3-3M3 13h10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>`, 14),
    open: icon(`<path d="M9.5 2.5h4v4M13.5 2.5L8 8M6.5 3.5h-3a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`, 14),
    edit: icon(`<path d="M10.8 2.7a1.6 1.6 0 012.3 2.3L5.6 12.5l-3.1.8.8-3.1 7.5-7.5z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>`),
    replace: icon(`<path d="M3 5.5h9.5M10 3l2.5 2.5L10 8M13 10.5H3.5M6 8l-2.5 2.5L6 13" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`),
    trash: icon(TRASH_PATH),
    deleted: icon(TRASH_PATH, 14),
    restore: icon(`<path d="M3 7.5a5.2 5.2 0 1 1 1.4 4.2M3 3.8v3.7h3.7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>`, 14),
    back: icon(`<path d="M9.5 3.5L5 8l4.5 4.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`, 14),
    upload: icon(`<path d="M8 10.5V3m0 0L5 6m3-3l3 3M2.5 11v1.5a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1V11" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`, 20),
    page: icon(`<path d="M4 1.5h5L13 5.5V14a.5.5 0 0 1-.5.5h-9A.5.5 0 0 1 3 14V2a.5.5 0 0 1 .5-.5z" stroke="currentColor" stroke-linejoin="round"/><path d="M9 1.5V5.5h4M5.5 8.5h5M5.5 11h3.5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/>`, 36),
    lock: icon(`<rect x="3" y="7" width="10" height="7" rx="1.6" stroke="currentColor" stroke-width="1.4"/><path d="M5.5 7V5a2.5 2.5 0 015 0v2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>`),
};

const pluralize = (count, singular, plural) => `${count} ${count === 1 ? singular : plural}`;

// "enviado por Ana em 12/11/2026 10:20"; documentos antigos não têm o registro de quem enviou
function describeEvent(action, name, at) {
    return [action, name ? `por ${name}` : "", at ? `em ${formatValue(at, "datetime")}` : ""].filter(Boolean).join(" ");
}

// resposta com redirect é a tela de login: sem esta checagem, a sessão expirada passaria por sucesso
async function request(url, options, fallbackMessage) {
    const response = await fetchWithAuth(url, options);

    if (response.redirected) throw new Error("Sua sessão expirou. Entre novamente para continuar.");

    if (!response.ok) {
        const errorJSON = await response.json().catch(() => null);
        const error = new Error(errorJSON?.message || fallbackMessage);
        error.status = response.status;
        throw error;
    }

    return response;
}

const jsonOptions = (method, body) => ({
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
});

// - container: painel da aba, redesenhado a cada render
// - onChanged: recarrega o /details; outras abas do modal também mostram documentos
export function createDocumentsHub({ container, onChanged }) {
    let details = null;
    let permissions = { canManage: false, canOpen: false, isLocked: false, hidesHealthData: false };

    let deletedDocuments = [];
    let isShowingDeleted = false;

    // ação aberta no painel: null (documento aberto ou vazio), "add", "edit", "replace" ou "delete"
    let action = null;
    let selectedId = null;
    let stagedFiles = [];
    let isSubmitting = false;
    // o que fazer se o usuário confirmar o descarte dos arquivos escolhidos
    let pendingDiscard = null;

    // números de controle: uma resposta atrasada não aparece sobre outro documento ou outra ficha
    let previewRequestId = 0;
    let renderId = 0;
    let previewUrl = null;

    const find = selector => container.querySelector(selector);

    /* ============================================================
       Consultas ao estado
       ============================================================ */

    const getDocuments = () => details?.documents || [];
    const getSelected = () => [...getDocuments(), ...deletedDocuments].find(doc => doc.id === selectedId) || null;
    const canChange = () => permissions.canManage && !permissions.isLocked;
    const isInterviewReviewed = () => Boolean(details?.interview?.interview_reviewed_at);
    const getVisibleTypes = () => DOCUMENT_TYPES.filter(type => !(permissions.hidesHealthData && HEALTH_DATA_TYPES.includes(type.value)));

    // do mais recente para o mais antigo: num reenvio, o último é o que vale
    const getDocumentsOfType = type => getDocuments()
        .filter(doc => getDocumentType(doc.document_type).value === type.value)
        .sort((a, b) => b.id - a.id);

    // motivo pelo qual o tipo não pode ser usado agora, ou "" quando pode
    function getTypeBlockReason(type, extension = null) {
        if (type.value === "entrevista_assinada" && !isInterviewReviewed()) return "disponível após a análise da entrevista";
        if (extension && !type.extensions.includes(extension)) return "aceita só PDF";
        return "";
    }

    /* ============================================================
       Lista (esquerda)
       ============================================================ */

    function renderBadge(filename) {
        const extension = getFileExtension(filename).slice(1);
        const label = extension === "jpeg" ? "JPG" : extension.toUpperCase() || "ARQ";
        return `<span class="dh-badge${extension === "pdf" ? " dh-badge--pdf" : ""}" aria-hidden="true">${escapeHtml(label)}</span>`;
    }

    // sem permissão para abrir o arquivo, a linha é só informação
    function renderDocumentMain(doc, meta) {
        const info = `
            ${renderBadge(doc.original_filename)}
            <span class="dh-doc-text">
                <span class="dh-doc-name">${escapeHtml(doc.original_filename || "documento")}</span>
                <span class="dh-doc-meta">${escapeHtml(meta)}</span>
            </span>`;

        return permissions.canOpen
            ? `<button type="button" class="dh-doc-main" data-dh="select" data-id="${doc.id}">${info}</button>`
            : `<div class="dh-doc-main">${info}</div>`;
    }

    function renderIconAction(name, doc, label, iconHtml, extraClass = "") {
        return `<button type="button" class="icon-btn ${extraClass}" data-dh="${name}" data-id="${doc.id}" title="${label}" aria-label="${label} ${escapeHtml(doc.original_filename)}">${iconHtml}</button>`;
    }

    function renderDocumentRow(doc) {
        const meta = [formatBytes(doc.size_bytes), describeEvent("enviado", doc.uploaded_by_name, doc.uploaded_at)].filter(Boolean).join(", ");

        const actions = canChange()
            ? `<div class="dh-doc-actions">
                   ${renderIconAction("edit", doc, "Editar", ICONS.edit)}
                   ${renderIconAction("replace", doc, "Substituir", ICONS.replace)}
                   ${renderIconAction("delete", doc, "Excluir", ICONS.trash, "icon-btn--danger")}
               </div>`
            : "";

        return `<li class="dh-doc" data-doc-id="${doc.id}">${renderDocumentMain(doc, meta)}${actions}</li>`;
    }

    function renderGroup(type) {
        const documents = getDocumentsOfType(type);
        const blockReason = getTypeBlockReason(type);
        // numa negociação encerrada nada mais é esperado
        const isExpected = !permissions.isLocked && (type.required || (type.value === "entrevista_assinada" && isInterviewReviewed()));

        const addButton = canChange() && !blockReason
            ? `<button type="button" class="dh-group-add" data-dh="add" data-type="${type.value}" title="Adicionar" aria-label="Adicionar em ${escapeHtml(type.label)}">${ICONS.add}</button>`
            : "";

        const emptyText = blockReason ? `Nenhum arquivo, ${blockReason}.` : "Nenhum arquivo anexado.";

        return `
            <section class="dh-group" data-drop-type="${type.value}" aria-label="${escapeHtml(type.label)}">
                <header class="dh-group-head">
                    <h3 class="dh-group-title">${escapeHtml(type.label)}</h3>
                    ${documents.length === 0 && isExpected ? `<span class="pill pill--amber">Pendente</span>` : ""}
                    ${documents.length > 0 ? `<span class="dh-group-count">${documents.length}</span>` : ""}
                    ${addButton}
                </header>
                ${documents.length > 0
                    ? `<ul class="dh-docs">${documents.map(renderDocumentRow).join("")}</ul>`
                    : `<p class="dh-group-empty">${escapeHtml(emptyText)}</p>`}
            </section>`;
    }

    function renderDeletedRow(doc) {
        const restoreButton = canChange()
            ? `<div class="dh-doc-actions">
                   <button type="button" class="btn btn--outline btn--sm" data-dh="restore" data-id="${doc.id}" aria-label="Restaurar ${escapeHtml(doc.original_filename)}">${ICONS.restore} Restaurar</button>
               </div>`
            : "";

        return `
            <li class="dh-doc dh-doc--deleted" data-doc-id="${doc.id}">
                ${renderDocumentMain(doc, describeEvent("excluído", doc.deleted_by_name, doc.deleted_at))}
                ${restoreButton}
                <p class="dh-doc-reason">
                    <span>${escapeHtml(getDocumentType(doc.document_type).label)}</span>
                    <span>Motivo: ${escapeHtml(doc.deletion_reason || "não informado")}</span>
                </p>
            </li>`;
    }

    function renderDeletedList() {
        return `
            <section class="dh-group" aria-label="Documentos excluídos">
                <header class="dh-group-head">
                    <h3 class="dh-group-title">Documentos excluídos</h3>
                    <button type="button" class="btn btn--ghost btn--sm dh-group-back" data-dh="hide-deleted">${ICONS.back} Voltar</button>
                </header>
                ${deletedDocuments.length > 0
                    ? `<ul class="dh-docs">${deletedDocuments.map(renderDeletedRow).join("")}</ul>`
                    : `<p class="dh-group-empty">Nenhum documento excluído nesta ficha.</p>`}
            </section>`;
    }

    function renderHeader() {
        const documents = getDocuments();
        const totalBytes = documents.reduce((total, doc) => total + (Number(doc.size_bytes) || 0), 0);

        const summary = documents.length > 0
            ? `<strong>${pluralize(documents.length, "documento", "documentos")}</strong>, ${formatBytes(totalBytes)} no total`
            : "Nenhum documento nesta ficha";

        const deletedButton = permissions.canManage
            ? `<button type="button" class="btn btn--ghost btn--sm" data-dh="show-deleted" aria-pressed="${isShowingDeleted}">
                   ${ICONS.deleted} Excluídos${deletedDocuments.length > 0 ? ` (${deletedDocuments.length})` : ""}
               </button>`
            : "";

        // o clique deste botão é tratado pelo modal, junto com os outros downloads dele
        const downloadButton = documents.length > 0
            ? `<button type="button" class="btn btn--outline btn--sm" data-download="all-documents" data-form-id="${details.form.id}">${ICONS.download} Baixar todos (.zip)</button>`
            : "";

        const addButton = canChange()
            ? `<button type="button" class="btn btn--primary btn--sm" data-dh="add" data-type="adesao">${ICONS.add} Adicionar documentos</button>`
            : "";

        return `
            <div class="mgmt-toolbar">
                <span class="dh-summary">${summary}</span>
                <div class="mgmt-toolbar-actions">${deletedButton}${downloadButton}${addButton}</div>
            </div>`;
    }

    // marca a linha do documento aberto no painel sem redesenhar a lista
    function syncSelectedRow() {
        container.querySelectorAll("[data-doc-id]").forEach(row => {
            const isSelected = action !== "add" && Number(row.dataset.docId) === selectedId;
            row.classList.toggle("is-selected", isSelected);
            row.querySelector("button.dh-doc-main")?.setAttribute("aria-pressed", String(isSelected));
        });
    }

    function drawList() {
        find("[data-dh-header]").innerHTML = renderHeader();
        find("[data-dh-list]").innerHTML = isShowingDeleted ? renderDeletedList() : getVisibleTypes().map(renderGroup).join("");
        syncSelectedRow();
    }

    /* ============================================================
       Painel (direita): documento aberto
       ============================================================ */

    function releasePreview() {
        previewRequestId += 1;
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        previewUrl = null;
    }

    function renderEmptyPanel() {
        const hint = canChange()
            ? "Para anexar, arraste arquivos até uma das categorias ou use Adicionar documentos."
            : "O arquivo aparece aqui, sem sair da ficha.";

        return `
            <div class="dh-empty">
                ${ICONS.page}
                <p class="dh-empty-title">Selecione um documento para conferir</p>
                <p class="dh-empty-text">${hint}</p>
            </div>`;
    }

    function renderPreviewPanel(doc) {
        const history = [
            describeEvent("Enviado", doc.uploaded_by_name, doc.uploaded_at),
            doc.updated_at ? describeEvent("Última alteração", doc.updated_by_name, doc.updated_at) : "",
        ].filter(Boolean);

        return `
            <header class="dh-panel-head">
                <div class="dh-panel-heading">
                    <h3 class="dh-panel-title" tabindex="-1">${escapeHtml(doc.original_filename || "documento")}</h3>
                    <p class="dh-panel-subtitle">${escapeHtml(getDocumentType(doc.document_type).label)}${doc.deleted_at ? " (excluído)" : ""}</p>
                </div>
                <div class="dh-panel-actions">
                    <a class="btn btn--ghost btn--sm" href="${API}/${doc.id}/file" target="_blank" rel="noopener">${ICONS.open} Abrir</a>
                    <a class="btn btn--ghost btn--sm" href="${API}/${doc.id}/file?download=true">${ICONS.download} Baixar</a>
                </div>
            </header>
            <div class="dh-preview" data-dh-preview aria-busy="true"><p class="dh-preview-message">Abrindo documento...</p></div>
            <footer class="dh-panel-foot">${history.map(text => `<span>${escapeHtml(text)}</span>`).join("")}</footer>`;
    }

    function showPreviewMessage(preview, message) {
        preview.innerHTML = `<p class="dh-preview-message">${escapeHtml(message)}</p>`;
    }

    // o arquivo é buscado antes de ir para a tela: assim um arquivo perdido no servidor vira uma
    // mensagem, e não o JSON de erro dentro do quadro
    async function loadPreview(doc) {
        const requestId = previewRequestId;
        const preview = find("[data-dh-preview]");

        try {
            const response = await request(`${API}/${doc.id}/file`, {}, "Não foi possível abrir o documento.");
            const blob = await response.blob();
            if (requestId !== previewRequestId) return;

            previewUrl = URL.createObjectURL(blob);
            const name = escapeHtml(doc.original_filename || "documento");

            // navpanes/view: abre o leitor de PDF sem a barra de miniaturas e com a página na largura do painel
            preview.innerHTML = blob.type === "application/pdf"
                ? `<iframe class="dh-preview-frame" src="${previewUrl}#navpanes=0&view=FitH" title="${name}"></iframe>`
                : `<img class="dh-preview-image" src="${previewUrl}" alt="${name}">`;

            preview.querySelector("img")?.addEventListener("error", () => {
                showPreviewMessage(preview, "Não foi possível exibir esta imagem. Use Baixar para conferir o arquivo.");
            });
        } catch (error) {
            if (requestId !== previewRequestId) return;
            showPreviewMessage(preview, error.message);
        }

        preview.setAttribute("aria-busy", "false");
    }

    /* ============================================================
       Painel (direita): formulários
       ============================================================ */

    function renderTypeOptions(selectedType, extension) {
        return getVisibleTypes().map(type => {
            const blockReason = type.value === selectedType ? "" : getTypeBlockReason(type, extension);
            const attributes = `${type.value === selectedType ? " selected" : ""}${blockReason ? " disabled" : ""}`;

            return `<option value="${type.value}"${attributes}>${escapeHtml(type.label)}${blockReason ? ` (${blockReason})` : ""}</option>`;
        }).join("");
    }

    function renderReferenceMonthField(doc) {
        // ao reclassificar, a janela conta a partir do envio do arquivo, como no backend
        const isEditing = action === "edit";
        const months = getAcceptedReferenceMonths(isEditing ? new Date(doc.uploaded_at) : new Date());

        return `
            <div class="form-group">
                <label class="form-label required" for="dhReferenceMonth">Mês de referência do comprovante</label>
                <select class="select" id="dhReferenceMonth" name="proof_of_residence_validity" required>
                    <option value="">Selecione o mês</option>
                    ${months.map(month => `<option value="${month.value}">${escapeHtml(month.label)}</option>`).join("")}
                </select>
                <span class="form-hint">${isEditing ? "São aceitos o mês do envio e os 2 anteriores." : "Comprovantes mais antigos não são aceitos."}</span>
            </div>`;
    }

    function renderReanalysisField(doc) {
        const requests = (details.reanalysis_requests || []).filter(item => item.stage === "management");
        if (requests.length === 0) return "";

        // a lista vem da mais recente para a mais antiga, então a numeração é invertida (como na aba da gerência)
        const options = requests.map((item, index) => `
            <option value="${item.id}"${doc?.reanalysis_request_id === item.id ? " selected" : ""}>Reanálise ${requests.length - index}, de ${escapeHtml(formatValue(item.requested_at, "datetime"))}</option>`);

        return `
            <div class="form-group">
                <label class="form-label" for="dhReanalysis">Reanálise da gerência</label>
                <select class="select" id="dhReanalysis" name="reanalysis_request_id">
                    <option value="">Sem vínculo com reanálise</option>
                    ${options.join("")}
                </select>
                <span class="form-hint">O laudo vinculado aparece também junto da reanálise, no histórico da gerência.</span>
            </div>`;
    }

    // campos que só existem em alguns tipos
    function renderExtraFields(typeValue) {
        const doc = action === "add" ? null : getSelected();

        // ao editar, o mês só é pedido quando o documento passa a ser comprovante
        if (typeValue === "comprovante_residencia" && !(action === "edit" && doc.document_type === typeValue)) {
            return renderReferenceMonthField(doc);
        }

        // na substituição, o vínculo é herdado do documento atual
        if (typeValue === "laudo_medico" && action !== "replace") return renderReanalysisField(doc);

        return "";
    }

    function renderDropzone(type, isMultiple) {
        const formats = type.extensions.length === 1 ? "PDF" : "PDF, JPG ou PNG";

        return `
            <label class="signed-upload-dropzone" data-dh-dropzone>
                <input class="sr-only" type="file" data-dh-input accept="${type.extensions.join(",")}"${isMultiple ? " multiple" : ""}>
                <span class="signed-upload-dropzone-icon">${ICONS.upload}</span>
                <span class="signed-upload-dropzone-title">
                    Arraste ${isMultiple ? "os arquivos" : "o arquivo"} aqui ou <span class="signed-upload-dropzone-link">clique para selecionar</span>
                </span>
                <span class="signed-upload-dropzone-hint">${formats}, ${isMultiple ? "até 20 MB no total" : "1 arquivo de até 20 MB"}</span>
            </label>
            <ul class="dh-staged" data-dh-staged></ul>`;
    }

    function renderFormPanel({ title, subtitle = "", body, submitLabel, submitClass = "btn--primary" }) {
        return `
            <form class="dh-form" data-dh-form novalidate>
                <header class="dh-panel-head">
                    <div class="dh-panel-heading">
                        <h3 class="dh-panel-title" tabindex="-1">${title}</h3>
                        ${subtitle ? `<p class="dh-panel-subtitle">${escapeHtml(subtitle)}</p>` : ""}
                    </div>
                </header>
                <div class="dh-form-body">${body}</div>
                <footer class="dh-form-foot">
                    <p class="dh-form-error" data-dh-error role="alert" hidden></p>
                    <button type="button" class="btn btn--ghost" data-dh="cancel">Cancelar</button>
                    <button type="submit" class="btn ${submitClass}" data-dh-submit>${submitLabel}</button>
                </footer>
            </form>`;
    }

    function renderAddPanel(typeValue) {
        const type = getDocumentType(typeValue);

        return renderFormPanel({
            title: "Adicionar documentos",
            body: `
                <div class="form-group">
                    <label class="form-label required" for="dhType">Tipo de documento</label>
                    <select class="select" id="dhType" name="document_type">${renderTypeOptions(type.value)}</select>
                    <span class="form-hint" data-dh-type-hint>${escapeHtml(type.hint)}</span>
                </div>
                <div data-dh-extra>${renderExtraFields(type.value)}</div>
                <div data-dh-upload>${renderDropzone(type, type.multiple)}</div>`,
            submitLabel: "Adicionar",
        });
    }

    function renderEditPanel(doc) {
        const extension = getFileExtension(doc.original_filename);
        const baseName = extension ? doc.original_filename.slice(0, -extension.length) : doc.original_filename;
        const typeValue = getDocumentType(doc.document_type).value;

        return renderFormPanel({
            title: "Editar documento",
            subtitle: doc.original_filename,
            body: `
                <div class="form-group">
                    <label class="form-label required" for="dhName">Nome do documento</label>
                    <div class="dh-name-field">
                        <input class="input" id="dhName" name="original_filename" type="text" maxlength="150" value="${escapeHtml(baseName)}" autocomplete="off" required>
                        ${extension ? `<span class="dh-name-extension">${escapeHtml(extension)}</span>` : ""}
                    </div>
                </div>
                <div class="form-group">
                    <label class="form-label required" for="dhType">Tipo de documento</label>
                    <select class="select" id="dhType" name="document_type">${renderTypeOptions(typeValue, extension)}</select>
                </div>
                <div data-dh-extra>${renderExtraFields(typeValue)}</div>`,
            submitLabel: "Salvar alterações",
        });
    }

    function renderReplacePanel(doc) {
        const type = getDocumentType(doc.document_type);

        return renderFormPanel({
            title: "Substituir arquivo",
            subtitle: doc.original_filename,
            body: `
                <p class="dh-note">O novo arquivo entra em ${escapeHtml(type.label)}. O atual vai para Excluídos e pode ser restaurado.</p>
                <div data-dh-extra>${renderExtraFields(type.value)}</div>
                <div data-dh-upload>${renderDropzone(type, false)}</div>`,
            submitLabel: "Substituir arquivo",
        });
    }

    function renderDeletePanel(doc) {
        const type = getDocumentType(doc.document_type);
        const isLastRequired = type.required && getDocumentsOfType(type).length === 1;

        return renderFormPanel({
            title: "Excluir documento",
            subtitle: doc.original_filename,
            body: `
                <p class="dh-note">O documento sai da ficha e do .zip, mas fica guardado em Excluídos e pode ser restaurado.</p>
                ${isLastRequired ? `<p class="dh-note dh-note--warning">Este é o único arquivo em ${escapeHtml(type.label)}. A categoria ficará pendente.</p>` : ""}
                <div class="form-group">
                    <label class="form-label required" for="dhReason">Motivo da exclusão</label>
                    <div class="dh-reasons">
                        ${DELETION_REASONS.map(reason => `<button type="button" class="dh-reason" data-dh="reason">${reason}</button>`).join("")}
                    </div>
                    <textarea class="textarea" id="dhReason" name="deletion_reason" maxlength="300" placeholder="Escolha acima ou descreva o motivo" required></textarea>
                </div>`,
            submitLabel: "Excluir documento",
            submitClass: "btn--danger",
        });
    }

    /* ============================================================
       Painel: troca de conteúdo
       ============================================================ */

    function setPanel(nextAction, { id = selectedId, typeValue = "adesao", focus = true } = {}) {
        releasePreview();
        action = nextAction;
        selectedId = id;
        stagedFiles = [];
        hideDiscard();

        const doc = getSelected();
        const panel = find("[data-dh-panel]");

        if (action === "add") panel.innerHTML = renderAddPanel(typeValue);
        else if (!doc) panel.innerHTML = renderEmptyPanel();
        else if (action === "edit") panel.innerHTML = renderEditPanel(doc);
        else if (action === "replace") panel.innerHTML = renderReplacePanel(doc);
        else if (action === "delete") panel.innerHTML = renderDeletePanel(doc);
        else panel.innerHTML = renderPreviewPanel(doc);

        syncSelectedRow();
        drawStagedFiles();

        if (!action && doc) loadPreview(doc);

        if (!focus) return;

        (find("#dhName") || panel.querySelector(".dh-panel-title"))?.focus({ preventScroll: true });
        if (SINGLE_COLUMN.matches) panel.scrollIntoView({ block: "start" });
    }

    // volta da ação para o documento que estava aberto, devolvendo o foco para a linha dele
    function cancelAction() {
        setPanel(null, { focus: false });
        (find(`[data-doc-id="${selectedId}"] button.dh-doc-main`) || find("[data-dh='add']"))?.focus();
    }

    /* ---------- Descarte dos arquivos escolhidos e ainda não enviados ---------- */

    function hideDiscard() {
        pendingDiscard = null;
        find("[data-dh-discard]").hidden = true;
    }

    // executa na hora quando não há nada a perder; senão pergunta antes
    function guardDiscard(next) {
        if (isSubmitting) return;

        if (stagedFiles.length === 0) {
            next();
            return;
        }

        pendingDiscard = next;
        find("[data-dh-discard]").hidden = false;
        find("[data-dh='discard-keep']").focus();
    }

    function keepStagedFiles() {
        hideDiscard();
        find("[data-dh-submit]")?.focus();
    }

    /* ---------- Arquivos escolhidos ---------- */

    function showError(message) {
        const label = find("[data-dh-error]");
        label.textContent = message;
        label.hidden = !message;
    }

    function drawStagedFiles() {
        const list = find("[data-dh-staged]");
        if (!list) return;

        list.innerHTML = stagedFiles.map((file, index) => `
            <li class="dh-staged-file">
                ${renderBadge(file.name)}
                <span class="dh-doc-text">
                    <span class="dh-doc-name">${escapeHtml(file.name)}</span>
                    <span class="dh-doc-meta">${formatBytes(file.size)}</span>
                </span>
                <button type="button" class="btn btn--ghost btn--sm" data-dh="unstage" data-index="${index}" aria-label="Remover ${escapeHtml(file.name)}">Remover</button>
            </li>`).join("");

        const submitButton = find("[data-dh-submit]");
        submitButton.disabled = stagedFiles.length === 0;

        if (action === "add") {
            submitButton.textContent = stagedFiles.length > 0
                ? `Adicionar ${pluralize(stagedFiles.length, "documento", "documentos")}`
                : "Adicionar";
        }
    }

    // valida antes de aceitar, para não subir à toa um arquivo que o servidor recusaria
    function stageFiles(incoming) {
        if (incoming.length === 0) return;

        const type = getDocumentType(action === "add" ? find("#dhType").value : getSelected().document_type);
        const isMultiple = action === "add" && type.multiple;

        const invalid = incoming.find(file => !type.extensions.includes(getFileExtension(file.name)));
        if (invalid) {
            showError(`"${invalid.name}" não é aceito aqui. Envie ${type.extensions.length === 1 ? "um PDF" : "PDF, JPG ou PNG"}.`);
            return;
        }

        const empty = incoming.find(file => file.size === 0);
        if (empty) {
            showError(`"${empty.name}" está vazio. Escolha outro arquivo.`);
            return;
        }

        if (!isMultiple && incoming.length > 1) {
            showError("Envie um arquivo por vez.");
            return;
        }

        // o mesmo arquivo escolhido de novo não entra duas vezes
        const isStaged = file => stagedFiles.some(staged =>
            staged.name === file.name && staged.size === file.size && staged.lastModified === file.lastModified);
        const nextFiles = isMultiple ? [...stagedFiles, ...incoming.filter(file => !isStaged(file))] : incoming;

        const totalBytes = nextFiles.reduce((total, file) => total + file.size, 0);
        if (totalBytes > MAX_UPLOAD_BYTES) {
            showError(`Os arquivos somam ${formatBytes(totalBytes)} e passam do limite de 20 MB por envio.`);
            return;
        }

        stagedFiles = nextFiles;
        showError("");
        drawStagedFiles();
    }

    // ao trocar o tipo no envio, mantém os arquivos que o novo tipo aceita
    function handleTypeChange(typeValue) {
        find("[data-dh-extra]").innerHTML = renderExtraFields(typeValue);
        showError("");

        if (action !== "add") return;

        const type = getDocumentType(typeValue);
        find("[data-dh-type-hint]").textContent = type.hint;
        find("[data-dh-upload]").innerHTML = renderDropzone(type, type.multiple);

        const accepted = stagedFiles.filter(file => type.extensions.includes(getFileExtension(file.name)));
        const kept = type.multiple ? accepted : accepted.slice(0, 1);

        if (kept.length < stagedFiles.length) {
            showError(`${type.label} aceita ${type.multiple ? "outros formatos" : "um arquivo por envio"}${type.extensions.length === 1 ? ", em PDF" : ""}. Os demais foram retirados.`);
        }

        stagedFiles = kept;
        drawStagedFiles();
    }

    /* ============================================================
       Envio das ações
       ============================================================ */

    // cada ação devolve a mensagem de sucesso e o documento que deve ficar aberto depois
    const SUBMIT_ACTIONS = {
        async add(form) {
            const body = new FormData(form);
            body.append("application_form_id", details.form.id);
            stagedFiles.forEach(file => body.append("anexed_docs", file));

            const response = await request(API, { method: "POST", body }, "Não foi possível adicionar os documentos.");
            const created = await response.json();

            return {
                message: created.length === 1 ? "Documento adicionado" : `${created.length} documentos adicionados`,
                openId: created[0].id,
            };
        },

        async edit(form) {
            const body = Object.fromEntries(new FormData(form).entries());
            await request(`${API}/${selectedId}`, jsonOptions("PUT", body), "Não foi possível salvar as alterações.");

            return { message: "Alterações salvas", openId: selectedId };
        },

        async replace(form) {
            const body = new FormData(form);
            body.append("document", stagedFiles[0]);

            const response = await request(`${API}/${selectedId}/replace`, { method: "POST", body }, "Não foi possível substituir o arquivo.");
            const created = await response.json();

            return { message: "Arquivo substituído", openId: created.id };
        },

        async delete(form) {
            const body = Object.fromEntries(new FormData(form).entries());
            await request(`${API}/${selectedId}`, jsonOptions("DELETE", body), "Não foi possível excluir o documento.");

            return { message: "Documento excluído. Para desfazer, abra Excluídos", openId: null };
        },
    };

    function validateForm(form) {
        form.querySelectorAll(".error").forEach(field => field.classList.remove("error"));

        const missing = [...form.querySelectorAll("[required]")].find(field => !field.value.trim());
        if (!missing) return true;

        missing.classList.add("error");
        missing.focus();
        showError(`Preencha o campo "${form.querySelector(`label[for="${missing.id}"]`).textContent.trim()}".`);
        return false;
    }

    async function handleSubmit(form) {
        if (isSubmitting || !validateForm(form)) return;
        if (["add", "replace"].includes(action) && stagedFiles.length === 0) return;

        const submitButton = find("[data-dh-submit]");
        const submittedAction = action;

        // os dados do formulário são lidos antes do primeiro await, então travar a tela não os altera
        isSubmitting = true;
        showError("");
        container.classList.add("is-submitting");
        setSubmitLoading(submitButton, true, LOADING_LABELS[submittedAction]);

        try {
            const { message, openId } = await SUBMIT_ACTIONS[submittedAction](form);

            notyf.success(message);
            selectedId = openId;
        } catch (error) {
            // 404/409: o documento ou a ficha mudou depois que a tela foi carregada, então recarrega.
            // Ao adicionar, a tela fica como está para os arquivos escolhidos não se perderem
            const isOutdated = [404, 409].includes(error.status) && submittedAction !== "add";

            if (!isOutdated) {
                setSubmitLoading(submitButton, false);
                showError(error.message);
                return;
            }

            notyf.error(error.message);
        } finally {
            isSubmitting = false;
            container.classList.remove("is-submitting");
        }

        stagedFiles = [];
        await onChanged();
    }

    async function handleRestore(button) {
        const documentId = Number(button.dataset.id);

        isSubmitting = true;
        setSubmitLoading(button, true, "Restaurando...");

        try {
            await request(`${API}/${documentId}/restore`, { method: "POST" }, "Não foi possível restaurar o documento.");

            notyf.success("Documento restaurado");
            isShowingDeleted = false;
            selectedId = documentId;
        } catch (error) {
            notyf.error(error.message);

            // só recarrega quando o documento mudou depois que a lista foi aberta
            if (![404, 409].includes(error.status)) {
                setSubmitLoading(button, false);
                return;
            }
        } finally {
            isSubmitting = false;
        }

        await onChanged();
    }

    /* ============================================================
       Eventos (delegados: o conteúdo é redesenhado, o container permanece)
       ============================================================ */

    function toggleDeleted(show) {
        isShowingDeleted = show;
        selectedId = null;
        drawList();
        setPanel(null, { focus: false });
        find(show ? "[data-dh='hide-deleted']" : "[data-dh='show-deleted']").focus();
    }

    function openAddPanel(typeValue) {
        if (isShowingDeleted) {
            isShowingDeleted = false;
            drawList();
        }
        setPanel("add", { typeValue });
    }

    const CLICK_ACTIONS = {
        select: button => guardDiscard(() => setPanel(null, { id: Number(button.dataset.id) })),
        add: button => guardDiscard(() => openAddPanel(button.dataset.type)),
        edit: button => guardDiscard(() => setPanel("edit", { id: Number(button.dataset.id) })),
        replace: button => guardDiscard(() => setPanel("replace", { id: Number(button.dataset.id) })),
        delete: button => guardDiscard(() => setPanel("delete", { id: Number(button.dataset.id) })),
        restore: handleRestore,
        cancel: () => guardDiscard(cancelAction),
        "show-deleted": () => guardDiscard(() => toggleDeleted(!isShowingDeleted)),
        "hide-deleted": () => guardDiscard(() => toggleDeleted(false)),
        "discard-keep": keepStagedFiles,
        "discard-confirm": () => {
            const next = pendingDiscard;
            stagedFiles = [];
            drawStagedFiles();
            hideDiscard();
            next();
        },
        unstage: button => {
            stagedFiles.splice(Number(button.dataset.index), 1);
            showError("");
            drawStagedFiles();
            find("[data-dh-input]").focus();
        },
        reason: button => {
            const field = find("#dhReason");
            field.value = button.textContent;
            field.classList.remove("error");
            showError("");
            field.focus();
        },
    };

    container.addEventListener("click", event => {
        const button = event.target.closest("[data-dh]");
        if (button && !isSubmitting) CLICK_ACTIONS[button.dataset.dh](button);
    });

    container.addEventListener("change", event => {
        if (event.target.matches("[data-dh-input]")) {
            stageFiles([...event.target.files]);
            // limpa para que escolher o mesmo arquivo de novo volte a disparar o change
            event.target.value = "";
        } else if (event.target.id === "dhType") {
            handleTypeChange(event.target.value);
        }
    });

    // o aviso de campo obrigatório some assim que o usuário corrige o campo
    container.addEventListener("input", event => {
        if (!event.target.classList.contains("error")) return;
        event.target.classList.remove("error");
        showError("");
    });

    container.addEventListener("submit", event => {
        event.preventDefault();
        handleSubmit(event.target);
    });

    /* ---------- Arrastar e soltar ---------- */

    const hasFiles = event => [...(event.dataTransfer?.types || [])].includes("Files");

    // a área de envio vale para a ação aberta; um grupo da lista abre o envio com o tipo dele
    const getDropTarget = event => (canChange() && !isSubmitting
        ? event.target.closest("[data-dh-dropzone], [data-drop-type]")
        : null);

    function clearDropHighlight() {
        container.querySelectorAll(".is-dragover").forEach(element => element.classList.remove("is-dragover"));
    }

    container.addEventListener("dragover", event => {
        if (!hasFiles(event)) return;

        const target = getDropTarget(event);
        event.preventDefault();
        event.dataTransfer.dropEffect = target ? "copy" : "none";

        if (target?.classList.contains("is-dragover")) return;
        clearDropHighlight();
        target?.classList.add("is-dragover");
    });

    container.addEventListener("dragleave", event => {
        if (!container.contains(event.relatedTarget)) clearDropHighlight();
    });

    container.addEventListener("drop", event => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        clearDropHighlight();

        const target = getDropTarget(event);
        if (!target) return;

        // a lista do evento é esvaziada depois dele; a cópia sobrevive à pergunta de descarte
        const files = [...event.dataTransfer.files];

        if (target.matches("[data-dh-dropzone]")) {
            stageFiles(files);
            return;
        }

        const type = getDocumentType(target.dataset.dropType);
        const blockReason = getTypeBlockReason(type);
        if (blockReason) {
            notyf.error(`${type.label}: ${blockReason}.`);
            return;
        }

        guardDiscard(() => {
            openAddPanel(type.value);
            stageFiles(files);
        });
    });

    /* ============================================================
       Interface usada pelos modais
       ============================================================ */

    async function loadDeleted() {
        const currentRenderId = renderId;

        try {
            const response = await request(`${API}/${details.form.id}/deleted`, {}, "Não foi possível carregar os documentos excluídos.");
            const documents = await response.json();
            if (currentRenderId !== renderId) return;

            deletedDocuments = documents;
            drawList();
        } catch (error) {
            // a lista principal continua utilizável sem os excluídos
            console.error(error);
        }
    }

    // chamada ao abrir a ficha e depois de cada alteração; o documento aberto continua selecionado
    function render(nextDetails, user) {
        const role = user?.role_name;

        renderId += 1;
        details = nextDetails;
        permissions = {
            canManage: ROLES_MANAGE.includes(role),
            canOpen: ROLES_OPEN.includes(role),
            isLocked: LOCKED_STATUS_IDS.includes(details.form.form_status_id),
            hidesHealthData: ROLES_WITHOUT_HEALTH_DATA.includes(role),
        };

        const lockedNotice = permissions.canManage && permissions.isLocked
            ? `<p class="dh-locked">${ICONS.lock} A negociação desta ficha foi encerrada. Os documentos podem ser consultados, mas não alterados.</p>`
            : "";

        container.innerHTML = `
            <div class="dh">
                <div data-dh-header></div>
                ${lockedNotice}
                <div class="dh-discard" data-dh-discard role="alert" hidden>
                    <span>Há arquivos escolhidos que ainda não foram enviados. Descartar?</span>
                    <div class="dh-discard-actions">
                        <button type="button" class="btn btn--outline btn--sm" data-dh="discard-keep">Continuar o envio</button>
                        <button type="button" class="btn btn--danger btn--sm" data-dh="discard-confirm">Descartar arquivos</button>
                    </div>
                </div>
                <div class="dh-layout${permissions.canOpen ? "" : " dh-layout--list-only"}">
                    <div class="dh-list" data-dh-list></div>
                    ${permissions.canOpen ? `<div class="dh-panel" data-dh-panel></div>` : ""}
                </div>
            </div>`;

        drawList();
        if (permissions.canOpen) setPanel(null, { focus: false });
        if (permissions.canManage) loadDeleted();
    }

    // zera tudo ao abrir outra ficha ou fechar o modal
    function reset() {
        releasePreview();
        renderId += 1;
        details = null;
        deletedDocuments = [];
        isShowingDeleted = false;
        action = null;
        selectedId = null;
        stagedFiles = [];
        pendingDiscard = null;
        container.innerHTML = "";
    }

    // false quando fechar o modal perderia algo: envio em andamento ou arquivos escolhidos e não enviados
    const canClose = () => !isSubmitting && stagedFiles.length === 0;

    // Esc desfaz um passo por vez dentro da aba; devolve false quando não há nada aberto para desfazer
    function handleEscape() {
        if (isSubmitting) return true;

        if (pendingDiscard) {
            keepStagedFiles();
            return true;
        }

        if (!action) return false;

        guardDiscard(cancelAction);
        return true;
    }

    return { render, reset, canClose, askDiscard: guardDiscard, handleEscape };
}

// Liga ao hub tudo que fecha o modal (botões, clique no fundo e Esc), para que arquivos escolhidos e ainda não
// enviados não se percam sem aviso. Espera que a aba do hub seja a data-tab="documents".
// - tabs: controle de abas do modal (utils/modalTabs.js)
// Devolve leaveHub(next), para outras saídas do modal: executa next na hora ou só depois do descarte confirmado
export function bindDocumentsHubModal({ hub, overlay, tabs, closeButtons, closeModal }) {
    function leaveHub(next) {
        if (hub.canClose()) {
            next();
            return;
        }

        tabs.setActiveTab("documents");
        hub.askDiscard(next);
    }

    const requestClose = () => leaveHub(closeModal);

    closeButtons.forEach(button => button.addEventListener("click", requestClose));
    bindOverlayDismiss(overlay, requestClose);

    document.addEventListener("keydown", event => {
        if (event.key !== "Escape" || overlay.hidden) return;

        // na aba Documentos, o Esc primeiro desfaz a ação aberta e só depois fecha o modal
        if (tabs.getActiveTab() === "documents" && hub.handleEscape()) return;

        requestClose();
    });

    // soltar um arquivo fora das áreas de envio abriria o arquivo no navegador e tiraria o usuário da tela
    ["dragover", "drop"].forEach(eventName => overlay.addEventListener(eventName, event => event.preventDefault()));

    return { leaveHub };
}
