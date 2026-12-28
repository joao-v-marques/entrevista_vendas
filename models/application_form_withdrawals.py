from database.connect_db import get_db_connection


# Cancelamento da ficha. Uma ficha pode ter vários (é cancelada, retomada, cancelada de novo), mas só um
# ativo por vez: o ativo é o que ainda não foi retomado (reverted_at null), garantido por índice único na V15.
class ApplicationFormWithdrawal:
    def __init__(self, application_form_id, previous_form_status_id, withdrawal_reason_id, registered_by, observations=None, id=None, registered_at=None, reverted_by=None, reverted_at=None, reversal_observation=None, withdrawal_reason_name=None, previous_form_status_name=None, registered_by_name=None, reverted_by_name=None, **application_form_fields):
        self.application_form_id = application_form_id
        self.previous_form_status_id = previous_form_status_id
        self.withdrawal_reason_id = withdrawal_reason_id
        self.observations = observations
        self.registered_by = registered_by
        self.registered_at = registered_at
        self.reverted_by = reverted_by
        self.reverted_at = reverted_at
        self.reversal_observation = reversal_observation
        self.withdrawal_reason_name = withdrawal_reason_name
        self.previous_form_status_name = previous_form_status_name
        self.registered_by_name = registered_by_name
        self.reverted_by_name = reverted_by_name
        self.id = id
        # dados da ficha, preenchidos só pela listagem geral (get_all), que mostra o cancelamento junto
        # com o beneficiário e o status atual da ficha
        self.application_form = application_form_fields or None

    def to_dict(self):
        withdrawal = {
            "id": self.id,
            "application_form_id": self.application_form_id,
            "previous_form_status_id": self.previous_form_status_id,
            "previous_form_status_name": self.previous_form_status_name,
            "withdrawal_reason_id": self.withdrawal_reason_id,
            "withdrawal_reason_name": self.withdrawal_reason_name,
            "observations": self.observations,
            "registered_by": self.registered_by,
            "registered_by_name": self.registered_by_name,
            "registered_at": self.registered_at,
            "reverted_by": self.reverted_by,
            "reverted_by_name": self.reverted_by_name,
            "reverted_at": self.reverted_at,
            "reversal_observation": self.reversal_observation
        }

        if self.application_form:
            withdrawal["application_form"] = self.application_form

        return withdrawal


