from database.connect_db import get_db_connection
from models.application_form_models import ApplicationFormModel
from models.application_form_withdrawals import ApplicationFormWithdrawal, ApplicationFormWithdrawalModel
from models.withdrawal_reasons import WithdrawalReasonModel
from utils.exceptions import AppError, ConflictError, NotFoundError, ValidationError
from utils.validations import optional_text, to_id

# Status a partir dos quais o beneficiário pode desistir: todas as etapas em andamento, da aprovação financeira
# (1) até a auditoria do cadastro (13), incluindo a ficha devolvida pela auditoria para correção (15). No 13 e no
# 15 o cadastro já existe no TOTVS e precisa ser desfeito manualmente. A retomada volta para o status anterior,
# então uma ficha que desistiu no 15 volta para o 15 com a devolução ainda aberta.
# Finalizadas (6), reprovadas (7/9/11, que já têm o "encerrar negociação") e encerradas (8/10/12) ficam de fora.
WITHDRAWABLE_STATUS_IDS = (1, 2, 3, 4, 5, 13, 15)

STATUS_DESISTENCIA_BENEFICIARIO = 14

OBSERVATION_MAX_LENGTH = 2000


class ApplicationFormWithdrawalService:
    # Registra a desistência do beneficiário: grava o motivo, a etapa em que estava e quem registrou, e muda a
    # ficha para o status 14, tudo numa transação com a ficha travada para que ela não mude de status (ex.: uma
    # aprovação simultânea) entre a checagem e a desistência.
    def withdraw(application_form_id, registered_by, data):
        conn = None
        cursor = None
        try:
            if not isinstance(data, dict):
                raise ValidationError("Nenhum dado foi recebido para a desistência")

            registered_by = to_id(registered_by, "usuário que registrou a desistência")
            withdrawal_reason_id = to_id(data.get("withdrawal_reason_id"), "motivo da desistência")
            observations = optional_text(data.get("observations"), "observação", OBSERVATION_MAX_LENGTH)

            withdrawal_reason = WithdrawalReasonModel.get_by_id(withdrawal_reason_id)

            if not withdrawal_reason or not withdrawal_reason.is_active:
                raise ValidationError("O motivo da desistência informado não existe ou está desativado")

            conn, cursor = get_db_connection()

            application_form = ApplicationFormModel.lock_for_update(cursor, application_form_id)

            if not application_form:
                raise NotFoundError("Formulário não encontrado")

            if application_form["form_status_id"] not in WITHDRAWABLE_STATUS_IDS:
                raise ConflictError("Só é possível registrar a desistência de formulários em andamento")

            withdrawal = ApplicationFormWithdrawal(
                application_form_id=application_form_id,
                previous_form_status_id=application_form["form_status_id"],
                withdrawal_reason_id=withdrawal_reason_id,
                observations=observations,
                registered_by=registered_by,
            )

            ApplicationFormWithdrawalModel.insert(cursor, withdrawal)
            ApplicationFormModel.update_status_with_cursor(cursor, STATUS_DESISTENCIA_BENEFICIARIO, application_form_id)

            conn.commit()

            withdrawal.withdrawal_reason_name = withdrawal_reason.name

            return withdrawal
        except AppError:
            if conn:
                conn.rollback()
            raise
        except Exception as e:
            if conn:
                conn.rollback()
            raise Exception(str(e))
        finally:
            if cursor:
                cursor.close()
            if conn:
                conn.close()

    # Retoma uma ficha em desistência: marca a desistência ativa como retomada (quem, quando e observação
    # opcional) e devolve a ficha para o status em que estava quando o beneficiário desistiu. Mesma transação
    # com a ficha e a desistência travadas, para que duas retomadas simultâneas não passem as duas.
    # Retorna o id do status restaurado.
    def resume(application_form_id, reverted_by, data):
        conn = None
        cursor = None
        try:
            data = data if isinstance(data, dict) else {}

            reverted_by = to_id(reverted_by, "usuário que retomou o formulário")
            reversal_observation = optional_text(data.get("reversal_observation"), "observação", OBSERVATION_MAX_LENGTH)

            conn, cursor = get_db_connection()

            application_form = ApplicationFormModel.lock_for_update(cursor, application_form_id)

            if not application_form:
                raise NotFoundError("Formulário não encontrado")

            if application_form["form_status_id"] != STATUS_DESISTENCIA_BENEFICIARIO:
                raise ConflictError("Só é possível retomar formulários com desistência do beneficiário")

            active_withdrawal = ApplicationFormWithdrawalModel.lock_active_for_update(cursor, application_form_id)

            # ficha em 14 sem desistência ativa só acontece se o status foi alterado fora deste fluxo
            if not active_withdrawal:
                raise ConflictError("Não foi encontrado o registro da desistência deste formulário")

            previous_form_status_id = active_withdrawal["previous_form_status_id"]

            ApplicationFormWithdrawalModel.revert_with_cursor(cursor, active_withdrawal["id"], reverted_by, reversal_observation)
            ApplicationFormModel.update_status_with_cursor(cursor, previous_form_status_id, application_form_id)

            conn.commit()

            return previous_form_status_id
        except AppError:
            if conn:
                conn.rollback()
            raise
        except Exception as e:
            if conn:
                conn.rollback()
            raise Exception(str(e))
        finally:
            if cursor:
                cursor.close()
            if conn:
                conn.close()

    # GET do histórico de desistências de uma ficha
    def get_by_application_form_id(application_form_id):
        try:
            return ApplicationFormWithdrawalModel.get_by_application_form_id(application_form_id)
        except Exception as e:
            raise Exception(str(e))

    # GET de todas as desistências com os dados da ficha (tela de desistências). Com consultant_id, só as
    # das fichas lançadas pelo consultor; com previous_form_status_ids, só as que pararam numa dessas etapas
    def get_all(consultant_id=None, previous_form_status_ids=None):
        try:
            return ApplicationFormWithdrawalModel.get_all(consultant_id, previous_form_status_ids)
        except Exception as e:
            raise Exception(str(e))
