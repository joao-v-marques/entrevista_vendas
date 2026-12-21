from database.connect_db import get_db_connection


# Motivo (categoria) das pendências da devolução pela auditoria. Os motivos são gerenciados pelo administrador: desativar tira a
# opção do select sem apagar o histórico das devoluções que já usaram o motivo.
class AuditReturnReason:
    def __init__(self, name, is_active=True, id=None, created_at=None):
        self.name = name
        self.is_active = is_active
        self.created_at = created_at
        self.id = id

    def to_dict(self):
        return {
            "id": self.id,
            "name": self.name,
            "is_active": self.is_active,
            "created_at": self.created_at
        }


class AuditReturnReasonModel:
    # GET de todos os motivos, ativos e inativos (tela de configurações)
    @staticmethod
    def get_all():
        conn = None
        cursor = None
        try:
            conn, cursor = get_db_connection()
            sql_query = """
                SELECT id, name, is_active, created_at
                FROM audit_return_reasons
                ORDER BY name
            """
            cursor.execute(sql_query)

            audit_return_reasons_data = cursor.fetchall()

            return [
                AuditReturnReason(**audit_return_reason)
                for audit_return_reason in audit_return_reasons_data
            ]
        except Exception as e:
            raise Exception(str(e))
        finally:
            if cursor:
                cursor.close()
            if conn:
                conn.close()

    # GET só dos motivos ativos, usado para preencher o select no registro das pendências da devolução
    @staticmethod
    def get_active():
        conn = None
        cursor = None
        try:
            conn, cursor = get_db_connection()
            sql_query = """
                SELECT id, name, is_active, created_at
                FROM audit_return_reasons
                WHERE is_active = TRUE
                ORDER BY name
            """
            cursor.execute(sql_query)

            audit_return_reasons_data = cursor.fetchall()

            return [
                AuditReturnReason(**audit_return_reason)
                for audit_return_reason in audit_return_reasons_data
            ]
        except Exception as e:
            raise Exception(str(e))
        finally:
            if cursor:
                cursor.close()
            if conn:
                conn.close()

    @staticmethod
    def get_by_id(audit_return_reason_id):
        conn = None
        cursor = None
        try:
            conn, cursor = get_db_connection()
            sql_query = """
                SELECT id, name, is_active, created_at
                FROM audit_return_reasons
                WHERE id = %s
            """
            values = (audit_return_reason_id,)
            cursor.execute(sql_query, values)
            audit_return_reason_data = cursor.fetchone()

            if not audit_return_reason_data:
                return None

            return AuditReturnReason(**audit_return_reason_data)
        except Exception as e:
            raise Exception(str(e))
        finally:
            if cursor:
                cursor.close()
            if conn:
                conn.close()

    @staticmethod
    def get_by_name(name):
        conn = None
        cursor = None
        try:
            conn, cursor = get_db_connection()
            sql_query = """
                SELECT id, name, is_active, created_at
                FROM audit_return_reasons
                WHERE name = %s
            """
            values = (name,)
            cursor.execute(sql_query, values)
            audit_return_reason_data = cursor.fetchone()

            if not audit_return_reason_data:
                return None

            return AuditReturnReason(**audit_return_reason_data)
        except Exception as e:
            raise Exception(str(e))
        finally:
            if cursor:
                cursor.close()
            if conn:
                conn.close()

    @staticmethod
    def create(audit_return_reason):
        conn = None
        cursor = None
        try:
            conn, cursor = get_db_connection()
            sql_query = """
                INSERT INTO audit_return_reasons (name)
                VALUES (%s)
                RETURNING id, is_active, created_at
            """
            values = (audit_return_reason.name,)
            cursor.execute(sql_query, values)
            created_data = cursor.fetchone()
            conn.commit()

            audit_return_reason.id = created_data["id"]
            audit_return_reason.is_active = created_data["is_active"]
            audit_return_reason.created_at = created_data["created_at"]

            return audit_return_reason
        except Exception as e:
            raise Exception(str(e))
        finally:
            if cursor:
                cursor.close()
            if conn:
                conn.close()

    @staticmethod
    def update(audit_return_reason):
        conn = None
        cursor = None
        try:
            conn, cursor = get_db_connection()
            sql_query = """
                UPDATE audit_return_reasons
                SET name = %s, is_active = %s
                WHERE id = %s
                RETURNING created_at
            """
            values = (audit_return_reason.name, audit_return_reason.is_active, audit_return_reason.id)
            cursor.execute(sql_query, values)
            updated_data = cursor.fetchone()
            conn.commit()

            audit_return_reason.created_at = updated_data["created_at"]

            return audit_return_reason
        except Exception as e:
            raise Exception(str(e))
        finally:
            if cursor:
                cursor.close()
            if conn:
                conn.close()

    @staticmethod
    def deactivate(audit_return_reason_id):
        conn = None
        cursor = None
        try:
            conn, cursor = get_db_connection()
            sql_query = """
                UPDATE audit_return_reasons
                SET is_active = FALSE
                WHERE id = %s
            """
            values = (audit_return_reason_id,)
            cursor.execute(sql_query, values)
            conn.commit()
        except Exception as e:
            raise Exception(str(e))
        finally:
            if cursor:
                cursor.close()
            if conn:
                conn.close()

    @staticmethod
    def reactivate(audit_return_reason_id):
        conn = None
        cursor = None
        try:
            conn, cursor = get_db_connection()
            sql_query = """
                UPDATE audit_return_reasons
                SET is_active = TRUE
                WHERE id = %s
            """
            values = (audit_return_reason_id,)
            cursor.execute(sql_query, values)
            conn.commit()
        except Exception as e:
            raise Exception(str(e))
        finally:
            if cursor:
                cursor.close()
            if conn:
                conn.close()
