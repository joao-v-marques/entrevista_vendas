from database.connect_db import get_db_connection


# Motivo de desistência do beneficiário. Os motivos são gerenciados pelo administrador: desativar tira a
# opção do select sem apagar o histórico das desistências que já usaram o motivo.
class WithdrawalReason:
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


class WithdrawalReasonModel:
    # GET de todos os motivos, ativos e inativos (tela de configurações)
    @staticmethod
    def get_all():
        conn = None
        cursor = None
        try:
            conn, cursor = get_db_connection()
            sql_query = """
                SELECT id, name, is_active, created_at
                FROM withdrawal_reasons
                ORDER BY name
            """
            cursor.execute(sql_query)

            withdrawal_reasons_data = cursor.fetchall()

            return [
                WithdrawalReason(**withdrawal_reason)
                for withdrawal_reason in withdrawal_reasons_data
            ]
        except Exception as e:
            raise Exception(str(e))
        finally:
            if cursor:
                cursor.close()
            if conn:
                conn.close()

    # GET só dos motivos ativos, usado para preencher o select no registro da desistência
    @staticmethod
    def get_active():
        conn = None
        cursor = None
        try:
            conn, cursor = get_db_connection()
            sql_query = """
                SELECT id, name, is_active, created_at
                FROM withdrawal_reasons
                WHERE is_active = TRUE
                ORDER BY name
            """
            cursor.execute(sql_query)

            withdrawal_reasons_data = cursor.fetchall()

            return [
                WithdrawalReason(**withdrawal_reason)
                for withdrawal_reason in withdrawal_reasons_data
            ]
        except Exception as e:
            raise Exception(str(e))
        finally:
            if cursor:
                cursor.close()
            if conn:
                conn.close()

    @staticmethod
    def get_by_id(withdrawal_reason_id):
        conn = None
        cursor = None
        try:
            conn, cursor = get_db_connection()
            sql_query = """
                SELECT id, name, is_active, created_at
                FROM withdrawal_reasons
                WHERE id = %s
            """
            values = (withdrawal_reason_id,)
            cursor.execute(sql_query, values)
            withdrawal_reason_data = cursor.fetchone()

            if not withdrawal_reason_data:
                return None

            return WithdrawalReason(**withdrawal_reason_data)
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
                FROM withdrawal_reasons
                WHERE name = %s
            """
            values = (name,)
            cursor.execute(sql_query, values)
            withdrawal_reason_data = cursor.fetchone()

            if not withdrawal_reason_data:
                return None

            return WithdrawalReason(**withdrawal_reason_data)
        except Exception as e:
            raise Exception(str(e))
        finally:
            if cursor:
                cursor.close()
            if conn:
                conn.close()

    @staticmethod
    def create(withdrawal_reason):
        conn = None
        cursor = None
        try:
            conn, cursor = get_db_connection()
            sql_query = """
                INSERT INTO withdrawal_reasons (name)
                VALUES (%s)
                RETURNING id, is_active, created_at
            """
            values = (withdrawal_reason.name,)
            cursor.execute(sql_query, values)
            created_data = cursor.fetchone()
            conn.commit()

            withdrawal_reason.id = created_data["id"]
            withdrawal_reason.is_active = created_data["is_active"]
            withdrawal_reason.created_at = created_data["created_at"]

            return withdrawal_reason
        except Exception as e:
            raise Exception(str(e))
        finally:
            if cursor:
                cursor.close()
            if conn:
                conn.close()

    @staticmethod
    def update(withdrawal_reason):
        conn = None
        cursor = None
        try:
            conn, cursor = get_db_connection()
            sql_query = """
                UPDATE withdrawal_reasons
                SET name = %s, is_active = %s
                WHERE id = %s
                RETURNING created_at
            """
            values = (withdrawal_reason.name, withdrawal_reason.is_active, withdrawal_reason.id)
            cursor.execute(sql_query, values)
            updated_data = cursor.fetchone()
            conn.commit()

            withdrawal_reason.created_at = updated_data["created_at"]

            return withdrawal_reason
        except Exception as e:
            raise Exception(str(e))
        finally:
            if cursor:
                cursor.close()
            if conn:
                conn.close()

    @staticmethod
    def deactivate(withdrawal_reason_id):
        conn = None
        cursor = None
        try:
            conn, cursor = get_db_connection()
            sql_query = """
                UPDATE withdrawal_reasons
                SET is_active = FALSE
                WHERE id = %s
            """
            values = (withdrawal_reason_id,)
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
    def reactivate(withdrawal_reason_id):
        conn = None
        cursor = None
        try:
            conn, cursor = get_db_connection()
            sql_query = """
                UPDATE withdrawal_reasons
                SET is_active = TRUE
                WHERE id = %s
            """
            values = (withdrawal_reason_id,)
            cursor.execute(sql_query, values)
            conn.commit()
        except Exception as e:
            raise Exception(str(e))
        finally:
            if cursor:
                cursor.close()
            if conn:
                conn.close()
