// Tipos de documento da ficha, na ordem em que aparecem na tela. Espelha o DOCUMENT_TYPES de
// services/application_form_documents_services.py: um tipo novo sem regra própria é uma linha aqui e outra lá.
// - label: nome do grupo na aba Documentos
// - tag: etiqueta do documento nas listas misturadas (a adesão é o padrão e não leva etiqueta)
// - required: exigido na criação da ficha; sem nenhum documento, o grupo aparece como pendente
export const DOCUMENT_TYPES = [
    {
        value: "adesao",
        label: "Documentos da adesão",
        hint: "RG, CNH, CPF e demais documentos do beneficiário.",
        extensions: [".pdf", ".jpg", ".jpeg", ".png"],
        multiple: true,
        required: true,
    },
    {
        value: "comprovante_residencia",
        label: "Comprovante de residência",
        tag: "Comprovante de residência",
        hint: "Conta ou correspondência dos últimos 3 meses.",
        extensions: [".pdf", ".jpg", ".jpeg", ".png"],
        multiple: false,
        required: true,
    },
    {
        value: "entrevista_assinada",
        label: "Entrevista assinada",
        tag: "Entrevista assinada",
        hint: "Documento da entrevista assinado pelo beneficiário, em PDF.",
        extensions: [".pdf"],
        multiple: false,
        required: false,
    },
    {
        value: "laudo_medico",
        label: "Laudos médicos",
        tag: "Laudo médico",
        hint: "Laudos e exames usados nas reanálises da gerência.",
        extensions: [".pdf", ".jpg", ".jpeg", ".png"],
        multiple: true,
        required: false,
    },
    {
        value: "outros",
        label: "Outros documentos",
        tag: "Outros",
        hint: "Anexos específicos deste cliente. Laudos e exames vão em Laudos médicos.",
        extensions: [".pdf", ".jpg", ".jpeg", ".png"],
        multiple: true,
        required: false,
    },
];

// mesmo limite do backend (MAX_TOTAL_SIZE_BYTES), somando os arquivos de um envio
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

// tipos desconhecidos (registros antigos) são tratados como documentos da adesão
export function getDocumentType(value) {
    return DOCUMENT_TYPES.find(type => type.value === value) || DOCUMENT_TYPES[0];
}

// "cnh.PDF" -> ".pdf"; sem extensão devolve ""
export function getFileExtension(filename) {
    const name = String(filename || "");
    const dotIndex = name.lastIndexOf(".");
    return dotIndex > 0 ? name.slice(dotIndex).toLowerCase() : "";
}

// Meses de referência aceitos para o comprovante de residência: o da data informada e os 2 anteriores,
// como em validate_proof_of_residence_validity no backend. Devolve [{ value: "2026-12", label: "dezembro de 2026" }, ...]
export function getAcceptedReferenceMonths(referenceDate = new Date()) {
    return [0, 1, 2].map(monthsAgo => {
        const month = new Date(referenceDate.getFullYear(), referenceDate.getMonth() - monthsAgo, 1);

        return {
            value: `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, "0")}`,
            label: month.toLocaleDateString("pt-BR", { month: "long", year: "numeric" }),
        };
    });
}
