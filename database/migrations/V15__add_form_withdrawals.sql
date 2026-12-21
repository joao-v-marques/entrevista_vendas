-- Tabela dos motivos de desistência, tendo liberdade para adicionar e desativar opções
CREATE TABLE withdrawal_reasons (
    id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    name VARCHAR(255) NOT NULL UNIQUE,
    
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Inserção inicial de motivos básicos
INSERT INTO withdrawal_reasons (name)
VALUES
    ('Valor/preço do plano'),
    ('Optou por outra operadora'),
    ('Não quis fazer entrevista/perícia/exames'),
    ('Demora no processo'),
    ('Não precisa mais do plano'),
    ('Sem retorno do beneficiário'),
    ('Outro');

-- Tabela para registro de desistências, um formulário pode ter mais de uma desistência, pois pode ter reversão
CREATE TABLE application_form_withdrawals (
    id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    application_form_id INT NOT NULL, -- FK do application_forms
    previous_form_status_id INT NOT NULL, -- FK de form_status, identifica o último status em que foi realizado a desistência
    withdrawal_reason_id INT NOT NULL, -- FK de withdrawal_reasons, puxa o motivo do cancelamento
    observations TEXT,
    registered_by INT NOT NULL, -- FK users que define qual usuário realizou a desistência
    registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- reversão: nullable, preenchidos quando a ficha é retomada
    reverted_by INT,
    reverted_at TIMESTAMPTZ,
    reversal_observation TEXT,

    CONSTRAINT fk_withdrawal_application_form FOREIGN KEY (application_form_id) REFERENCES application_forms(id) ON DELETE CASCADE,
    CONSTRAINT fk_withdrawal_previous_status FOREIGN KEY (previous_form_status_id) REFERENCES form_status(id) ON DELETE RESTRICT,
    CONSTRAINT fk_withdrawal_reason FOREIGN KEY (withdrawal_reason_id) REFERENCES withdrawal_reasons(id) ON DELETE RESTRICT,
    CONSTRAINT fk_withdrawal_registered_by FOREIGN KEY (registered_by) REFERENCES users(id) ON DELETE RESTRICT,
    CONSTRAINT fk_withdrawal_reverted_by FOREIGN KEY (reverted_by) REFERENCES users(id) ON DELETE RESTRICT
);

CREATE INDEX idx_application_form_withdrawals_form ON application_form_withdrawals (application_form_id);

-- No máximo uma desistência ativa (não retomada) por ficha: protege contra duas desistências simultâneas
-- da mesma ficha mesmo que a checagem de status do backend falhe
CREATE UNIQUE INDEX uq_application_form_withdrawals_active ON application_form_withdrawals (application_form_id) WHERE reverted_at IS NULL;

-- Inserção do status de desistência na tabela de status do formulário
INSERT INTO form_status (id, name, description)
OVERRIDING SYSTEM VALUE
VALUES (14, 'Desistência do Beneficiário', 'Status para desistência por completo do formulário por parte do beneficiário, ainda com possibilidade de retomar o formulário.');

SELECT setval(pg_get_serial_sequence('form_status', 'id'), (SELECT max(id) FROM form_status));
