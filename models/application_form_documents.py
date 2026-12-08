from database.connect_db import get_db_connection

# colunas lidas em todos os GETs, com o nome de quem enviou, editou e excluiu
DOCUMENT_SELECT = """
    SELECT
        d.id, d.original_filename, d.content_type, d.stored_path, d.size_bytes, d.uploaded_at,
        d.application_form_id, d.document_type, d.reanalysis_request_id,
        d.uploaded_by, up.name AS uploaded_by_name,
        d.updated_by, ed.name AS updated_by_name, d.updated_at,
        d.deleted_by, de.name AS deleted_by_name, d.deleted_at, d.deletion_reason
    FROM application_form_documents d
    LEFT JOIN users up ON up.id = d.uploaded_by
    LEFT JOIN users ed ON ed.id = d.updated_by
    LEFT JOIN users de ON de.id = d.deleted_by
"""

class ApplicationFormDocument:
    def __init__(self, original_filename, content_type, stored_path, size_bytes, application_form_id, uploaded_at=None, document_type='adesao', reanalysis_request_id=None, id=None, uploaded_by=None, uploaded_by_name=None, updated_by=None, updated_by_name=None, updated_at=None, deleted_by=None, deleted_by_name=None, deleted_at=None, deletion_reason=None):
        self.original_filename = original_filename
        self.content_type = content_type
        self.stored_path = stored_path
        self.size_bytes = size_bytes
        self.application_form_id = application_form_id
        self.uploaded_at = uploaded_at
        self.document_type = document_type
        self.reanalysis_request_id = reanalysis_request_id
        self.id = id
        self.uploaded_by = uploaded_by
        self.uploaded_by_name = uploaded_by_name
        self.updated_by = updated_by
        self.updated_by_name = updated_by_name
        self.updated_at = updated_at
        # deleted_at preenchido = documento excluído (exclusão reversível)
        self.deleted_by = deleted_by
        self.deleted_by_name = deleted_by_name
        self.deleted_at = deleted_at
        self.deletion_reason = deletion_reason

    def to_dict(self):
        return {
            "id": self.id,
            "original_filename": self.original_filename,
            "content_type": self.content_type,
            "stored_path": self.stored_path,
            "size_bytes": self.size_bytes,
            "uploaded_at": self.uploaded_at,
            "application_form_id": self.application_form_id,
            "document_type": self.document_type,
            "reanalysis_request_id": self.reanalysis_request_id,
            "uploaded_by": self.uploaded_by,
            "uploaded_by_name": self.uploaded_by_name,
            "updated_by": self.updated_by,
            "updated_by_name": self.updated_by_name,
            "updated_at": self.updated_at,
            "deleted_by": self.deleted_by,
            "deleted_by_name": self.deleted_by_name,
            "deleted_at": self.deleted_at,
            "deletion_reason": self.deletion_reason,
        }

