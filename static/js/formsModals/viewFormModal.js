import { fetchWithAuth, getLoggedUser } from "../utils/apiHelper.js";
import {
    escapeHtml,
    formatValue,
    formatBytes,
    formatAge,
    renderSection,
    renderDecisionPill,
    renderEmptySection,
    renderCommercialTags,
} from "../utils/detailsView.js";
import { syncBodyScrollLock } from "../utils/modalControl.js";
import { createModalTabs } from "../utils/modalTabs.js";
import { getStatusPillClass } from "../utils/statusPill.js";
import { getDeclaredConditions } from "../utils/qualifyInterview.js";
import { renderQualifyInterviewBody, renderInterviewObservations } from "../utils/qualifyInterviewView.js";
import { getDocumentType } from "../utils/documentTypes.js";
import { bindDocumentsHubModal, createDocumentsHub } from "../utils/documentsHub.js";
import {
    textOrDash,
    renderRows,
    renderCard,
    renderNote,
    renderCardEmpty,
    renderDetailHero,
    renderHeroIcon,
    renderResponsibles,
    renderResponsiblesCount,
    renderBeneficiaryTab,
    renderPlanTab,
} from "../utils/formCardsView.js";
import { canWithdraw, getStage, renderStageTrail, formatTimeAgo, WITHDRAWABLE_STATUS_IDS, WITHDRAWN_STATUS_ID } from "../utils/formStages.js";
import { openWithdrawModal, openResumeModal } from "../withdrawalModals/withdrawalModals.js";
import {
    AUDIT_STATUS_ID, RETURNED_STATUS_ID, canReturn, canResubmit, getOpenReturn, ordinal,
    renderReturnedMeta, renderResponsibleRoles, renderReturnItems, renderReturnHistory,
} from "../utils/auditReturns.js";
import { openReturnModal, openResubmitModal, ICON_RETURN, ICON_RESUBMIT } from "../auditReturnModals/auditReturnModals.js";

const overlay = document.getElementById("viewFormModalOverlay");
const idLabel = document.getElementById("viewFormModalId");
const subtitleLabel = document.getElementById("viewFormModalSubtitle");
const finalizedByLabel = document.getElementById("viewFormModalFinalizedBy");
const modalBody = document.getElementById("viewFormModalBody");
const tabList = document.getElementById("viewFormTabs");
const closeButton = document.getElementById("viewFormModalClose");
const cancelButton = document.getElementById("viewFormModalCancel");
const footerActions = document.getElementById("viewFormModalActions");

// um container por aba; todas são preenchidas de uma vez quando o /details chega
const panels = {
    summary: document.getElementById("viewFormSummaryContent"),
    beneficiary: document.getElementById("viewFormBeneficiaryContent"),
    plan: document.getElementById("viewFormPlanContent"),
    financial: document.getElementById("viewFormFinancialContent"),
    interview: document.getElementById("viewFormInterviewContent"),
    management: document.getElementById("viewFormManagementContent"),
    audit: document.getElementById("viewFormAuditContent"),
    history: document.getElementById("viewFormHistoryContent"),
    documents: document.getElementById("viewFormDocumentsContent"),
};

const tabs = createModalTabs(tabList, modalBody);
const { setActiveTab, setTabCount } = tabs;

// a aba Documentos é a única que altera a ficha; as demais são só leitura
const documentsHub = createDocumentsHub({ container: panels.documents, onChanged: reloadDetails });

// cada abertura do modal ganha um número; a resposta do /details só é aplicada se ainda for da
// abertura atual, senão uma ficha lenta aberta antes sobrescreveria a que está na tela
let openRequestId = 0;
let currentApplicationFormId = null;
// a ficha como chegou no último /details e quem abriu o modal, avisado quando a ficha muda por aqui
// (cancelamento/retomada), para a lista por trás refletir o novo status
let currentDetails = null;
let onChangedCallback = null;

// abrir um anexo e gerar o PDF da entrevista espelham o @role_required de
// GET /application-form-documents/<id>/file e GET /application-form-interviews/<id>/document.
// O financeiro também acessa /fichas, mas só baixa o .zip (download liberado para ele)
const userPromise = getLoggedUser();

// o financeiro não vê entrevista, gerência nem a linha do tempo (o /details já vem sem esses dados);
// o faturamento pré só não vê a entrevista e a gerência, que têm dados de saúde (também não vêm no /details).
// As abas somem assim que o usuário logado é conhecido, antes de qualquer abertura do modal
const RESTRICTED_TABS = {
    finance_employee: ["interview", "management", "audit", "history"],
    pre_billing_employee: ["interview", "management"],
};

function hideRestrictedTabs(user) {
    (RESTRICTED_TABS[user?.role_name] || []).forEach(tabName => {
        document.getElementById(`vf-tab-${tabName}`).hidden = true;
        document.getElementById(`vf-panel-${tabName}`).hidden = true;
    });
}

userPromise.then(hideRestrictedTabs);

// etapa que reprovou a ficha e gerou a reanálise
const REANALYSIS_STAGE_LABELS = {
    financial: "Financeiro",
    management: "Gerência",
};

const ICON_DOCUMENT = `
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <path d="M4 1.5h5L13 5.5V14a.5.5 0 0 1-.5.5h-9A.5.5 0 0 1 3 14V2a.5.5 0 0 1 .5-.5z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>
        <path d="M9 1.5V5.5h4" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>
    </svg>`;

const ICON_DOWNLOAD = `
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
        <path d="M8 2v8m0 0L5 7m3 3l3-3M3 13h10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;

// marcadores da linha do tempo (12px, dentro do círculo de 28px)
const EVENT_ICONS = {
    created: `<path d="M8 3v10M3 8h10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>`,
    approved: `<path d="M3 8.5l3 3 7-7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`,
    rejected: `<path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>`,
    calendar: `<rect x="2" y="2.8" width="12" height="11" rx="1.3" stroke="currentColor" stroke-width="1.6"/><path d="M2 6.2h12" stroke="currentColor" stroke-width="1.6"/>`,
    refresh: `<path d="M13.2 6.5A5.3 5.3 0 0 0 3.4 5M2.8 9.5a5.3 5.3 0 0 0 9.8 1.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M3.2 2.3v2.9h2.9M12.8 13.7v-2.9H9.9" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`,
    skipped: `<path d="M3 8h9M8.5 4.5L12 8l-3.5 3.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`,
    paused: `<path d="M5.8 3.5v9M10.2 3.5v9" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>`,
    resumed: `<path d="M5 3.2v9.6L12.5 8 5 3.2z" fill="currentColor"/>`,
    returned: `<path d="M5.5 3L2.5 6l3 3" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M2.8 6h6.7a3.5 3.5 0 0 1 0 7H7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`,
    resubmitted: `<path d="M2.2 8.2L13.6 2.6 10.4 13.8 7.6 9 2.2 8.2z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>`,
    current: `<circle cx="8" cy="8" r="3" fill="currentColor"/>`,
};

