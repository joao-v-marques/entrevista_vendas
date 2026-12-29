// Devolução da ficha pela auditoria do cadastro (status 13 -> 15 -> 13).
//
// A auditoria devolve a ficha com uma ou mais pendências (motivo, o que precisa ser alterado e o perfil que deve
// corrigir); quem corrige reenvia para a auditoria com uma observação do que foi corrigido. Uma ficha pode passar
// por várias rodadas, mas só tem uma devolução aberta por vez.
//
// Aqui ficam as constantes e os renderizadores usados em todos os pontos que mostram uma devolução (listagem,
// modais, modal de visualização e a tela de devoluções), para o "cartão de pendência" ser o mesmo em todos eles.
// Nada aqui faz fetch nem toca no DOM.

import { escapeHtml, formatValue } from "./detailsView.js";
import { getRolePillClass } from "./roleLabels.js";
import { formatTimeAgo } from "./formStages.js";

export const AUDIT_STATUS_ID = 13;
export const RETURNED_STATUS_ID = 15;

// espelha OBSERVATION_MAX_LENGTH e MAX_ITEMS de services/application_form_audit_returns_services.py
export const OBSERVATION_MAX_LENGTH = 2000;
export const MAX_ITEMS = 20;

// quem devolve — espelha o @role_required de POST /application-forms/<id>/return-audit (os mesmos do confirm-audit)
export const ROLES_RETURN = ["administrator", "director", "audit_employee"];

// quem reenvia — espelha o @role_required de POST /application-forms/<id>/resubmit-audit. O perfil responsável
// pelas pendências é só uma indicação, não uma trava
export const ROLES_RESUBMIT = ["administrator", "director", "sales_manager", "backoffice_employee", "audit_employee", "sales_employee"];

// quem enxerga a tela de devoluções — espelha o @role_required de GET /application-form-audit-returns
export const ROLES_VIEW_RETURNS = ["administrator", "director", "sales_manager", "sales_employee", "backoffice_employee", "audit_employee"];

export function canReturn(user) {
    return ROLES_RETURN.includes(user?.role_name);
}

export function canResubmit(user) {
    return ROLES_RESUBMIT.includes(user?.role_name);
}

export function canViewReturns(user) {
    return ROLES_VIEW_RETURNS.includes(user?.role_name);
}

// nome curto de quem corrige, para caber no cartão e nos filtros ("Backoffice", e não "Colaborador de Backoffice")
const ROLE_SHORT_LABELS = {
    administrator: "Administração",
    director: "Diretoria",
    sales_manager: "Gerente de Vendas",
    finance_employee: "Financeiro",
    sales_employee: "Vendas",
    interview_employee: "Entrevistas",
    backoffice_employee: "Backoffice",
    audit_employee: "Auditoria",
    pre_billing_employee: "Faturamento Pré",
};

// um perfil criado em Configurações não está no mapa: cai na descrição dele e, por fim, no nome técnico
export function getResponsibleLabel(roleName, roleDescription) {
    return ROLE_SHORT_LABELS[roleName] || roleDescription || roleName || "—";
}

// cor do perfil (a mesma do pill de cargo), usada na faixa lateral do cartão
function getRoleTone(roleName) {
    return getRolePillClass(roleName).replace("pill--", "");
}

export function isOpenReturn(auditReturn) {
    return Boolean(auditReturn) && !auditReturn.resolved_at;
}

// devolução ainda não reenviada (no máximo uma por ficha, garantido no banco)
export function getOpenReturn(auditReturns) {
    return (auditReturns || []).find(isOpenReturn) || null;
}

// "1ª devolução", "2ª devolução"...
export function ordinal(number) {
    return `${number}ª`;
}

// dias inteiros entre duas datas (ou até agora), contando por dia do calendário local
export function daysBetween(from, to = new Date()) {
    const start = new Date(from);
    const end = new Date(to);
    if (isNaN(start) || isNaN(end)) return null;

    const startOfDay = date => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    return Math.max(0, Math.round((startOfDay(end) - startOfDay(start)) / 86400000));
}

// "no mesmo dia", "1 dia", "5 dias"
export function formatDays(days) {
    if (days === null || days === undefined) return "—";
    if (days === 0) return "no mesmo dia";
    return `${days} ${days === 1 ? "dia" : "dias"}`;
}

// a partir de quantos dias em correção a ficha ganha destaque de atraso
export const LATE_AFTER_DAYS = 3;

// perfis únicos que precisam agir numa devolução, na ordem em que aparecem nas pendências
export function getResponsibleRoles(items) {
    const seen = new Map();

    (items || []).forEach(item => {
        if (!seen.has(item.responsible_role_name)) {
            seen.set(item.responsible_role_name, {
                name: item.responsible_role_name,
                label: getResponsibleLabel(item.responsible_role_name, item.responsible_role_description),
            });
        }
    });

    return [...seen.values()];
}

