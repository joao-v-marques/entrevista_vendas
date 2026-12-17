-- Troca de Plano pode ser para um contrato existente ou para um novo contrato. Quando é para um
-- novo contrato, a ficha também leva o documento do contratante (CNPJ ou CAEPF), como no Novo Contrato.
-- Só vale para inclusion_type = 'Troca de Plano'; nos demais tipos fica sempre FALSE.
ALTER TABLE application_forms
ADD COLUMN is_new_contract BOOLEAN NOT NULL DEFAULT FALSE;