/* ============================================================
   Helpers
   ============================================================ */

function getReanalyses(details, stage) {
    return (details.reanalysis_requests || []).filter(request => request.stage === stage);
}

// sem preexistências, a ficha vai da entrevista direto para o backoffice e nunca tem registro da
// gerência. Só vale do status 5 em diante: antes disso a falta do registro é etapa pendente
const WAIVED_MANAGEMENT_MESSAGE = "Sem preexistências na entrevista: a ficha seguiu direto para o backoffice.";

function isManagementWaived({ form, management }) {
    return !management && [5, 13, 15, 16, 6].includes(form.form_status_id);
}

function getMedicalReports(details) {
    return (details.documents || []).filter(document => document.document_type === "laudo_medico");
}

// documento da entrevista que voltou assinado; um reenvio não apaga o anterior, então o
// mais recente vem primeiro e é tratado como o atual
function getSignedInterviewDocuments(details) {
    return (details.documents || [])
        .filter(document => document.document_type === "entrevista_assinada")
        .sort((a, b) => Number(b.id) - Number(a.id));
}

function decisionLabel(approved) {
    if (approved === true) return "Aprovado";
    if (approved === false) return "Reprovado";
    return "Pendente";
}

// só /file (abrir) depende da role; sem permissão o anexo vira um item estático
function renderDocumentItem(document, canOpenFiles) {
    const size = formatBytes(document.size_bytes);
    const uploadedAt = document.uploaded_at ? formatValue(document.uploaded_at, "datetime") : "";
    const meta = [size, uploadedAt].filter(Boolean).join(" · ");
    const { tag } = getDocumentType(document.document_type);

    const inner = `
        ${ICON_DOCUMENT}
        <span class="document-item-name">${escapeHtml(document.original_filename || "documento")}</span>
        ${tag ? `<span class="pill pill--gray">${escapeHtml(tag)}</span>` : ""}
        ${meta ? `<span class="document-item-size">${escapeHtml(meta)}</span>` : ""}
    `;

    return canOpenFiles
        ? `<a class="document-item" href="/entrevista-adesao/application-form-documents/${document.id}/file" target="_blank" rel="noopener">${inner}</a>`
        : `<div class="document-item">${inner}</div>`;
}

function renderDocumentList(documents, emptyMessage, canOpenFiles) {
    if (documents.length === 0) return renderEmptySection(emptyMessage);
    return `<div class="documents-list">${documents.map(document => renderDocumentItem(document, canOpenFiles)).join("")}</div>`;
}

/* ============================================================
   Aba: Resumo (dados para o cadastro em outro sistema)
   ============================================================ */

// cada campo do Resumo: optional some quando vazio (campos que só existem em alguns tipos de ficha);
// full ocupa a linha inteira (textos longos)
const SUMMARY_FORM_FIELDS = [
    { label: "ID do formulário", key: "id" },
    { label: "Status", key: "form_status_name" },
    { label: "Consultor", key: "consultant_name" },
    { label: "Ficha criada em", key: "created_at", format: "datetime" },
    { label: "Cadastrado no Backoffice por", key: "finalized_by_name", optional: true },
    { label: "Cadastrado no Backoffice em", key: "finalized_at", format: "datetime", optional: true },
    { label: "Auditado por", key: "audited_by_name", optional: true },
    { label: "Auditado em", key: "audited_at", format: "datetime", optional: true },
    { label: "Faturamento Pré confirmado por", key: "pre_billed_by_name", optional: true },
    { label: "Faturamento Pré confirmado em", key: "pre_billed_at", format: "datetime", optional: true },
    { label: "Tipo de inclusão", key: "inclusion_type" },
    { label: "Data da inclusão", key: "inclusion_date", format: "date" },
    { label: "Observação do Faturamento Pré", key: "pre_billing_observation", full: true, optional: true },
];

const SUMMARY_BENEFICIARY_FIELDS = [
    { label: "Nome do beneficiário", key: "beneficiary_name" },
    { label: "CPF", key: "beneficiary_cpf", format: "cpf" },
    { label: "Data de nascimento", key: "beneficiary_birth_date", format: "date" },
    { label: "Idade", key: "beneficiary_age" },
    { label: "Estado civil", key: "beneficiary_marital_state" },
    { label: "Tipo de beneficiário", key: "beneficiary_type", format: "beneficiaryType" },
    { label: "Nome do titular", key: "secondary_beneficiary_primary_name", optional: true },
    { label: "Parentesco", key: "secondary_beneficiary_kinship", optional: true },
    { label: "Telefone / Celular", key: "beneficiary_phone", format: "phone" },
    { label: "E-mail do beneficiário", key: "beneficiary_email" },
    { label: "E-mail de cobrança", key: "billing_email" },
];

const SUMMARY_PLAN_FIELDS = [
    { label: "Contratação", key: "contract_type" },
    { label: "Plano", key: "plan_type" },
    { label: "Mod./Prop.", key: "model_proposal" },
    { label: "Vencimento", key: "expiration_month" },
    { label: "CNPJ", key: "cnpj", format: "cnpj", optional: true },
    { label: "CAEPF", key: "caepf", format: "caepf", optional: true },
    { label: "Plano anterior", key: "previous_plan", optional: true },
    { label: "Cancelamento do plano anterior", key: "previous_plan_cancellation_date", format: "date", optional: true },
    { label: "Adesão ao PA Digital", key: "is_pa_digital", format: "boolean" },
    { label: "Aeromédico", key: "is_aeromedic", format: "boolean" },
    { label: "Opção de carência", key: "grace_option", full: true },
];

const SUMMARY_DISCOUNT_FIELDS = [
    { label: "Possui desconto", key: "is_discount", format: "boolean" },
    { label: "Porcentagem de desconto", key: "discount_percentage", format: "percentage", optional: true },
    { label: "Observações do desconto", key: "discount_observation", full: true, optional: true },
];

const SUMMARY_PORTABILITY_FIELDS = [
    { label: "Inclusão via portabilidade", key: "is_portability", format: "boolean" },
    { label: "Portabilidade aceita", key: "portability_accepted", format: "boolean", optional: true },
    { label: "Data do aceite", key: "portability_accepted_date", format: "date", optional: true },
    { label: "Observações da portabilidade", key: "portability_observation", full: true, optional: true },
];

const SUMMARY_RESPONSIBLE_FIELDS = [
    { label: "Nome", key: "name" },
    { label: "CPF", key: "cpf", format: "cpf" },
    { label: "Estado civil", key: "marital_state" },
    { label: "Profissão", key: "profession" },
];

