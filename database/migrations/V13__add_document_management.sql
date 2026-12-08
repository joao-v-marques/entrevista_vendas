-- Gestão de documentos da ficha (aba Documentos em /fichas): quem enviou, quem editou e a exclusão reversível.
-- Nullable: documentos enviados antes desta migration ficam sem o registro de quem enviou.
-- A exclusão não apaga o registro nem o arquivo: deleted_at preenchido tira o documento das listas, do .zip
-- e das demais telas, e voltar para null restaura.
ALTER TABLE application_form_documents
ADD COLUMN uploaded_by INT,
ADD COLUMN updated_by INT,
ADD COLUMN updated_at TIMESTAMPTZ,
ADD COLUMN deleted_by INT,
ADD COLUMN deleted_at TIMESTAMPTZ,
ADD COLUMN deletion_reason TEXT,
ADD CONSTRAINT fk_document_uploaded_by FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE RESTRICT,
ADD CONSTRAINT fk_document_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE RESTRICT,
ADD CONSTRAINT fk_document_deleted_by FOREIGN KEY (deleted_by) REFERENCES users(id) ON DELETE RESTRICT;

-- quase toda consulta busca os documentos ativos de uma ficha
CREATE INDEX idx_application_form_documents_active
ON application_form_documents (application_form_id)
WHERE deleted_at IS NULL;