export function renderResponsibleRoles(items) {
    return getResponsibleRoles(items)
        .map(role => `<span class="pill ${getRolePillClass(role.name)}">${escapeHtml(role.label)}</span>`)
        .join("");
}

const ICON_CHECK = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3 8.5l3 3 7-7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

// o cartão de pendência: faixa na cor de quem corrige, motivo, perfil e o que precisa ser alterado
export function renderReturnItem(item, index) {
    const label = getResponsibleLabel(item.responsible_role_name, item.responsible_role_description);

    return `
        <li class="ar-item" data-tone="${escapeHtml(getRoleTone(item.responsible_role_name))}">
            <span class="ar-item-num" aria-hidden="true">${index + 1}</span>
            <div class="ar-item-body">
                <div class="ar-item-head">
                    <span class="ar-item-reason">${escapeHtml(item.audit_return_reason_name || "Motivo não informado")}</span>
                    <span class="pill ${getRolePillClass(item.responsible_role_name)} ar-item-role" title="Quem deve corrigir">${escapeHtml(label)}</span>
                </div>
                <p class="ar-item-desc">${escapeHtml(item.description || "")}</p>
            </div>
        </li>`;
}

export function renderReturnItems(items) {
    if (!items || items.length === 0) {
        return `<p class="ar-empty">Nenhuma pendência registrada nesta devolução.</p>`;
    }

    return `<ol class="ar-items">${items.map(renderReturnItem).join("")}</ol>`;
}

// quem devolveu, quando e há quanto tempo
export function renderReturnedMeta(auditReturn) {
    const timeAgo = formatTimeAgo(auditReturn.returned_at);

    return `Devolvida por <strong>${escapeHtml(auditReturn.returned_by_name || "—")}</strong>
        em ${escapeHtml(formatValue(auditReturn.returned_at, "datetime"))}${timeAgo ? ` (${escapeHtml(timeAgo)})` : ""}`;
}

function renderQuote(text, className = "ar-quote") {
    const trimmed = (text || "").trim();
    return trimmed ? `<blockquote class="${className}">${escapeHtml(trimmed)}</blockquote>` : "";
}

// uma rodada completa: devolvida (com as pendências) e, se já reenviada, a correção.
// `number` é a posição da rodada na história da ficha (1 = primeira devolução)
export function renderReturnRound(auditReturn, { number = null, headingLevel = 3 } = {}) {
    const open = isOpenReturn(auditReturn);
    const items = auditReturn.items || [];
    const heading = `h${headingLevel}`;
    const title = number ? `${ordinal(number)} devolução` : "Devolução";
    const pendencies = `${items.length} ${items.length === 1 ? "pendência" : "pendências"}`;

    const openDays = open ? daysBetween(auditReturn.returned_at) : null;
    const status = open
        ? `<span class="pill pill--returned">${openDays === 0 ? "Em correção desde hoje" : `Em correção há ${escapeHtml(formatDays(openDays))}`}</span>`
        : `<span class="pill pill--green">Corrigida</span>`;

    const tookDays = open ? null : daysBetween(auditReturn.returned_at, auditReturn.resolved_at);
    const took = tookDays === 0 || tookDays === null ? formatDays(tookDays) : `depois de ${formatDays(tookDays)}`;

    const resolution = open ? "" : `
        <div class="ar-round-resolution">
            <span class="ar-round-resolution-icon">${ICON_CHECK}</span>
            <div>
                <p class="ar-round-resolution-meta">
                    Corrigida e reenviada por <strong>${escapeHtml(auditReturn.resolved_by_name || "—")}</strong>
                    em ${escapeHtml(formatValue(auditReturn.resolved_at, "datetime"))},
                    ${escapeHtml(took)}
                </p>
                ${renderQuote(auditReturn.resolution_observation, "ar-quote ar-quote--resolution")}
            </div>
        </div>`;

    return `
        <article class="ar-round${open ? " is-open" : " is-resolved"}">
            <header class="ar-round-head">
                <${heading} class="ar-round-title">${escapeHtml(title)} <span class="ar-round-count">${escapeHtml(pendencies)}</span></${heading}>
                ${status}
            </header>
            <p class="ar-round-meta">${renderReturnedMeta(auditReturn)}</p>
            ${renderQuote(auditReturn.general_observation)}
            ${renderReturnItems(items)}
            ${resolution}
        </article>`;
}

// todas as rodadas de uma ficha, da mais recente para a mais antiga (ordem em que o backend devolve)
export function renderReturnHistory(auditReturns) {
    const total = auditReturns.length;
    return auditReturns
        .map((auditReturn, index) => renderReturnRound(auditReturn, { number: total - index }))
        .join("");
}
