// Faturamento Pré: última etapa da ficha, entre a auditoria do cadastro e a finalização (status 13 -> 16 -> 6).
// Não tem volta nem cancelamento, por isso o 16 fica fora de FORM_STAGES (utils/formStages.js).
export const PRE_BILLING_STATUS_ID = 16;

// espelha PRE_BILLING_OBSERVATION_MAX_LENGTH de services/application_form_services.py
export const PRE_BILLING_OBSERVATION_MAX_LENGTH = 2000;
