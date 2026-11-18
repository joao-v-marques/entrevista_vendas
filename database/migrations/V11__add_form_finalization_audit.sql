-- Auditoria da finalização no Backoffice (status 5 -> 6): quem finalizou e quando.
-- Nullable: fichas finalizadas antes desta migration ficam sem o registro.
ALTER TABLE application_forms
ADD COLUMN finalized_by INT,
ADD COLUMN finalized_at TIMESTAMPTZ,
ADD CONSTRAINT fk_application_form_finalized_by FOREIGN KEY (finalized_by) REFERENCES users(id) ON DELETE RESTRICT;
