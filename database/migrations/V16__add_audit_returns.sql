-- Devolução da ficha pela auditoria do cadastro (status 13 -> 15 -> 13).
-- Não é uma reprova como 7/9/11: não tem encerrar negociação nem reanálise. É um laço de correção, em que a
-- auditoria aponta o que precisa ser alterado ou adicionado e qual perfil deve corrigir, e a ficha volta para a
-- auditoria depois de corrigida. Uma ficha pode ser devolvida várias vezes e todo o histórico fica guardado.

-- O id é fixo (15) porque o código compara os status pelo id: a sequência pode ter pulado
-- números em algum ambiente, e aí o id gerado seria outro.
INSERT INTO form_status (id, name, description)
OVERRIDING SYSTEM VALUE
VALUES (15, 'Devolvido pela Auditoria', 'A auditoria do cadastro encontrou pendências e devolveu o formulário para correção, indicando o perfil responsável por cada pendência (Backoffice, consultor, diretoria, entrevista...). Depois de corrigido, o formulário é reenviado e volta para o status 13 (Aguardando Auditoria do Cadastro); é um laço de correção entre o 13 e o próprio 13, sem encerramento de negociação.');

-- inserir com id explícito não avança a sequência; sem isso o próximo insert tentaria um id já usado
SELECT setval(pg_get_serial_sequence('form_status', 'id'), (SELECT max(id) FROM form_status));

-- Tabela dos motivos (categorias) das pendências da devolução, tendo liberdade para adicionar e desativar opções.
-- Desativar tira a opção do select sem apagar o histórico das devoluções que já usaram o motivo.
CREATE TABLE audit_return_reasons (
    id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    name VARCHAR(255) NOT NULL UNIQUE,

    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Inserção inicial de motivos básicos
INSERT INTO audit_return_reasons (name)
VALUES
    ('Dados do titular divergentes'),
    ('Dados de dependente divergentes'),
    ('Plano/produto divergente'),
    ('Valor/desconto divergente'),
    ('Carência divergente'),
    ('Data de inclusão/vigência divergente'),
    ('Responsáveis pela inclusão divergentes'),
    ('Documento faltando ou ilegível'),
    ('Outro');

-- Tabela das devoluções. A resolução (reenvio para a auditoria) vale para a devolução inteira, não item a item:
-- quem reenviou, quando e a observação do que foi corrigido.
-- O reenvio não altera finalized_by/finalized_at (V11) nem audited_by/audited_at (V12) da ficha: finalized_by
-- continua indicando quem fez o cadastro original, e quem corrigiu fica registrado aqui em resolved_by.
CREATE TABLE application_form_audit_returns (
    id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    application_form_id INT NOT NULL, -- FK do application_forms
    general_observation TEXT, -- observação geral opcional, além das pendências itemizadas
    returned_by INT NOT NULL, -- FK users que define qual auditor devolveu a ficha
    returned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- resolução: nullable, preenchidos quando a ficha é corrigida e reenviada para a auditoria
    resolved_by INT,
    resolved_at TIMESTAMPTZ,
    resolution_observation TEXT,

    CONSTRAINT fk_audit_return_application_form FOREIGN KEY (application_form_id) REFERENCES application_forms(id) ON DELETE CASCADE,
    CONSTRAINT fk_audit_return_returned_by FOREIGN KEY (returned_by) REFERENCES users(id) ON DELETE RESTRICT,
    CONSTRAINT fk_audit_return_resolved_by FOREIGN KEY (resolved_by) REFERENCES users(id) ON DELETE RESTRICT,
    -- quem e quando andam juntos: uma devolução resolvida sempre tem os dois, uma aberta não tem nenhum
    CONSTRAINT ck_audit_return_resolved CHECK ((resolved_at IS NULL) = (resolved_by IS NULL))
);

CREATE INDEX idx_application_form_audit_returns_form ON application_form_audit_returns (application_form_id);

-- No máximo uma devolução aberta (não reenviada) por ficha: protege contra duas devoluções simultâneas
-- da mesma ficha mesmo que a checagem de status do backend falhe
CREATE UNIQUE INDEX uq_application_form_audit_returns_open ON application_form_audit_returns (application_form_id) WHERE resolved_at IS NULL;

-- Tabela das pendências da devolução: cada devolução tem um ou mais itens, cada um com a categoria (motivo),
-- o que precisa ser alterado ou adicionado e o perfil (role) responsável pela correção.
-- O responsável aponta para roles, e não para uma lista fixa, porque a correção pode caber a qualquer setor
-- (Backoffice, consultor, diretoria, entrevista...). É uma indicação de quem deve corrigir, não uma trava:
-- outros perfis com acesso à ficha também podem mexer e reenviar.
CREATE TABLE application_form_audit_return_items (
    id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    audit_return_id INT NOT NULL, -- FK de application_form_audit_returns
    audit_return_reason_id INT NOT NULL, -- FK de audit_return_reasons, puxa a categoria da pendência
    description TEXT NOT NULL,
    responsible_role_id INT NOT NULL, -- FK de roles, perfil responsável pela correção da pendência

    CONSTRAINT fk_audit_return_item_return FOREIGN KEY (audit_return_id) REFERENCES application_form_audit_returns(id) ON DELETE CASCADE,
    CONSTRAINT fk_audit_return_item_reason FOREIGN KEY (audit_return_reason_id) REFERENCES audit_return_reasons(id) ON DELETE RESTRICT,
    CONSTRAINT fk_audit_return_item_responsible_role FOREIGN KEY (responsible_role_id) REFERENCES roles(id) ON DELETE RESTRICT
);

CREATE INDEX idx_application_form_audit_return_items_return ON application_form_audit_return_items (audit_return_id);
