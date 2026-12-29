-- Faturamento Pré: nova etapa entre a auditoria do cadastro e a finalização (status 13 -> 16 -> 6).
-- Não tem volta nem cancelamento: a ficha só chega aqui depois de auditada.
-- As fichas já finalizadas (6) continuam como estão; as que estão na auditoria (13) passam pela etapa nova.

-- O id é fixo (16) porque o código compara os status pelo id: a sequência pode ter pulado
-- números em algum ambiente, e aí o id gerado seria outro.
-- O nome precisa ser igual à chave usada em static/js/utils/statusPill.js, que define a cor da etiqueta.
INSERT INTO form_status (id, name, description)
OVERRIDING SYSTEM VALUE
VALUES (16, 'Aguardando Faturamento Pré', 'A auditoria do cadastro foi confirmada e o formulário aguarda a confirmação do Faturamento Pré para ser finalizado. A partir deste status o formulário não volta para etapas anteriores nem pode ser cancelado.');

-- inserir com id explícito não avança a sequência; sem isso o próximo insert tentaria um id já usado
SELECT setval(pg_get_serial_sequence('form_status', 'id'), (SELECT max(id) FROM form_status));

-- Confirmação do Faturamento Pré (status 16 -> 6): quem confirmou, quando e a observação opcional.
-- Nullable: fichas finalizadas antes desta migration não passaram pelo Faturamento Pré.
ALTER TABLE application_forms
ADD COLUMN pre_billed_by INT,
ADD COLUMN pre_billed_at TIMESTAMPTZ,
ADD COLUMN pre_billing_observation TEXT,
ADD CONSTRAINT fk_application_form_pre_billed_by FOREIGN KEY (pre_billed_by) REFERENCES users(id) ON DELETE RESTRICT,
-- quem e quando andam juntos: uma ficha confirmada sempre tem os dois, uma pendente não tem nenhum
ADD CONSTRAINT ck_application_form_pre_billed CHECK ((pre_billed_at IS NULL) = (pre_billed_by IS NULL));

-- Adicionado o cargo do Faturamento Pré: só enxerga a própria fila (16) e as finalizadas (6), sem os dados de
-- saúde da ficha (entrevista qualificada, parecer da gerência, laudo médico e entrevista assinada).
INSERT INTO roles (name, description)
VALUES ('pre_billing_employee', 'Acesso à tela Vendas -> Formulários, restrito às fichas aguardando faturamento pré (status 16) e finalizadas, sem os dados de saúde (entrevista, gerência e laudos). Possui permissão para confirmar o Faturamento Pré, que finaliza a ficha.');
