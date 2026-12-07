-- O id é fixo (13) porque o código compara os status pelo id: a sequência pode ter pulado
-- números em algum ambiente, e aí o id gerado seria outro.
insert into form_status (id, name, description)
overriding system value
values (13, 'Aguardando Auditoria do Cadastro', 'Após pré-cadastro do formulário pelo backoffice, deve ser realizado uma auditoria para validar e garantir os dados inseridos no sistema principal (TOTVS).');

-- inserir com id explícito não avança a sequência; sem isso o próximo insert tentaria um id já usado
select setval(pg_get_serial_sequence('form_status', 'id'), (select max(id) from form_status));

-- Auditoria do cadastro (status 13 -> 6): quem confirmou e quando.
-- finalized_by/finalized_at (V11) continuam registrando quem concluiu o cadastro no Backoffice (status 5 -> 13).
-- Nullable: fichas finalizadas antes desta migration não passaram pela auditoria.
ALTER TABLE application_forms
ADD COLUMN audited_by INT,
ADD COLUMN audited_at TIMESTAMPTZ,
ADD CONSTRAINT fk_application_form_audited_by FOREIGN KEY (audited_by) REFERENCES users(id) ON DELETE RESTRICT;

-- Adicionado nova role para auditores na aplicação.
INSERT INTO roles (name, description)
VALUES ('audit_employee', 'Mesmo acesso do Backoffice à tela Vendas -> Formulários (fichas aguardando cadastro no Backoffice, aguardando auditoria do cadastro e finalizadas), incluindo concluir o cadastro, mais a permissão para confirmar a auditoria do cadastro.');
