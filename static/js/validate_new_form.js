const form = document.getElementById("newMainForm");

// Limita os calendarios a datas coerentes. O valor e montado no fuso local para evitar
// que, perto da meia-noite, a conversao para UTC selecione o dia anterior ou seguinte.
function getLocalDateValue(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

const today = getLocalDateValue();

document
    .querySelectorAll('input[name="beneficiary_birth_date"]')
    .forEach((dateInput) => {
        dateInput.max = today;
    });

// ! ========== Aviso de campos obrigatórios não preenchidos ==========
// O evento "invalid" dispara em cada campo obrigatório vazio ao tentar enviar. Como ele não
// borbulha, capturamos no form. Exibimos um único toast por tentativa e rolamos até o primeiro
// campo em falta (o balão nativo do navegador continua aparecendo no próprio campo).
let invalidNoticeShown = false;

form.addEventListener(
    "invalid",
    (event) => {
        if (invalidNoticeShown) return;
        invalidNoticeShown = true;

        notyf.error("Preencha todos os campos obrigatórios antes de enviar.");

        const firstInvalidField = event.target;
        firstInvalidField.scrollIntoView({ behavior: "smooth", block: "center" });

        // libera o aviso para a próxima tentativa de envio
        setTimeout(() => {
            invalidNoticeShown = false;
        }, 0);
    },
    true // captura, pois o evento "invalid" não borbulha
);

// Mostra um grupo que estava oculto com uma entrada curta, para o usuário notar o que apareceu
// por causa da escolha que acabou de fazer (o CSS desliga a animação em prefers-reduced-motion)
function revealGroup(group, visible) {
    const wasHidden = group.hidden;
    group.hidden = !visible;

    if (visible && wasHidden) {
        group.classList.remove("is-revealing");
        void group.offsetWidth; // reinicia a animação se o grupo reaparecer em seguida
        group.classList.add("is-revealing");
    }
}

// ! ========== Troca de Plano: destino em contrato existente ou em novo contrato ==========
// Marcado, a Troca de Plano segue as regras do "Novo Contrato" (documento do contratante, Mod./Prop. oculto)
// e mantém o plano anterior e a data de cancelamento. Este bloco vem antes dos demais toggles
// do tipo de inclusão porque eles leem o estado do checkbox já atualizado.
const tipoInclusaoSelect = document.getElementById("tipo_inclusao");
const novoContratoTrocaGroup = document.getElementById("novo_contrato_troca_group");
const novoContratoTrocaCheckbox = document.getElementById("novo_contrato_troca");

function toggleNovoContratoTrocaField() {
    const isTrocaDePlano = tipoInclusaoSelect.value === "Troca de Plano";

    revealGroup(novoContratoTrocaGroup, isTrocaDePlano);
    // checkbox desabilitado não entra no FormData; desmarcado também não, e o backend entende como FALSE
    novoContratoTrocaCheckbox.disabled = !isTrocaDePlano;

    if (!isTrocaDePlano) {
        novoContratoTrocaCheckbox.checked = false;
    }
}

// "Novo Contrato" ou "Troca de Plano" para um novo contrato: os dois pedem o documento do contratante
function isFluxoNovoContrato() {
    return tipoInclusaoSelect.value === "Novo Contrato"
        || (tipoInclusaoSelect.value === "Troca de Plano" && novoContratoTrocaCheckbox.checked);
}

tipoInclusaoSelect.addEventListener("change", toggleNovoContratoTrocaField);
toggleNovoContratoTrocaField();

// ! ========== Validação: CNPJ ou CAEPF só aparecem para novo contrato, nunca os dois juntos ==========
const documentoContratanteGroup = document.getElementById("documento_contratante_group");
const documentoContratanteSelect = document.getElementById("documento_contratante");
const cnpjGroup = document.getElementById("cnpj_empresa_group");
const cnpjInput = document.getElementById("cnpj_empresa");
const caepfGroup = document.getElementById("caepf_group");
const caepfInput = document.getElementById("caepf");

function toggleDocumentoContratanteFields() {
    const isNovoContrato = isFluxoNovoContrato();

    revealGroup(documentoContratanteGroup, isNovoContrato);
    if (!isNovoContrato) {
        documentoContratanteSelect.value = "CNPJ";
    }

    const usaCnpj = isNovoContrato && documentoContratanteSelect.value === "CNPJ";
    const usaCaepf = isNovoContrato && documentoContratanteSelect.value === "CAEPF";

    revealGroup(cnpjGroup, usaCnpj);
    revealGroup(caepfGroup, usaCaepf);
    // campo desabilitado não é incluído no FormData, então não é enviado ao backend
    cnpjInput.disabled = !usaCnpj;
    caepfInput.disabled = !usaCaepf;

    if (!usaCnpj) {
        cnpjInput.value = "";
    }
    if (!usaCaepf) {
        caepfInput.value = "";
    }
}

tipoInclusaoSelect.addEventListener("change", toggleDocumentoContratanteFields);
novoContratoTrocaCheckbox.addEventListener("change", toggleDocumentoContratanteFields);
documentoContratanteSelect.addEventListener("change", toggleDocumentoContratanteFields);
toggleDocumentoContratanteFields();

// ! ========== Máscara: CNPJ no padrão 00.000.000/0000-00, sem permitir mais ou menos dígitos ==========
function maskCnpj(digits) {
    let masked = digits.slice(0, 2);
    if (digits.length > 2) masked += "." + digits.slice(2, 5);
    if (digits.length > 5) masked += "." + digits.slice(5, 8);
    if (digits.length > 8) masked += "/" + digits.slice(8, 12);
    if (digits.length > 12) masked += "-" + digits.slice(12, 14);
    return masked;
}

cnpjInput.addEventListener("input", () => {
    const digits = cnpjInput.value.replace(/\D/g, "").slice(0, 14);
    cnpjInput.value = maskCnpj(digits);
});

// ! ========== Máscara: CAEPF no padrão 000.000.000/000-00, sem permitir mais ou menos dígitos ==========
function maskCaepf(digits) {
    let masked = digits.slice(0, 3);
    if (digits.length > 3) masked += "." + digits.slice(3, 6);
    if (digits.length > 6) masked += "." + digits.slice(6, 9);
    if (digits.length > 9) masked += "/" + digits.slice(9, 12);
    if (digits.length > 12) masked += "-" + digits.slice(12, 14);
    return masked;
}

caepfInput.addEventListener("input", () => {
    const digits = caepfInput.value.replace(/\D/g, "").slice(0, 14);
    caepfInput.value = maskCaepf(digits);
});

// ! ========== Validação: Plano anterior e data de cancelamento só aparecem para "Troca de Plano" ==========
const planoAnteriorGroup = document.getElementById("plano_anterior_group");
const planoAnteriorInput = document.getElementById("plano_anterior");
const dataCancelamentoGroup = document.getElementById("data_cancelamento_plano_anterior_group");
const dataCancelamentoInput = document.getElementById("data_cancelamento_plano_anterior");

function togglePlanoAnteriorField() {
    const isTrocaDePlano = tipoInclusaoSelect.value === "Troca de Plano";

    planoAnteriorGroup.hidden = !isTrocaDePlano;
    dataCancelamentoGroup.hidden = !isTrocaDePlano;
    // campo desabilitado não é incluído no FormData, então não é enviado ao backend
    planoAnteriorInput.disabled = !isTrocaDePlano;
    dataCancelamentoInput.disabled = !isTrocaDePlano;

    if (!isTrocaDePlano) {
        planoAnteriorInput.value = "";
        dataCancelamentoInput.value = "";
    }
}

tipoInclusaoSelect.addEventListener("change", togglePlanoAnteriorField);
togglePlanoAnteriorField();

// ! ========== Máscara: Plano anterior no padrão 00/0000, sem permitir mais ou menos dígitos ==========
function maskPlanoAnterior(digits) {
    let masked = digits.slice(0, 2);
    if (digits.length > 2) masked += "/" + digits.slice(2, 6);
    return masked;
}

planoAnteriorInput.addEventListener("input", () => {
    const digits = planoAnteriorInput.value.replace(/\D/g, "").slice(0, 6);
    planoAnteriorInput.value = maskPlanoAnterior(digits);
});

// ! ========== Máscara: Mod./Prop. no mesmo padrão 00/0000 ==========
const modeloPropostaInput = document.getElementById("modelo_proposta");

modeloPropostaInput.addEventListener("input", () => {
    const digits = modeloPropostaInput.value.replace(/\D/g, "").slice(0, 6);
    modeloPropostaInput.value = maskPlanoAnterior(digits);
});

// ! ========== Validação: Mod./Prop. opcional para "Troca de Plano" e oculto para novo contrato ==========
// (inclusive na Troca de Plano para novo contrato, que ainda não tem modelo/proposta)
const modeloPropostaGroup = document.getElementById("modelo_proposta_group");

function toggleModeloPropostaField() {
    const isTrocaDePlano = tipoInclusaoSelect.value === "Troca de Plano";
    const isNovoContrato = isFluxoNovoContrato();

    modeloPropostaGroup.hidden = isNovoContrato;
    // campo desabilitado não é incluído no FormData, então não é enviado ao backend
    modeloPropostaInput.disabled = isNovoContrato;
    modeloPropostaInput.required = !isTrocaDePlano && !isNovoContrato;

    if (isNovoContrato) {
        modeloPropostaInput.value = "";
    }
}

tipoInclusaoSelect.addEventListener("change", toggleModeloPropostaField);
novoContratoTrocaCheckbox.addEventListener("change", toggleModeloPropostaField);
toggleModeloPropostaField();

// ! ========== Máscara: Fone / Celular no padrão (00) 00000-0000, sem permitir mais ou menos dígitos ==========
const telefoneInput = document.getElementById("telefone");

function maskTelefone(digits) {
    let masked = "";

    if (digits.length > 0) masked += "(" + digits.slice(0, 2);
    if (digits.length > 2) masked += ") ";

    if (digits.length > 10) {
        // celular: 5 dígitos antes do hífen
        masked += digits.slice(2, 7);
        if (digits.length > 7) masked += "-" + digits.slice(7, 11);
    } else if (digits.length > 2) {
        // fixo: 4 dígitos antes do hífen
        masked += digits.slice(2, 6);
        if (digits.length > 6) masked += "-" + digits.slice(6, 10);
    }

    return masked;
}

telefoneInput.addEventListener("input", () => {
    const digits = telefoneInput.value.replace(/\D/g, "").slice(0, 11);
    telefoneInput.value = maskTelefone(digits);
});

// ! ========== Validação: Valor e observações do desconto só aparecem se "Possui desconto?" for SIM ==========
const isDiscountSelect = document.getElementById("is_discount_id");
const discountGroup = document.getElementById("discount_group");
const discountInput = document.getElementById("discount_id");
const discountObservationGroup = document.getElementById("discount_observation_group");
const discountObservationInput = document.getElementById("discount_observation_id");

function toggleDiscountField() {
    const hasDiscount = isDiscountSelect.value === "true";

    discountGroup.hidden = !hasDiscount;
    discountObservationGroup.hidden = !hasDiscount;
    // campo desabilitado não é incluído no FormData, então não é enviado ao backend
    discountInput.disabled = !hasDiscount;
    discountObservationInput.disabled = !hasDiscount;

    if (!hasDiscount) {
        discountInput.value = "";
        discountObservationInput.value = "";
    }
}

isDiscountSelect.addEventListener("change", toggleDiscountField);
toggleDiscountField();

// ! ========== Regra: "Existente" não possui desconto, então trava "Possui desconto?" em NÃO ==========
// Um select desabilitado não é incluído no FormData, então usamos um input hidden com o mesmo
// name para continuar enviando is_discount=false enquanto o select fica travado.
let isDiscountHiddenInput = null;

function toggleDiscountLock() {
    const isExistente = tipoInclusaoSelect.value === "Existente";

    if (isExistente) {
        // força NÃO e reflete nos campos dependentes de desconto
        isDiscountSelect.value = "false";
        toggleDiscountField();

        // trava o select e garante o envio do valor via input hidden
        isDiscountSelect.disabled = true;
        if (!isDiscountHiddenInput) {
            isDiscountHiddenInput = document.createElement("input");
            isDiscountHiddenInput.type = "hidden";
            isDiscountHiddenInput.name = "is_discount";
            isDiscountSelect.insertAdjacentElement("afterend", isDiscountHiddenInput);
        }
        isDiscountHiddenInput.value = "false";
    } else {
        // reabilita a escolha do desconto
        isDiscountSelect.disabled = false;
        if (isDiscountHiddenInput) {
            isDiscountHiddenInput.remove();
            isDiscountHiddenInput = null;
        }
    }
}

tipoInclusaoSelect.addEventListener("change", toggleDiscountLock);
toggleDiscountLock();

// ! ========== Validação: campos de portabilidade só aparecem se "Realizar análise de portabilidade" for SIM ==========
const analisePortabilidadeSelect = document.getElementById("analise_portabilidade");
const portabilidadeAceitaGroup = document.getElementById("portabilidade_aceita_group");
const portabilidadeAceitaSelect = document.getElementById("portabilidade_aceita");
const dataAceiteGroup = document.getElementById("data_aceite_group");
const dataAceiteInput = document.getElementById("data_aceite");
const observacoesPortabilidadeGroup = document.getElementById("observacoes_portabilidade_group");
const observacoesPortabilidadeInput = document.getElementById("observacoes_portabilidade");

function togglePortabilidadeFields() {
    const realizarAnalise = analisePortabilidadeSelect.value === "true";

    portabilidadeAceitaGroup.hidden = !realizarAnalise;
    dataAceiteGroup.hidden = !realizarAnalise;
    observacoesPortabilidadeGroup.hidden = !realizarAnalise;

    // campo desabilitado não é incluído no FormData, então não é enviado ao backend
    portabilidadeAceitaSelect.disabled = !realizarAnalise;
    dataAceiteInput.disabled = !realizarAnalise;
    observacoesPortabilidadeInput.disabled = !realizarAnalise;

    // sempre reabre com "NÃO" selecionado por padrão, evitando o campo em branco
    portabilidadeAceitaSelect.value = "false";

    if (!realizarAnalise) {
        dataAceiteInput.value = "";
        observacoesPortabilidadeInput.value = "";
    }
}

analisePortabilidadeSelect.addEventListener("change", togglePortabilidadeFields);
togglePortabilidadeFields();

// ! ========== Múltiplos responsáveis pela inclusão ==========
const responsaveisInclusaoContainer = document.getElementById("responsaveisInclusaoContainer");
const responsavelInclusaoTemplate = document.getElementById("responsavelInclusaoTemplate");
const btnAddResponsavelInclusao = document.getElementById("btnAddResponsavelInclusao");

let responsavelInclusaoSeq = 0;

function renumberResponsaveisInclusao() {
    const cards = responsaveisInclusaoContainer.querySelectorAll(".responsavel-inclusao-card");

    cards.forEach((card, index) => {
        card.querySelector(".responsavel-index").textContent = index + 1;
        // não permite remover o único responsável restante
        card.querySelector(".btn-remove-responsavel").hidden = cards.length === 1;
    });
}

// ! ========== Máscara: CPF no padrão 000.000.000-00, sem permitir mais ou menos dígitos ==========
function maskCpf(digits) {
    let masked = digits.slice(0, 3);
    if (digits.length > 3) masked += "." + digits.slice(3, 6);
    if (digits.length > 6) masked += "." + digits.slice(6, 9);
    if (digits.length > 9) masked += "-" + digits.slice(9, 11);
    return masked;
}

// ! ========== Máscara: CPF do beneficiário (titular ou dependente, o campo é o mesmo) ==========
document.querySelectorAll('input[name="beneficiary_cpf"]').forEach((beneficiaryCpfInput) => {
    beneficiaryCpfInput.addEventListener("input", () => {
        const digits = beneficiaryCpfInput.value.replace(/\D/g, "").slice(0, 11);
        beneficiaryCpfInput.value = maskCpf(digits);
    });
});

// ! ========== Transformação: sempre em MAIÚSCULO e sem acento ==========
function toUpperNoAccent(value) {
    return value
        .normalize("NFD") // separa letras dos acentos
        .replace(/[̀-ͯ]/g, "") // remove os acentos
        .toUpperCase();
}

function bindUpperNoAccent(input) {
    input.addEventListener("input", () => {
        input.value = toUpperNoAccent(input.value);
    });
}

// Nome do beneficiário (titular ou dependente, o campo é o mesmo)
document.querySelectorAll('input[name="beneficiary_name"]').forEach(bindUpperNoAccent);

// ! ========== Regra: "Existente" dispensa Estado civil e Profissão do responsável ==========
// Quando o Tipo de inclusão é "Existente", esses campos não precisam ser preenchidos:
// ficam ocultos e desabilitados (campo desabilitado não é incluído no FormData).
function applyExistenteRuleToCard(card) {
    const isExistente = tipoInclusaoSelect.value === "Existente";

    const maritalSelect = card.querySelector('select[name="marital_state[]"]');
    const professionInput = card.querySelector('input[name="profession[]"]');

    [maritalSelect, professionInput].forEach((field) => {
        field.closest(".form-group").hidden = isExistente;
        field.disabled = isExistente;
        field.required = !isExistente;
    });

    if (isExistente) {
        professionInput.value = "";
    }
}

function applyExistenteRuleToAllCards() {
    responsaveisInclusaoContainer
        .querySelectorAll(".responsavel-inclusao-card")
        .forEach(applyExistenteRuleToCard);
}

tipoInclusaoSelect.addEventListener("change", applyExistenteRuleToAllCards);

function addResponsavelInclusaoCard() {
    responsavelInclusaoSeq += 1;

    const fragment = responsavelInclusaoTemplate.content.cloneNode(true);
    const card = fragment.querySelector(".responsavel-inclusao-card");

    // gera ids únicos para cada campo clonado, mantendo o vínculo label/input
    card.querySelectorAll("[id], label[for]").forEach((el) => {
        if (el.id) el.id = el.id.replace("__INDEX__", responsavelInclusaoSeq);
        if (el.htmlFor) el.htmlFor = el.htmlFor.replace("__INDEX__", responsavelInclusaoSeq);
    });

    const cpfInput = card.querySelector('input[name="cpf[]"]');
    cpfInput.addEventListener("input", () => {
        const digits = cpfInput.value.replace(/\D/g, "").slice(0, 11);
        cpfInput.value = maskCpf(digits);
    });

    // Responsável pela inclusão e Profissão do responsável: sempre MAIÚSCULO e sem acento
    bindUpperNoAccent(card.querySelector('input[name="name[]"]'));
    bindUpperNoAccent(card.querySelector('input[name="profession[]"]'));

    card.querySelector(".btn-remove-responsavel").addEventListener("click", () => {
        card.remove();
        renumberResponsaveisInclusao();
    });

    responsaveisInclusaoContainer.appendChild(fragment);
    renumberResponsaveisInclusao();

    // aplica a regra de "Existente" (Estado civil/Profissão) também aos cards recém-adicionados
    applyExistenteRuleToCard(card);
}

btnAddResponsavelInclusao.addEventListener("click", addResponsavelInclusaoCard);

// garante que o formulário sempre comece com ao menos um responsável pela inclusão
addResponsavelInclusaoCard();