class ApplicationFormWithdrawalModel:
    # Executa apenas o INSERT usando um cursor externo, sem commit/close.
    # Permite que o registro participe da transação junto com a mudança de status para 14.
    @staticmethod
    def insert(cursor, withdrawal):
        sql_query = """
            INSERT INTO application_form_withdrawals (
                application_form_id,
                previous_form_status_id,
                withdrawal_reason_id,
                observations,
                registered_by
            ) VALUES (
                %s,
                %s,
                %s,
                %s,
                %s
            )
            RETURNING id, registered_at
        """
        values = (
            withdrawal.application_form_id,
            withdrawal.previous_form_status_id,
            withdrawal.withdrawal_reason_id,
            withdrawal.observations,
            withdrawal.registered_by,
        )

        cursor.execute(sql_query, values)
        created_withdrawal = cursor.fetchone()

        withdrawal.id = created_withdrawal["id"]
        withdrawal.registered_at = created_withdrawal["registered_at"]

        return withdrawal

    # SELECT ... FOR UPDATE do cancelamento ativo (não retomado) da ficha, usando um cursor externo.
    # Trava o registro até o fim da transação para que duas retomadas simultâneas não passem as duas.
    @staticmethod
    def lock_active_for_update(cursor, application_form_id):
        sql_query = """
            SELECT id, previous_form_status_id
            FROM application_form_withdrawals
            WHERE application_form_id = %s AND reverted_at IS NULL
            FOR UPDATE
        """
        values = (application_form_id,)

        cursor.execute(sql_query, values)

        return cursor.fetchone()

    # UPDATE que marca o cancelamento como retomado, usando um cursor externo, sem commit/close.
    # A data vem do now() do banco, nunca do cliente.
    @staticmethod
    def revert_with_cursor(cursor, withdrawal_id, reverted_by, reversal_observation):
        sql_query = """
            UPDATE application_form_withdrawals
            SET reverted_by = %s, reverted_at = now(), reversal_observation = %s
            WHERE id = %s
        """
        values = (reverted_by, reversal_observation, withdrawal_id)

        cursor.execute(sql_query, values)

        return True

    # GET do histórico de cancelamentos de uma ficha, com os nomes do motivo, da etapa em que foi cancelada e de
    # quem registrou/retomou, do mais recente para o mais antigo.
    @staticmethod
    def get_by_application_form_id(application_form_id):
        conn = None
        cursor = None
        try:
            conn, cursor = get_db_connection()

            sql_query = """
                SELECT
                    w.id,
                    w.application_form_id,
                    w.previous_form_status_id,
                    fs.name AS previous_form_status_name,
                    w.withdrawal_reason_id,
                    wr.name AS withdrawal_reason_name,
                    w.observations,
                    w.registered_by,
                    ru.name AS registered_by_name,
                    w.registered_at,
                    w.reverted_by,
                    vu.name AS reverted_by_name,
                    w.reverted_at,
                    w.reversal_observation
                FROM application_form_withdrawals w
                INNER JOIN form_status fs ON fs.id = w.previous_form_status_id
                INNER JOIN withdrawal_reasons wr ON wr.id = w.withdrawal_reason_id
                LEFT JOIN users ru ON ru.id = w.registered_by
                LEFT JOIN users vu ON vu.id = w.reverted_by
                WHERE w.application_form_id = %s
                ORDER BY w.registered_at DESC
            """
            values = (application_form_id,)

            cursor.execute(sql_query, values)
            withdrawals_data = cursor.fetchall()

            return [
                ApplicationFormWithdrawal(**withdrawal)
                for withdrawal in withdrawals_data
            ]
        except Exception as e:
            raise Exception(str(e))
        finally:
            if cursor:
                cursor.close()
            if conn:
                conn.close()

    # GET de todos os cancelamentos (ativos e retomados) com os dados da ficha, para a tela de cancelamentos.
    # consultant_id restringe às fichas lançadas pelo consultor (mesma regra de visibilidade do GET de fichas).
    # previous_form_status_ids restringe às que pararam numa dessas etapas.
    @staticmethod
    def get_all(consultant_id=None, previous_form_status_ids=None):
        conn = None
        cursor = None
        try:
            conn, cursor = get_db_connection()

            sql_query = """
                SELECT
                    w.id,
                    w.application_form_id,
                    w.previous_form_status_id,
                    pfs.name AS previous_form_status_name,
                    w.withdrawal_reason_id,
                    wr.name AS withdrawal_reason_name,
                    w.observations,
                    w.registered_by,
                    ru.name AS registered_by_name,
                    w.registered_at,
                    w.reverted_by,
                    vu.name AS reverted_by_name,
                    w.reverted_at,
                    w.reversal_observation,
                    af.beneficiary_name,
                    af.beneficiary_cpf,
                    af.beneficiary_type,
                    af.consultant_id,
                    cu.name AS consultant_name,
                    af.form_status_id,
                    fs.name AS form_status_name
                FROM application_form_withdrawals w
                INNER JOIN application_forms af ON af.id = w.application_form_id
                INNER JOIN form_status fs ON fs.id = af.form_status_id
                INNER JOIN form_status pfs ON pfs.id = w.previous_form_status_id
                INNER JOIN withdrawal_reasons wr ON wr.id = w.withdrawal_reason_id
                LEFT JOIN users cu ON cu.id = af.consultant_id
                LEFT JOIN users ru ON ru.id = w.registered_by
                LEFT JOIN users vu ON vu.id = w.reverted_by
                WHERE (%s::int IS NULL OR af.consultant_id = %s::int)
                    AND (%s::int[] IS NULL OR w.previous_form_status_id = ANY(%s::int[]))
                ORDER BY w.registered_at DESC
            """
            values = (consultant_id, consultant_id, previous_form_status_ids, previous_form_status_ids)

            cursor.execute(sql_query, values)
            withdrawals_data = cursor.fetchall()

            return [
                ApplicationFormWithdrawal(**withdrawal)
                for withdrawal in withdrawals_data
            ]
        except Exception as e:
            raise Exception(str(e))
        finally:
            if cursor:
                cursor.close()
            if conn:
                conn.close()