const ICON_COPY = `
    <svg class="vf-copy-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <rect x="5.5" y="5.5" width="8" height="8.5" rx="1.4" stroke="currentColor" stroke-width="1.4"/>
        <path d="M10.5 5.5V3.4a1.4 1.4 0 0 0-1.4-1.4H3.4A1.4 1.4 0 0 0 2 3.4v5.7a1.4 1.4 0 0 0 1.4 1.4h2.1" stroke="currentColor" stroke-width="1.4"/>
    </svg>
    <svg class="vf-copied-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M3 8.5l3 3 7-7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;

// valores já formatados como aparecem na tela; campos opcionais vazios ficam de fora
function buildSummaryRows(source, fields) {
    return fields
        .map(field => ({ ...field, value: String(formatValue(source?.[field.key], field.format)) }))
        .filter(field => !(field.optional && field.value === "—"));
}

// "Rótulo: valor" por linha, o formato colado pelo "Copiar seção" / "Copiar tudo"
function rowsToText(title, rows) {
    return [title, ...rows.map(row => `${row.label}: ${row.value}`)].join("\n");
}

function buildSummarySections(details) {
    const { form } = details;
    const responsibles = details.responsibles || [];
    const source = { ...form, beneficiary_age: formatAge(form.beneficiary_birth_date) };

    const sections = [
        { title: "Dados da ficha", rows: buildSummaryRows(form, SUMMARY_FORM_FIELDS) },
        { title: "Beneficiário", rows: buildSummaryRows(source, SUMMARY_BENEFICIARY_FIELDS) },
        { title: "Plano e contratação", rows: buildSummaryRows(form, SUMMARY_PLAN_FIELDS) },
        { title: "Desconto", rows: buildSummaryRows(form, SUMMARY_DISCOUNT_FIELDS), half: true },
        { title: "Portabilidade", rows: buildSummaryRows(form, SUMMARY_PORTABILITY_FIELDS), half: true },
    ];

    // a ficha pode ter mais de um responsável pela inclusão; com um só, não há numeração
    if (responsibles.length === 0) {
        sections.push({ title: "Responsável pela inclusão", rows: [], empty: "Nenhum responsável pela inclusão cadastrado." });
    }
    responsibles.forEach((responsible, index) => {
        sections.push({
            title: responsibles.length === 1 ? "Responsável pela inclusão" : `Responsável pela inclusão ${index + 1}`,
            rows: buildSummaryRows(responsible, SUMMARY_RESPONSIBLE_FIELDS),
        });
    });

    sections.push({
        title: "Observações e considerações especiais",
        rows: buildSummaryRows(form, [{ label: "Observações", key: "especial_observations", full: true }]),
    });

    return sections;
}

function renderCopyButton(text, label) {
    return `
        <button type="button" class="vf-copy-btn" data-copy="${escapeHtml(text)}"
                title="Copiar ${escapeHtml(label)}" aria-label="Copiar ${escapeHtml(label)}">
            ${ICON_COPY}
        </button>`;
}

function renderSummaryField(row) {
    const isEmpty = row.value === "—";

    return `
        <div class="vf-field${row.full ? " vf-field--full" : ""}">
            <span class="vf-field-label">${escapeHtml(row.label)}</span>
            <div class="vf-field-value-wrap">
                <span class="vf-field-value${isEmpty ? " is-empty" : ""}${row.full ? " vf-field-value--pre" : ""}">${escapeHtml(row.value)}</span>
                ${isEmpty ? "" : renderCopyButton(row.value, row.label)}
            </div>
        </div>
    `;
}

function renderSummaryBlock(section) {
    const body = section.rows.length > 0
        ? `<div class="vf-fields">${section.rows.map(renderSummaryField).join("")}</div>`
        : renderEmptySection(section.empty || "Nenhuma informação registrada.");

    const copySection = section.rows.length > 0
        ? `<button type="button" class="btn btn--ghost btn--sm vf-copy-section" data-copy="${escapeHtml(rowsToText(section.title, section.rows))}">
               ${ICON_COPY} <span>Copiar seção</span>
           </button>`
        : "";

    return `
        <section class="vf-copy-block${section.half ? " vf-copy-block--half" : ""}">
            <header class="vf-copy-block-head">
                <h3 class="vf-copy-block-title">${escapeHtml(section.title)}</h3>
                ${copySection}
            </header>
            ${body}
        </section>
    `;
}

function renderSummaryHeader(form, allText) {
    const metaItems = [
        ["CPF", formatValue(form.beneficiary_cpf, "cpf")],
        ["Consultor", formatValue(form.consultant_name)],
        ["Inclusão", `${formatValue(form.inclusion_type)} em ${formatValue(form.inclusion_date, "date")}`],
    ];

    const meta = metaItems
        .map(([label, value]) => `<span>${escapeHtml(label)}: <strong>${escapeHtml(value)}</strong></span>`)
        .join("");

    return `
        <div class="mgmt-summary-header">
            <div>
                <p class="mgmt-summary-name">${textOrDash(form.beneficiary_name)}</p>
                <div class="mgmt-summary-meta">${meta}</div>
            </div>
            <div class="mgmt-summary-tags">
                ${form.form_status_name ? `<span class="pill ${getStatusPillClass(form.form_status_name)}">${escapeHtml(form.form_status_name)}</span>` : ""}
                ${renderCommercialTags(form)}
                <button type="button" class="btn btn--outline btn--sm vf-copy-section" data-copy="${escapeHtml(allText)}">
                    ${ICON_COPY} <span>Copiar tudo</span>
                </button>
            </div>
        </div>
    `;
}

// cancelamento ainda não retomado (só existe um por vez, garantido no banco)
function getActiveWithdrawal(details) {
    return (details.withdrawals || []).find(withdrawal => !withdrawal.reverted_at) || null;
}

// no topo do Resumo: por que a ficha está parada, desde quando e onde ela parou
function renderWithdrawnBanner(details) {
    if (details.form.form_status_id !== WITHDRAWN_STATUS_ID) return "";

    const withdrawal = getActiveWithdrawal(details);
    if (!withdrawal) return "";

    const stage = getStage(withdrawal.previous_form_status_id);
    const timeAgo = formatTimeAgo(withdrawal.registered_at);
    const observation = (withdrawal.observations || "").trim();

    return `
        <section class="vf-withdrawn-banner" aria-label="Cancelamento da ficha">
            <div class="vf-withdrawn-banner-text">
                <p class="vf-withdrawn-banner-title">Ficha cancelada: ${escapeHtml(withdrawal.withdrawal_reason_name || "motivo não informado")}</p>
                <p class="vf-withdrawn-banner-meta">
                    Registrado por <strong>${escapeHtml(withdrawal.registered_by_name || "—")}</strong>
                    em ${escapeHtml(formatValue(withdrawal.registered_at, "datetime"))}${timeAgo ? ` (${escapeHtml(timeAgo)})` : ""}.
                    Parou em <strong>${escapeHtml(stage?.name || withdrawal.previous_form_status_name || "—")}</strong>.
                </p>
                ${observation ? `<blockquote class="wd-summary-quote">${escapeHtml(observation)}</blockquote>` : ""}
            </div>
            ${renderStageTrail(withdrawal.previous_form_status_id, { caption: "Parou aqui" })}
        </section>`;
}

// no topo do Resumo: a ficha está em correção — o que a auditoria pediu, quem deve corrigir e desde quando
// o botão de reenviar fica só no rodapé, que aparece em todas as abas
function renderReturnedBanner(details) {
    if (details.form.form_status_id !== RETURNED_STATUS_ID) return "";

    const auditReturns = details.audit_returns || [];
    const open = getOpenReturn(auditReturns);
    if (!open) return "";

    const items = open.items || [];
    const general = (open.general_observation || "").trim();
    const round = auditReturns.length > 1 ? ` · ${ordinal(auditReturns.length)} devolução` : "";

    return `
        <section class="vf-returned-banner" aria-label="Devolução pela auditoria">
            <div class="vf-returned-banner-head">
                <div>
                    <p class="vf-returned-banner-title">Devolvida pela auditoria com ${items.length} ${items.length === 1 ? "pendência" : "pendências"}</p>
                    <p class="vf-returned-banner-meta">${renderReturnedMeta(open)}${escapeHtml(round)}</p>
                </div>
            </div>
            <div class="vf-returned-banner-roles">Quem corrige: ${renderResponsibleRoles(items)}</div>
            ${general ? `<blockquote class="ar-quote">${escapeHtml(general)}</blockquote>` : ""}
            ${renderReturnItems(items)}
        </section>`;
}

function renderSummaryTab(details) {
    const sections = buildSummarySections(details);
    const allText = sections
        .filter(section => section.rows.length > 0)
        .map(section => rowsToText(section.title, section.rows))
        .join("\n\n");

    return [
        renderWithdrawnBanner(details),
        renderReturnedBanner(details),
        renderSummaryHeader(details.form, allText),
        `<p class="vf-copy-hint">Clique no ícone ao lado de um campo para copiar só o valor, ou em "Copiar seção" para levar o bloco inteiro.</p>`,
        `<div class="vf-copy-blocks">${sections.map(renderSummaryBlock).join("")}</div>`,
    ].join("");
}

/* ============================================================
   Cópia para a área de transferência
   ============================================================ */

// navigator.clipboard só existe em contexto seguro (https/localhost); fora dele cai no execCommand
async function copyToClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return;
    }

    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const copied = document.execCommand("copy");
    textarea.remove();

    if (!copied) throw new Error("Não foi possível copiar");
}

async function handleCopy(button) {
    try {
        await copyToClipboard(button.dataset.copy);

        // confirmação no próprio botão, sem toast a cada campo copiado
        button.classList.add("is-copied");
        clearTimeout(button._copiedTimer);
        button._copiedTimer = setTimeout(() => button.classList.remove("is-copied"), 1200);
    } catch (error) {
        console.error(error);
        notyf.error("Não foi possível copiar. Selecione o texto e copie manualmente.");
    }
}

/* ============================================================
   Abas das etapas (Financeiro / Gerência)
   ============================================================ */

// todas as rodadas de reanálise de uma etapa, cada uma com os laudos anexados nela
function renderReanalysesCard(reanalysisRequests, medicalReports, canOpenFiles, showReports) {
    if (reanalysisRequests.length === 0) {
        return renderCard({
            title: "Solicitações de reanálise",
            icon: "refresh",
            body: renderCardEmpty("Nenhuma reanálise solicitada nesta etapa."),
            full: true,
        });
    }

    // a lista vem da mais recente para a mais antiga, então a numeração é invertida
    const blocks = reanalysisRequests.map((reanalysisRequest, index) => {
        const reports = medicalReports.filter(document => document.reanalysis_request_id === reanalysisRequest.id);

        return `
            <div class="fin-subblock">
                <p class="fin-subblock-title">Reanálise ${reanalysisRequests.length - index}${index === 0 ? " (mais recente)" : ""}</p>
                ${renderRows(reanalysisRequest, [
                    { label: "Solicitado por", key: "requester_name" },
                    { label: "Solicitado em", key: "requested_at", format: "datetime" },
                ])}
                ${renderNote("Observação da solicitação", reanalysisRequest.reanalysis_observation)}
                ${showReports ? renderDocumentList(reports, "Nenhum laudo médico anexado nesta solicitação.", canOpenFiles) : ""}
            </div>
        `;
    }).join("");

    return renderCard({
        title: "Solicitações de reanálise",
        icon: "refresh",
        badge: `<span class="pill pill--amber">${reanalysisRequests.length}</span>`,
        body: blocks,
        full: true,
    });
}

function renderStageHero({ icon, eyebrow, record, approved, reviewerLabel, reviewerKey, reviewedAtKey }) {
    if (!record) {
        return renderDetailHero({
            visual: renderHeroIcon(icon),
            eyebrow,
            title: "Etapa ainda não realizada",
            tags: renderDecisionPill(null),
        });
    }

    const meta = [
        `${escapeHtml(reviewerLabel)} <strong>${textOrDash(record[reviewerKey])}</strong>`,
        `em <strong>${textOrDash(record[reviewedAtKey], "datetime")}</strong>`,
    ].join(`<span class="fin-hero-sep" aria-hidden="true">·</span>`);

    return renderDetailHero({
        visual: renderHeroIcon(icon),
        eyebrow,
        title: escapeHtml(decisionLabel(approved)),
        meta,
        tags: renderDecisionPill(approved),
    });
}

function renderDecisionCard({ record, approved, fields, observationLabel, observation }) {
    if (!record) {
        return renderCard({ title: "Análise", icon: "clipboard", body: renderCardEmpty("Nenhuma análise registrada."), full: true });
    }

    const observationBody = (observation || "").trim()
        ? `<p class="fin-note-text">${escapeHtml(observation.trim())}</p>`
        : renderCardEmpty("Nenhuma observação registrada.");

    return [
        renderCard({ title: "Análise", icon: "clipboard", badge: renderDecisionPill(approved), body: renderRows(record, fields) }),
        renderCard({ title: observationLabel, icon: "note", body: observationBody }),
    ].join("");
}

function renderWaivedManagement() {
    const hero = renderDetailHero({
        visual: renderHeroIcon("shield"),
        eyebrow: "Aprovação da Gerência",
        title: "Etapa dispensada",
        tags: `<span class="pill pill--blue">Dispensada</span>`,
    });

    const card = renderCard({ title: "Análise", icon: "clipboard", body: renderCardEmpty(WAIVED_MANAGEMENT_MESSAGE), full: true });

    return `${hero}<div class="fin-cards">${card}</div>`;
}

function renderFinancialTab(details, canOpenFiles) {
    const { approval } = details;
    const approved = approval?.financial_approved ?? null;

    const cards = [
        renderDecisionCard({
            record: approval,
            approved,
            fields: [
                { label: "Revisor", key: "financial_reviewer_name" },
                { label: "Revisado em", key: "financial_reviewed_at", format: "datetime" },
            ],
            observationLabel: "Observação do financeiro",
            observation: approval?.financial_observation,
        }),
        // os laudos médicos são anexados nas reanálises da gerência; as do financeiro não têm anexo
        renderReanalysesCard(getReanalyses(details, "financial"), [], canOpenFiles, false),
    ].join("");

    return `
        ${renderStageHero({
            icon: "dollar",
            eyebrow: "Aprovação do Financeiro",
            record: approval,
            approved,
            reviewerLabel: "Revisor",
            reviewerKey: "financial_reviewer_name",
            reviewedAtKey: "financial_reviewed_at",
        })}
        <div class="fin-cards">${cards}</div>
    `;
}

function renderManagementTab(details, canOpenFiles) {
    if (isManagementWaived(details)) return renderWaivedManagement();

    const { management } = details;
    const approved = management?.management_approved ?? null;

    const cards = [
        renderDecisionCard({
            record: management,
            approved,
            fields: [
                { label: "Gerente", key: "manager_name" },
                { label: "Revisado em", key: "management_reviewed_at", format: "datetime" },
            ],
            observationLabel: "Observação da gerência",
            observation: management?.management_observation,
        }),
        renderReanalysesCard(getReanalyses(details, "management"), getMedicalReports(details), canOpenFiles, true),
    ].join("");

    return `
        ${renderStageHero({
            icon: "shield",
            eyebrow: "Aprovação da Gerência",
            record: management,
            approved,
            reviewerLabel: "Gerente",
            reviewerKey: "manager_name",
            reviewedAtKey: "management_reviewed_at",
        })}
        <div class="fin-cards">${cards}</div>
    `;
}

/* ============================================================
   Aba: Entrevista
   ============================================================ */

function renderInterviewTab(details, canDownloadInterview) {
    const { form, interview, qualify_interview: qualify } = details;

    if (!interview) {
        return renderDetailHero({
            visual: renderHeroIcon("chat"),
            eyebrow: "Entrevista",
            title: "Entrevista ainda não agendada",
            tags: renderDecisionPill(null),
        });
    }

    const approved = interview.interview_approved ?? null;
    const isScheduledOnly = approved === null;

    const meta = [
        `Entrevistador <strong>${textOrDash(interview.interviewer_name)}</strong>`,
        `em <strong>${textOrDash(interview.interview_date, "datetime")}</strong>`,
    ].join(`<span class="fin-hero-sep" aria-hidden="true">·</span>`);

    // o documento só pode ser gerado quando a entrevista qualificada existe (o backend recusa sem ela)
    const pdfButton = qualify && canDownloadInterview
        ? `<button type="button" class="btn btn--outline btn--sm" data-download="interview-pdf" data-form-id="${form.id}">
               ${ICON_DOWNLOAD} Baixar documento da entrevista (PDF)
           </button>`
        : "";

    // o documento assinado é só registro: a falta dele não trava nada, só fica sinalizada
    const [signedDocument] = getSignedInterviewDocuments(details);
    let signedLink = "";
    if (qualify && signedDocument && canDownloadInterview) {
        signedLink = `<a class="btn btn--outline btn--sm" href="/entrevista-adesao/application-form-documents/${signedDocument.id}/file" target="_blank" rel="noopener">
               ${ICON_DOCUMENT} Abrir documento assinado
           </a>`;
    } else if (qualify && signedDocument) {
        signedLink = `<span class="pill pill--green">Assinado</span>`;
    } else if (qualify) {
        signedLink = `<span class="pill pill--gray">Assinatura pendente</span>`;
    }

    const hero = renderDetailHero({
        visual: renderHeroIcon("chat"),
        eyebrow: "Entrevista",
        title: escapeHtml(isScheduledOnly ? "Agendada — aguardando análise" : decisionLabel(approved)),
        meta,
        tags: isScheduledOnly ? `<span class="pill pill--blue">Agendada</span>` : renderDecisionPill(approved),
    });

    const scheduleCard = renderCard({
        title: "Agendamento",
        icon: "calendar",
        body: `
            ${renderRows(interview, [
                { label: "Data da entrevista", key: "interview_date", format: "datetime" },
                { label: "Agendada em", key: "created_at", format: "datetime" },
                { label: "Entrevistador", key: "interviewer_name" },
            ])}
            ${renderNote("Observação do agendamento", interview.schedule_observation)}
        `,
    });

    const analysisCard = renderCard({
        title: "Análise",
        icon: "clipboard",
        badge: renderDecisionPill(approved),
        body: isScheduledOnly
            ? renderCardEmpty("A entrevista ainda não foi analisada.")
            : renderRows({ ...interview, decision_label: decisionLabel(approved) }, [
                { label: "Decisão", key: "decision_label" },
                { label: "Analisada em", key: "interview_reviewed_at", format: "datetime" },
            ]),
    });

    const toolbar = pdfButton || signedLink
        ? `<div class="mgmt-toolbar"><span></span><div class="mgmt-toolbar-actions">${signedLink}${pdfButton}</div></div>`
        : "";

    return [
        hero,
        `<div class="fin-cards">${scheduleCard}${analysisCard}</div>`,
        renderSection("Entrevista Qualificada — Declaração de Saúde", `${toolbar}${renderQualifyInterviewBody(qualify)}`),
        renderSection("Observações", renderInterviewObservations(interview, qualify)),
    ].join("");
}

/* ============================================================
   Aba: Auditoria (devoluções e reenvios)
   ============================================================ */

function renderAuditHero(details) {
    const { form } = details;
    const auditReturns = details.audit_returns || [];
    const open = getOpenReturn(auditReturns);
    const rounds = auditReturns.length;

    if (form.form_status_id === RETURNED_STATUS_ID && open) {
        // mesmo cabeçalho das outras abas, no tom ferrugem do status 15
        return `<div class="vf-audit-hero--returned">${renderDetailHero({
            visual: renderHeroIcon("shield"),
            eyebrow: "Auditoria do cadastro",
            title: "Devolvida para correção",
            meta: `<span>${renderReturnedMeta(open)}</span>`,
            tags: `<span class="pill pill--returned">Em correção</span>`,
        })}</div>`;
    }

    if (form.audited_at) {
        return renderDetailHero({
            visual: renderHeroIcon("shield"),
            eyebrow: "Auditoria do cadastro",
            title: "Auditoria confirmada",
            meta: `Auditado por <strong>${textOrDash(form.audited_by_name)}</strong> em <strong>${textOrDash(form.audited_at, "datetime")}</strong>`,
            tags: renderDecisionPill(true),
        });
    }

    if (form.form_status_id === AUDIT_STATUS_ID) {
        return renderDetailHero({
            visual: renderHeroIcon("shield"),
            eyebrow: "Auditoria do cadastro",
            title: rounds > 0 ? `Aguardando a ${ordinal(rounds + 1)} conferência` : "Aguardando conferência",
            meta: rounds > 0 ? "A ficha foi corrigida e reenviada. Confira o que foi pedido na última devolução." : "",
            tags: `<span class="pill pill--indigo">Na fila da auditoria</span>`,
        });
    }

    return renderDetailHero({
        visual: renderHeroIcon("shield"),
        eyebrow: "Auditoria do cadastro",
        title: "Etapa ainda não realizada",
        tags: renderDecisionPill(null),
    });
}

function renderAuditTab(details) {
    const auditReturns = details.audit_returns || [];

    const body = auditReturns.length === 0
        ? renderCard({
            title: "Devoluções",
            icon: "refresh",
            body: renderCardEmpty(details.form.audited_at
                ? "A auditoria confirmou o cadastro sem devolver a ficha."
                : "Nenhuma devolução registrada."),
            full: true,
        })
        : `<p class="vf-audit-intro">Cada devolução lista o que a auditoria pediu e quem deveria corrigir; quando a ficha
            é reenviada, a correção aparece logo abaixo. Da mais recente para a mais antiga.</p>
           <div class="vf-audit-rounds">${renderReturnHistory(auditReturns)}</div>`;

    return `${renderAuditHero(details)}${auditReturns.length ? body : `<div class="fin-cards">${body}</div>`}`;
}

/* ============================================================
   Aba: Linha do tempo
   ============================================================ */

// monta, a partir do /details, tudo o que aconteceu com a ficha e com data conhecida
function buildEvents(details) {
    const { form, approval, interview, management } = details;
    const events = [];

    events.push({
        at: form.created_at,
        kind: "info",
        icon: "created",
        title: "Ficha criada",
        meta: `Consultor: ${formatValue(form.consultant_name)}`,
    });

    if (approval?.financial_reviewed_at) {
        events.push({
            at: approval.financial_reviewed_at,
            kind: approval.financial_approved ? "approved" : "rejected",
            icon: approval.financial_approved ? "approved" : "rejected",
            title: `Financeiro ${approval.financial_approved ? "aprovou" : "reprovou"}`,
            meta: `Revisor: ${formatValue(approval.financial_reviewer_name)}`,
            text: approval.financial_observation,
        });
    }

    (details.reanalysis_requests || []).forEach(request => {
        events.push({
            at: request.requested_at,
            kind: "warning",
            icon: "refresh",
            title: `Reanálise solicitada (${REANALYSIS_STAGE_LABELS[request.stage] || "—"})`,
            meta: `Solicitado por: ${formatValue(request.requester_name)}`,
            text: request.reanalysis_observation,
        });
    });

    if (interview?.created_at) {
        events.push({
            at: interview.created_at,
            kind: "info",
            icon: "calendar",
            title: "Entrevista agendada",
            meta: `Para ${formatValue(interview.interview_date, "datetime")} · Entrevistador: ${formatValue(interview.interviewer_name)}`,
            text: interview.schedule_observation,
        });
    }

    if (interview?.interview_reviewed_at) {
        events.push({
            at: interview.interview_reviewed_at,
            kind: interview.interview_approved ? "approved" : "rejected",
            icon: interview.interview_approved ? "approved" : "rejected",
            title: `Entrevista ${interview.interview_approved ? "aprovada" : "reprovada"}`,
            meta: `Entrevistador: ${formatValue(interview.interviewer_name)}`,
            text: interview.interview_observation,
        });
    }

    // mesma data da análise: a ordenação é estável, então fica logo depois dela
    if (isManagementWaived(details) && interview?.interview_reviewed_at) {
        events.push({
            at: interview.interview_reviewed_at,
            kind: "info",
            icon: "skipped",
            title: "Aprovação da gerência dispensada",
            meta: WAIVED_MANAGEMENT_MESSAGE,
        });
    }

    if (management?.management_reviewed_at) {
        events.push({
            at: management.management_reviewed_at,
            kind: management.management_approved ? "approved" : "rejected",
            icon: management.management_approved ? "approved" : "rejected",
            title: `Gerência ${management.management_approved ? "aprovou" : "reprovou"}`,
            meta: `Gerente: ${formatValue(management.manager_name)}`,
            text: management.management_observation,
        });
    }

    // fichas antigas, de antes de cada registro existir, não têm a data e ficam sem o evento
    if (form.finalized_at) {
        events.push({
            at: form.finalized_at,
            kind: "approved",
            icon: "approved",
            title: "Cadastro concluído no Backoffice",
            meta: `Cadastrado por: ${formatValue(form.finalized_by_name)}`,
        });
    }

    if (form.audited_at) {
        events.push({
            at: form.audited_at,
            kind: "approved",
            icon: "approved",
            title: "Auditoria do cadastro confirmada",
            meta: `Auditado por: ${formatValue(form.audited_by_name)}`,
        });
    }

    if (form.pre_billed_at) {
        events.push({
            at: form.pre_billed_at,
            kind: "approved",
            icon: "approved",
            title: "Faturamento Pré confirmado",
            meta: `Confirmado por: ${formatValue(form.pre_billed_by_name)}`,
            text: form.pre_billing_observation,
        });
    }

    // cada devolução gera um evento e, se a ficha foi reenviada, outro para o reenvio
    (details.audit_returns || []).forEach(auditReturn => {
        const items = auditReturn.items || [];
        const reasons = [...new Set(items.map(item => item.audit_return_reason_name).filter(Boolean))].join(", ");

        events.push({
            at: auditReturn.returned_at,
            kind: "returned",
            icon: "returned",
            title: `Devolvida pela auditoria (${items.length} ${items.length === 1 ? "pendência" : "pendências"})`,
            meta: `Devolvida por: ${formatValue(auditReturn.returned_by_name)}${reasons ? ` · ${reasons}` : ""}`,
            text: auditReturn.general_observation,
        });

        if (auditReturn.resolved_at) {
            events.push({
                at: auditReturn.resolved_at,
                kind: "info",
                icon: "resubmitted",
                title: "Corrigida e reenviada para a auditoria",
                meta: `Reenviada por: ${formatValue(auditReturn.resolved_by_name)}`,
                text: auditReturn.resolution_observation,
            });
        }
    });

    // cada cancelamento gera um evento e, se a ficha foi retomada, outro para a retomada
    (details.withdrawals || []).forEach(withdrawal => {
        const stage = getStage(withdrawal.previous_form_status_id);
        const stageName = stage?.name || withdrawal.previous_form_status_name || "—";

        events.push({
            at: withdrawal.registered_at,
            kind: "withdrawn",
            icon: "paused",
            title: `Ficha cancelada: ${withdrawal.withdrawal_reason_name || "motivo não informado"}`,
            meta: `Registrado por: ${formatValue(withdrawal.registered_by_name)} · Parou em: ${stageName}`,
            text: withdrawal.observations,
        });

        if (withdrawal.reverted_at) {
            events.push({
                at: withdrawal.reverted_at,
                kind: "approved",
                icon: "resumed",
                title: "Ficha retomada",
                meta: `Retomada por: ${formatValue(withdrawal.reverted_by_name)} · Voltou para: ${stageName}`,
                text: withdrawal.reversal_observation,
            });
        }
    });

    // eventos sem data válida vão para o fim, mantendo a ordem em que foram montados
    const timeOf = event => {
        const time = new Date(event.at).getTime();
        return isNaN(time) ? Infinity : time;
    };

    return events.sort((a, b) => timeOf(a) - timeOf(b));
}

function renderEvent(event) {
    return `
        <li class="vf-event vf-event--${event.kind}">
            <span class="vf-event-dot" aria-hidden="true">
                <svg width="12" height="12" viewBox="0 0 16 16" fill="none">${EVENT_ICONS[event.icon]}</svg>
            </span>
            <div class="vf-event-body">
                <div class="vf-event-head">
                    <span class="vf-event-title">${escapeHtml(event.title)}</span>
                    ${event.at ? `<span class="vf-event-date">${escapeHtml(formatValue(event.at, "datetime"))}</span>` : ""}
                </div>
                ${event.meta ? `<p class="vf-event-meta">${escapeHtml(event.meta)}</p>` : ""}
                ${(event.text || "").trim() ? `<p class="vf-event-text">${escapeHtml(event.text.trim())}</p>` : ""}
            </div>
        </li>
    `;
}

function renderHistoryTab(details) {
    const events = buildEvents(details).map(renderEvent);

    // o status atual fecha a linha do tempo, sem data (é o estado de agora)
    events.push(`
        <li class="vf-event vf-event--current">
            <span class="vf-event-dot" aria-hidden="true">
                <svg width="12" height="12" viewBox="0 0 16 16" fill="none">${EVENT_ICONS.current}</svg>
            </span>
            <div class="vf-event-body">
                <div class="vf-event-head">
                    <span class="vf-event-title">Status atual</span>
                    <span class="pill ${getStatusPillClass(details.form.form_status_name)}">${textOrDash(details.form.form_status_name)}</span>
                </div>
            </div>
        </li>
    `);

    const inner = `
        <p class="vf-events-note">Do mais antigo para o mais recente. Cada etapa guarda apenas a sua análise mais recente;
        as reanálises ficam registradas uma a uma.</p>
        <ol class="vf-events">${events.join("")}</ol>
    `;

    return renderSection("Linha do tempo da ficha", inner);
}

/* ============================================================
   Downloads
   ============================================================ */

async function downloadFile(button, url, fallbackName, errorMessage) {
    if (button.disabled) return;
    button.disabled = true;

    try {
        const response = await fetchWithAuth(url);

        if (!response.ok) {
            const errorJSON = await response.json().catch(() => null);
            throw new Error(errorJSON?.message || errorMessage);
        }

        // o nome do arquivo vem no Content-Disposition montado pelo backend
        const disposition = response.headers.get("Content-Disposition") || "";
        const suggestedName = disposition.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i)?.[1];

        const blob = await response.blob();
        const blobUrl = URL.createObjectURL(blob);

        const link = document.createElement("a");
        link.href = blobUrl;
        link.download = decodeURIComponent(suggestedName || fallbackName);
        document.body.appendChild(link);
        link.click();
        link.remove();

        // libera a memória do blob depois que o navegador iniciou o download
        URL.revokeObjectURL(blobUrl);
    } catch (error) {
        console.error(error);
        notyf.error(error.message || errorMessage);
    } finally {
        button.disabled = false;
    }
}

modalBody.addEventListener("click", (event) => {
    const copyButton = event.target.closest("[data-copy]");
    if (copyButton) {
        handleCopy(copyButton);
        return;
    }

    const goTabButton = event.target.closest("[data-go-tab]");
    if (goTabButton) {
        setActiveTab(goTabButton.dataset.goTab);
        return;
    }

    const downloadButton = event.target.closest("[data-download]");
    if (!downloadButton) return;

    const applicationFormId = Number(downloadButton.dataset.formId);

    if (downloadButton.dataset.download === "interview-pdf") {
        downloadFile(
            downloadButton,
            `/entrevista-adesao/application-form-interviews/${applicationFormId}/document`,
            `entrevista_${applicationFormId}.pdf`,
            "Não foi possível gerar o documento da entrevista."
        );
    }

    if (downloadButton.dataset.download === "all-documents") {
        downloadFile(
            downloadButton,
            `/entrevista-adesao/application-form-documents/${applicationFormId}/download`,
            `documentos_${applicationFormId}.zip`,
            "Não foi possível baixar os documentos."
        );
    }
});

/* ============================================================
   Carregamento e abertura
   ============================================================ */

// selo no título com quem fez a última etapa: o Faturamento Pré, a auditoria ou o cadastro no Backoffice.
// Some nas fichas que ainda não foram cadastradas e nas antigas, sem o registro de quem cadastrou
function renderFinalizedBy(form) {
    const [action, name, at] = [
        ["Faturado", form?.pre_billed_by_name, form?.pre_billed_at],
        ["Auditado", form?.audited_by_name, form?.audited_at],
        ["Cadastrado", form?.finalized_by_name, form?.finalized_at],
    ].find(([, stepName]) => stepName) || [];

    finalizedByLabel.hidden = !name;
    finalizedByLabel.textContent = name ? `${action} por ${name}` : "";

    if (name && at) {
        finalizedByLabel.title = `${action} em ${formatValue(at, "datetime")}`;
    } else {
        finalizedByLabel.removeAttribute("title");
    }
}

// ações cabíveis no status atual, para quem tem permissão: registrar cancelamento (etapas em andamento) ou
// retomar (14), devolver para correção (13) e reenviar para a auditoria (15)
function renderFooterActions(form, user) {
    const actions = [];

    if (canWithdraw(user) && WITHDRAWABLE_STATUS_IDS.includes(form.form_status_id)) {
        actions.push(`
            <button type="button" class="btn btn--ghost vf-withdraw-action" data-withdrawal-action="withdraw">
                <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.4"/><path d="M6.4 5.6v4.8M9.6 5.6v4.8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
                Registrar cancelamento
            </button>`);
    }

    if (canWithdraw(user) && form.form_status_id === WITHDRAWN_STATUS_ID) {
        actions.push(`
            <button type="button" class="btn btn--primary" data-withdrawal-action="resume">
                <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M5 3.2v9.6L12.5 8 5 3.2z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>
                Retomar ficha
            </button>`);
    }

    if (canReturn(user) && form.form_status_id === AUDIT_STATUS_ID) {
        actions.push(`
            <button type="button" class="btn btn--outline" data-audit-action="return">
                ${ICON_RETURN}
                Devolver para correção
            </button>`);
    }

    if (canResubmit(user) && form.form_status_id === RETURNED_STATUS_ID) {
        actions.push(`
            <button type="button" class="btn btn--primary" data-audit-action="resubmit">
                ${ICON_RESUBMIT}
                Reenviar para auditoria
            </button>`);
    }

    footerActions.innerHTML = actions.join("");
}

// depois de cancelar/retomar por aqui: atualiza a ficha aberta e a lista de quem abriu o modal
async function handleWithdrawalChanged() {
    await reloadDetails();
    await onChangedCallback?.();
}

// devolver/reenviar, pelo rodapé ou pelo banner do Resumo
function handleAuditAction(action) {
    if (!currentDetails) return;

    const form = currentDetails.form;

    if (action === "return") {
        openReturnModal(form, { onDone: handleWithdrawalChanged });
        return;
    }

    openResubmitModal(form, { auditReturn: getOpenReturn(currentDetails.audit_returns), onDone: handleWithdrawalChanged });
}

footerActions.addEventListener("click", (event) => {
    const auditButton = event.target.closest("[data-audit-action]");
    if (auditButton) {
        handleAuditAction(auditButton.dataset.auditAction);
        return;
    }

    const button = event.target.closest("[data-withdrawal-action]");
    if (!button || !currentDetails) return;

    const form = currentDetails.form;

    if (button.dataset.withdrawalAction === "withdraw") {
        openWithdrawModal(form, { onDone: handleWithdrawalChanged });
        return;
    }

    openResumeModal(form, { withdrawal: getActiveWithdrawal(currentDetails), onDone: handleWithdrawalChanged });
});

function renderAllTabs(details, user) {
    const { form, responsibles, qualify_interview: qualify } = details;

    currentDetails = details;
    renderFooterActions(form, user);

    // espelha o @role_required de /application-form-documents/<id>/file e
    // /application-form-interviews/<id>/document
    const canOpenFiles = ["administrator", "director", "sales_manager", "sales_employee", "backoffice_employee", "audit_employee", "pre_billing_employee"].includes(user?.role_name);
    const restrictedTabs = RESTRICTED_TABS[user?.role_name] || [];

    subtitleLabel.textContent = form.beneficiary_name || "";
    renderFinalizedBy(form);

    panels.summary.innerHTML = renderSummaryTab(details);
    panels.beneficiary.innerHTML = renderBeneficiaryTab(form, {
        responsiblesBadge: renderResponsiblesCount(responsibles || []),
        responsiblesBody: renderResponsibles(responsibles || []),
    });
    panels.plan.innerHTML = renderPlanTab(form);
    panels.financial.innerHTML = renderFinancialTab(details, canOpenFiles);
    documentsHub.render(details, user);

    setTabCount("financial", getReanalyses(details, "financial").length);
    setTabCount("documents", (details.documents || []).length);

    // as abas escondidas para o cargo (ver hideRestrictedTabs) não são preenchidas
    if (!restrictedTabs.includes("interview")) {
        panels.interview.innerHTML = renderInterviewTab(details, canOpenFiles);
        setTabCount("interview", getDeclaredConditions(qualify).length, true);
    }

    if (!restrictedTabs.includes("management")) {
        panels.management.innerHTML = renderManagementTab(details, canOpenFiles);
        setTabCount("management", getReanalyses(details, "management").length);
    }

    if (!restrictedTabs.includes("audit")) {
        panels.audit.innerHTML = renderAuditTab(details);
        // com a ficha em correção o contador fica em destaque: há algo pendente nesta aba
        setTabCount("audit", (details.audit_returns || []).length, details.form.form_status_id === RETURNED_STATUS_ID);
    }

    if (!restrictedTabs.includes("history")) {
        panels.history.innerHTML = renderHistoryTab(details);
    }
}

function renderLoading() {
    Object.values(panels).forEach(panel => {
        panel.innerHTML = `<p class="modal-loading">Carregando informações...</p>`;
    });
}

function renderLoadError(message) {
    Object.values(panels).forEach(panel => {
        panel.innerHTML = `<p class="modal-error">${escapeHtml(message)}</p>`;
    });
}

function resetTabCounts() {
    ["financial", "interview", "management", "audit", "documents"].forEach(tabName => setTabCount(tabName, 0));
}

function closeModal() {
    overlay.hidden = true;
    syncBodyScrollLock();
    // invalida uma resposta ainda pendente da ficha que acabou de ser fechada
    openRequestId += 1;
    currentApplicationFormId = null;
    currentDetails = null;
    onChangedCallback = null;
    footerActions.innerHTML = "";
    documentsHub.reset();
}

async function fetchDetails(applicationFormId) {
    const response = await fetchWithAuth(`/entrevista-adesao/application-forms/${applicationFormId}/details`);

    if (!response.ok) {
        const errorJSON = await response.json().catch(() => null);
        throw new Error(errorJSON?.message || "Erro ao carregar as informações do formulário");
    }

    return Promise.all([response.json(), userPromise]);
}

// recarrega a ficha aberta depois de uma alteração nos documentos, sem trocar de aba. A alteração já foi
// gravada: se a recarga falhar, o conteúdo antigo sai da tela para não ser confundido com o atual
async function reloadDetails() {
    const requestId = openRequestId;

    try {
        const [details, user] = await fetchDetails(currentApplicationFormId);
        if (requestId !== openRequestId) return;

        renderAllTabs(details, user);
    } catch (error) {
        if (requestId !== openRequestId) return;

        console.error(error);
        documentsHub.reset();
        currentDetails = null;
        footerActions.innerHTML = "";
        renderLoadError("Não foi possível atualizar a ficha na tela. Feche e abra novamente.");
    }
}

export async function openViewFormModal(applicationFormId, { onChanged } = {}) {
    openRequestId += 1;
    const requestId = openRequestId;
    currentApplicationFormId = applicationFormId;
    currentDetails = null;
    onChangedCallback = onChanged || null;
    footerActions.innerHTML = "";
    documentsHub.reset();

    idLabel.textContent = applicationFormId;
    subtitleLabel.textContent = "";
    renderFinalizedBy(null);

    resetTabCounts();
    setActiveTab("summary");
    renderLoading();

    overlay.hidden = false;
    syncBodyScrollLock();

    try {
        const [details, user] = await fetchDetails(applicationFormId);
        if (requestId !== openRequestId) return;

        renderAllTabs(details, user);
    } catch (error) {
        if (requestId !== openRequestId) return;

        renderLoadError(error.message || "Erro ao carregar as informações do formulário");
        notyf.error(error.message || "Houve um erro ao carregar as informações do formulário");
    }
}

bindDocumentsHubModal({ hub: documentsHub, overlay, tabs, closeButtons: [closeButton, cancelButton], closeModal });
