// Menu "⋯" das linhas de tabela. Não conhece regra de negócio: recebe os itens prontos e devolve o escolhido.
//
// Existe um único menu, anexado ao <body> com position: fixed, porque as listagens têm rolagem própria
// (overflow) e cortariam um menu desenhado dentro da célula. O visual fica em static/css/forms.css.

import { escapeHtml } from "./htmlEscape.js";

// respiro entre o menu e o botão, e entre o menu e a borda da janela
const GAP = 6;
const VIEWPORT_MARGIN = 8;

let menu = null;
let currentTrigger = null;
let currentOnSelect = null;

function getItems() {
    return [...menu.querySelectorAll("[role='menuitem']")];
}

function buildMenu() {
    menu = document.createElement("div");
    menu.className = "row-menu";
    menu.id = "rowActionsMenu";
    menu.setAttribute("role", "menu");
    menu.hidden = true;
    document.body.appendChild(menu);

    menu.addEventListener("click", (event) => {
        const item = event.target.closest("[role='menuitem']");
        if (!item) return;

        const onSelect = currentOnSelect;
        // o foco volta ao "⋯" antes da ação: os modais guardam o elemento focado para devolvê-lo ao fechar
        closeRowActionsMenu({ restoreFocus: true });
        onSelect(item.dataset.action);
    });

    menu.addEventListener("keydown", handleKeydown);

    document.addEventListener("pointerdown", (event) => {
        // o clique no próprio "⋯" é tratado por openRowActionsMenu, que alterna o menu
        if (menu.hidden || menu.contains(event.target) || currentTrigger.contains(event.target)) return;
        closeRowActionsMenu();
    });

    // o menu é fixo na janela: se a tabela ou a página rolam, ele se separaria da linha.
    // "scroll" não borbulha, por isso a escuta na fase de captura
    document.addEventListener("scroll", () => closeRowActionsMenu(), true);
    window.addEventListener("resize", () => closeRowActionsMenu());
}

function handleKeydown(event) {
    if (event.key === "Escape") {
        event.stopPropagation();
        closeRowActionsMenu({ restoreFocus: true });
        return;
    }

    // sem preventDefault: o Tab segue a partir do "⋯", como se o menu não existisse
    if (event.key === "Tab") {
        closeRowActionsMenu({ restoreFocus: true });
        return;
    }

    const items = getItems();
    const index = items.indexOf(document.activeElement);
    let next = null;

    if (event.key === "ArrowDown") next = (index + 1) % items.length;
    if (event.key === "ArrowUp") next = index <= 0 ? items.length - 1 : index - 1;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = items.length - 1;
    if (next === null) return;

    event.preventDefault();
    items[next].focus({ preventScroll: true });
}

// alinha à direita do botão; abre para cima quando não cabe embaixo
function positionMenu(trigger) {
    const rect = trigger.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = menu;

    const fitsBelow = rect.bottom + GAP + height <= window.innerHeight - VIEWPORT_MARGIN;
    const top = fitsBelow ? rect.bottom + GAP : Math.max(VIEWPORT_MARGIN, rect.top - GAP - height);

    menu.style.top = `${top}px`;
    menu.style.left = `${Math.max(VIEWPORT_MARGIN, rect.right - width)}px`;
}

export function closeRowActionsMenu({ restoreFocus = false } = {}) {
    if (!menu || menu.hidden) return;

    const trigger = currentTrigger;
    menu.hidden = true;
    currentTrigger = null;
    currentOnSelect = null;

    trigger.setAttribute("aria-expanded", "false");
    if (restoreFocus) trigger.focus({ preventScroll: true });
}

// items: [{ action, label, icon, tone?, separated? }] — icon é SVG confiável, escrito no código;
// separated desenha o divisor antes do item. Chamar de novo com o mesmo botão fecha o menu
export function openRowActionsMenu(trigger, items, onSelect) {
    if (!menu) buildMenu();

    const wasOpenHere = currentTrigger === trigger;
    closeRowActionsMenu();
    if (wasOpenHere) return;

    menu.innerHTML = items.map(item => `
        ${item.separated ? `<div class="row-menu-divider" role="separator"></div>` : ""}
        <button type="button" role="menuitem" tabindex="-1" data-action="${escapeHtml(item.action)}"
                class="row-menu-item${item.tone ? ` row-menu-item--${item.tone}` : ""}">
            ${item.icon}
            ${escapeHtml(item.label)}
        </button>`).join("");
    menu.setAttribute("aria-label", trigger.getAttribute("aria-label") || "Ações");

    currentTrigger = trigger;
    currentOnSelect = onSelect;

    menu.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    trigger.setAttribute("aria-controls", menu.id);
    positionMenu(trigger);
    getItems()[0]?.focus({ preventScroll: true });
}