class ApplicationFormDocumentModel:
    # GET de todos os documentos cadastrados no sistema, sem os excluídos
    @staticmethod
    def get_all():
        conn = None
        cursor = None
        try:
            conn, cursor = get_db_connection()

            sql_query = DOCUMENT_SELECT + """
                WHERE d.deleted_at IS NULL
            """

            cursor.execute(sql_query)
            application_form_documents_data = cursor.fetchall()

            application_form_documents = [
                ApplicationFormDocument(**application_form_document)
                for application_form_document in application_form_documents_data
            ]

            return application_form_documents
        except Exception as e:
            raise Exception(str(e))
        finally:
            if cursor:
                cursor.close()
            if conn:
                conn.close()

    # GET de todos os documentos anexados a um form específico, sem os excluídos
    @staticmethod
    def get_by_application_form_id(application_form_id):
        conn = None
        cursor = None
        try:
            conn, cursor = get_db_connection()

            sql_query = DOCUMENT_SELECT + """
                WHERE d.application_form_id = %s AND d.deleted_at IS NULL
                ORDER BY d.id
            """
            values = (application_form_id,)

            cursor.execute(sql_query, values)
            application_form_documents_data = cursor.fetchall()

            application_form_documents = [
                ApplicationFormDocument(**application_form_document)
                for application_form_document in application_form_documents_data
            ]

            return application_form_documents
        except Exception as e:
            raise Exception(str(e))
        finally:
            if cursor:
                cursor.close()
            if conn:
                conn.close()

    # GET dos documentos excluídos de um form, do mais recente para o mais antigo
    @staticmethod
    def get_deleted_by_application_form_id(application_form_id):
        conn = None
        cursor = None
        try:
            conn, cursor = get_db_connection()

            sql_query = DOCUMENT_SELECT + """
                WHERE d.application_form_id = %s AND d.deleted_at IS NOT NULL
                ORDER BY d.deleted_at DESC, d.id DESC
            """
            values = (application_form_id,)

            cursor.execute(sql_query, values)
            application_form_documents_data = cursor.fetchall()

            return [
                ApplicationFormDocument(**application_form_document)
                for application_form_document in application_form_documents_data
            ]
        except Exception as e:
            raise Exception(str(e))
        finally:
            if cursor:
                cursor.close()
            if conn:
                conn.close()

    # GET de um único documento pelo id. Devolve também os excluídos (deleted_at preenchido):
    # quem chama decide se o documento excluído pode ser usado
    @staticmethod
    def get_by_id(document_id):
        conn = None
        cursor = None
        try:
            conn, cursor = get_db_connection()

            return ApplicationFormDocumentModel.get_by_id_with_cursor(cursor, document_id)
        except Exception as e:
            raise Exception(str(e))
        finally:
            if cursor:
                cursor.close()
            if conn:
                conn.close()

    # Mesma consulta do get_by_id usando um cursor externo, para reler o documento
    # dentro da transação, depois que a ficha já está travada
    @staticmethod
    def get_by_id_with_cursor(cursor, document_id):
        sql_query = DOCUMENT_SELECT + """
            WHERE d.id = %s
        """
        values = (document_id,)

        cursor.execute(sql_query, values)
        application_form_document_data = cursor.fetchone()

        if not application_form_document_data:
            return None

        return ApplicationFormDocument(**application_form_document_data)

    # Executa apenas o INSERT usando um cursor externo, sem commit/close.
    # Permite que o cadastro participe de uma transação maior (cadastro atômico).
    @staticmethod
    def insert(cursor, document):
        sql_query = """
            INSERT INTO application_form_documents (
                original_filename, content_type, stored_path, size_bytes, uploaded_at, application_form_id, document_type, reanalysis_request_id, uploaded_by
            ) VALUES (
                %s, %s, %s, %s, %s, %s, %s, %s, %s
            )
            RETURNING id
        """
        values = (
            document.original_filename,
            document.content_type,
            document.stored_path,
            document.size_bytes,
            document.uploaded_at,
            document.application_form_id,
            document.document_type,
            document.reanalysis_request_id,
            document.uploaded_by,
        )

        cursor.execute(sql_query, values)
        document.id = cursor.fetchone()["id"]

        return document

    # UPDATE do nome, do tipo e do vínculo com a reanálise, usando um cursor externo, sem commit/close
    @staticmethod
    def update_with_cursor(cursor, document_id, original_filename, document_type, reanalysis_request_id, updated_by):
        sql_query = """
            UPDATE application_form_documents
            SET original_filename = %s, document_type = %s, reanalysis_request_id = %s, updated_by = %s, updated_at = NOW()
            WHERE id = %s
        """
        values = (original_filename, document_type, reanalysis_request_id, updated_by, document_id)

        cursor.execute(sql_query, values)

    # Exclusão reversível, usando um cursor externo, sem commit/close: o registro e o arquivo continuam existindo
    @staticmethod
    def soft_delete_with_cursor(cursor, document_id, deleted_by, deletion_reason):
        sql_query = """
            UPDATE application_form_documents
            SET deleted_by = %s, deleted_at = NOW(), deletion_reason = %s
            WHERE id = %s
        """
        values = (deleted_by, deletion_reason, document_id)

        cursor.execute(sql_query, values)

    # Desfaz a exclusão, usando um cursor externo, sem commit/close
    @staticmethod
    def restore_with_cursor(cursor, document_id, updated_by):
        sql_query = """
            UPDATE application_form_documents
            SET deleted_by = NULL, deleted_at = NULL, deletion_reason = NULL, updated_by = %s, updated_at = NOW()
            WHERE id = %s
        """
        values = (updated_by, document_id)

        cursor.execute(sql_query, values)

    # POST de um ou mais documentos anexados a um form
    @staticmethod
    def create(application_form_documents):
        conn = None
        cursor = None
        try:
            conn, cursor = get_db_connection()

            for document in application_form_documents:
                ApplicationFormDocumentModel.insert(cursor, document)

            conn.commit()

            return application_form_documents
        except Exception as e:
            raise Exception(str(e))
        finally:
            if cursor:
                cursor.close()
            if conn:
                conn.close()
