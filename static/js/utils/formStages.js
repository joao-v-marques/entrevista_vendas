// Etapas em andamento da ficha e a "trilha" que mostra onde ela parou.
//
// Usado pelo cancelamento da ficha: ela só pode ser cancelada numa etapa em andamento e, ao ser
// retomada, volta exatamente para ela. A trilha deixa isso visível em três tamanhos:
//   - renderStageDots: um ponto por etapa, para caber numa linha de tabela
//   - renderStageTrail: trilha com os nomes das etapas, para os modais
//   - renderStageFunnel: trilha com a contagem por etapa, clicável (topo da tela de cancelamentos)

import { escapeHtml } from "./detailsView.js";

// na ordem do fluxo (a auditoria, 13, vem entre o backoffice, 5, e o finalizado, 6; a correção pedida pela
// auditoria, 15, é um laço que sai do 13 e volta para ele, então fica depois dela).
// O faturamento pré (16) fica de fora de propósito: a partir dele a ficha não pode mais ser cancelada.
// Espelha WITHDRAWABLE_STATUS_IDS de services/application_form_withdrawals_services.py
export const FORM_STAGES = [
    { id: 1, short: "Financeiro", name: "Aprovação financeira" },
    { id: 2, short: "Agendamento", name: "Agendamento da entrevista" },
    { id: 3, short: "Entrevista", name: "Análise da entrevista" },
    { id: 4, short: "Gerência", name: "Aprovação da gerência" },
    { id: 5, short: "Backoffice", name: "Cadastro no Backoffice" },
    { id: 13, short: "Auditoria", name: "Auditoria do cadastro" },
    { id: 15, short: "Correção", name: "Correção pedida pela auditoria" },
];

export const WITHDRAWABLE_STATUS_IDS = FORM_STAGES.map(stage => stage.id);

export const WITHDRAWN_STATUS_ID = 14;

// quem registra e retoma o cancelamento — espelha o @role_required de
// POST /application-forms/<id>/withdraw e /resume
export const ROLES_WITHDRAW = ["administrator", "director", "sales_manager", "sales_employee", "audit_employee"];

export function canWithdraw(user) {
    return ROLES_WITHDRAW.includes(user?.role_name);
}

export function getStage(statusId) {
    return FORM_STAGES.find(stage => stage.id === Number(statusId)) || null;
}

function stageIndex(statusId) {
    return FORM_STAGES.findIndex(stage => stage.id === Number(statusId));
}

// "passed" (já cumprida), "current" (onde a ficha está/parou) ou "next" (ainda não chegou)
function stageState(index, currentIndex) {
    if (index < currentIndex) return "passed";
    if (index === currentIndex) return "current";
    return "next";
}

const ICON_PAUSE = `<svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true"><path d="M3.3 2.2v5.6M6.7 2.2v5.6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`;
const ICON_PLAY = `<svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true"><path d="M3.2 2.1v5.8L8 5 3.2 2.1z" fill="currentColor"/></svg>`;
const ICON_CHECK = `<svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true"><path d="M2.2 5.2l1.9 1.9 3.7-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

// um ponto por etapa, ligados. O nome da etapa vai no texto ao lado (quem chama decide), aqui só no aria-label
export function renderStageDots(statusId) {
    const currentIndex = stageIndex(statusId);
    const stage = FORM_STAGES[currentIndex];

    const dots = FORM_STAGES.map((item, index) =>
        `<span class="stage-dots-dot is-${stageState(index, currentIndex)}"></span>`
    ).join("");

    return `<span class="stage-dots" role="img" aria-label="${escapeHtml(stage ? `Parou na etapa ${stage.name}` : "Etapa desconhecida")}">${dots}</span>`;
}

// trilha com nomes. `caption` é o texto curto sob a etapa marcada ("Parou aqui", "Volta para cá")
export function renderStageTrail(statusId, { caption = "", tone = "withdrawn" } = {}) {
    const currentIndex = stageIndex(statusId);

    const steps = FORM_STAGES.map((stage, index) => {
        const state = stageState(index, currentIndex);
        const currentIcon = tone === "resume" ? ICON_PLAY : ICON_PAUSE;
        const icon = state === "passed" ? ICON_CHECK : state === "current" ? currentIcon : "";

        return `
            <li class="stage-trail-step is-${state}"${state === "current" ? ` aria-current="step"` : ""}>
                <span class="stage-trail-node" aria-hidden="true">${icon}</span>
                <span class="stage-trail-label">${escapeHtml(stage.short)}</span>
                ${state === "current" && caption ? `<span class="stage-trail-caption">${escapeHtml(caption)}</span>` : ""}
            </li>`;
    }).join("");

    return `<ol class="stage-trail stage-trail--${tone}" aria-label="Etapas da ficha">${steps}</ol>`;
}

// trilha com a contagem de cancelamentos por etapa; cada etapa é um botão que filtra a lista. O nó cresce
// com a contagem (--weight, relativo à etapa com mais cancelamentos), para o gargalo saltar aos olhos.
// counts: Map(statusId -> número); activeId: etapa filtrada no momento (ou null)
export function renderStageFunnel(counts, activeId = null) {
    const values = FORM_STAGES.map(stage => counts.get(stage.id) || 0);
    const max = Math.max(0, ...values);
    const total = values.reduce((sum, value) => sum + value, 0);
    // só há destaque quando alguma etapa se sobressai; com todas iguais, nenhuma é o gargalo
    const minNonZero = Math.min(...values.filter(value => value > 0));

    const steps = FORM_STAGES.map((stage, index) => {
        const count = values[index];
        const share = total > 0 ? Math.round((count / total) * 100) : 0;
        const isPeak = max > 0 && count === max && max > minNonZero;
        const isActive = Number(activeId) === stage.id;

        const classes = [
            "stage-funnel-step",
            count === 0 ? "is-empty" : "",
            isPeak ? "is-peak" : "",
            isActive ? "is-active" : "",
        ].filter(Boolean).join(" ");

        const label = `${stage.name}: ${count} ${count === 1 ? "cancelamento" : "cancelamentos"}${isActive ? " (filtro ativo)" : ""}`;

        return `
            <li class="${classes}" style="--weight: ${max > 0 ? (count / max).toFixed(3) : 0}">
                <button type="button" class="stage-funnel-button" data-stage="${stage.id}" aria-pressed="${isActive}" aria-label="${escapeHtml(label)}">
                    <span class="stage-funnel-count">${count}</span>
                    <span class="stage-funnel-node" aria-hidden="true"></span>
                    <span class="stage-funnel-label">${escapeHtml(stage.short)}</span>
                    <span class="stage-funnel-share">${count > 0 ? `${share}%` : "—"}</span>
                </button>
            </li>`;
    }).join("");

    return `<ol class="stage-funnel">${steps}</ol>`;
}

// "hoje", "ontem", "há 5 dias", "há 3 meses" a partir de um timestamptz do Flask
export function formatTimeAgo(value) {
    if (!value) return "";

    const date = new Date(value);
    if (isNaN(date)) return "";

    const startOfDay = d => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const days = Math.round((startOfDay(new Date()) - startOfDay(date)) / 86400000);

    if (days <= 0) return "hoje";
    if (days === 1) return "ontem";
    if (days < 60) return `há ${days} dias`;

    const months = Math.floor(days / 30);
    if (months < 24) return `há ${months} meses`;

    return `há ${Math.floor(days / 365)} anos`;
}
