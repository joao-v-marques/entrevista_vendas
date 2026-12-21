from database.connect_db import get_db_connection
from models.application_form_models import ApplicationFormModel
from models.application_form_audit_returns import ApplicationFormAuditReturn, ApplicationFormAuditReturnItem, ApplicationFormAuditReturnModel
from models.audit_return_reasons import AuditReturnReasonModel
from models.roles_models import RoleModel
from utils.exceptions import AppError, ConflictError, NotFoundError, ValidationError
from utils.validations import optional_text, required_text, to_id

STATUS_AGUARDANDO_AUDITORIA = 13
STATUS_DEVOLVIDO_AUDITORIA = 15

OBSERVATION_MAX_LENGTH = 2000

# Limite de pendências por devolução: evita payloads gigantes num registro que deveria ser uma lista curta
MAX_ITEMS = 20


class ApplicationFormAuditReturnService:
    # Devolve a ficha para correção: grava a devolução com as pendências (motivo, descrição e perfil responsável) e quem
    # devolveu, e muda a ficha de 13 para 15, tudo numa transação com a ficha travada para que ela não mude de
    # status (ex.: uma confirmação de auditoria simultânea) entre a checagem e a devolução.
    def return_for_correction(application_form_id, returned_by, data):
        conn = None
        cursor = None
        try:
            if not isinstance(data, dict):
                raise ValidationError("Nenhum dado foi recebido para a devolução")

            returned_by = to_id(returned_by, "usuário que devolveu o formulário")
            general_observation = optional_text(data.get("general_observation"), "observação geral", OBSERVATION_MAX_LENGTH)

            items_data = data.get("items")

            if not isinstance(items_data, list) or not items_data:
                raise ValidationError("Informe ao menos uma pendência para devolver o formulário")

            if len(items_data) > MAX_ITEMS:
                raise ValidationError(f"A devolução pode ter no máximo {MAX_ITEMS} pendências")

            items = []
            for position, item_data in enumerate(items_data, start=1):
                if not isinstance(item_data, dict):
                    raise ValidationError(f"A pendência {position} é inválida")

                audit_return_reason_id = to_id(item_data.get("audit_return_reason_id"), f"motivo da pendência {position}")
                description = required_text(item_data.get("description"), f"descrição da pendência {position}", OBSERVATION_MAX_LENGTH)
                responsible_role_id = to_id(item_data.get("responsible_role_id"), f"perfil responsável pela pendência {position}")

                items.append(ApplicationFormAuditReturnItem(
                    audit_return_reason_id=audit_return_reason_id,
                    description=description,
                    responsible_role_id=responsible_role_id,
                ))

            # os motivos e os perfis ativos são buscados uma vez só e servem para validar todos os itens e
            # preencher os nomes no retorno
            active_reasons = {
                audit_return_reason.id: audit_return_reason.name
                for audit_return_reason in AuditReturnReasonModel.get_active()
            }
            active_roles = {
                role.id: role
                for role in RoleModel.get_all()
                if role.is_active
            }

            for item in items:
                if item.audit_return_reason_id not in active_reasons:
                    raise ValidationError("Um dos motivos informados nas pendências não existe ou está desativado")

                if item.responsible_role_id not in active_roles:
                    raise ValidationError("Um dos perfis responsáveis informados nas pendências não existe ou está desativado")

            conn, cursor = get_db_connection()

            application_form = ApplicationFormModel.lock_for_update(cursor, application_form_id)

            if not application_form:
                raise NotFoundError("Formulário não encontrado")

            if application_form["form_status_id"] != STATUS_AGUARDANDO_AUDITORIA:
                raise ConflictError("Só é possível devolver formulários aguardando auditoria do cadastro")

            audit_return = ApplicationFormAuditReturn(
                application_form_id=application_form_id,
                general_observation=general_observation,
                returned_by=returned_by,
                items=items,
            )

            ApplicationFormAuditReturnModel.insert(cursor, audit_return)
            ApplicationFormAuditReturnModel.insert_items(cursor, audit_return.id, items)
            ApplicationFormModel.update_status_with_cursor(cursor, STATUS_DEVOLVIDO_AUDITORIA, application_form_id)

            conn.commit()

            for item in items:
                item.audit_return_reason_name = active_reasons[item.audit_return_reason_id]
                item.responsible_role_name = active_roles[item.responsible_role_id].name
                item.responsible_role_description = active_roles[item.responsible_role_id].description

            return audit_return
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

    # Reenvia para a auditoria uma ficha devolvida: marca a devolução aberta como resolvida (quem, quando e a
    # observação obrigatória do que foi corrigido) e volta a ficha de 15 para 13. Mesma transação com a ficha e a
    # devolução travadas, para que dois reenvios simultâneos não passem os dois.
    # Não altera finalized_by/finalized_at nem audited_by/audited_at: quem fez o cadastro original continua em
    # finalized_by, e quem corrigiu fica em resolved_by na devolução.
    def resubmit(application_form_id, resolved_by, data):
        conn = None
        cursor = None
        try:
            data = data if isinstance(data, dict) else {}

            resolved_by = to_id(resolved_by, "usuário que reenviou o formulário")
            resolution_observation = required_text(data.get("resolution_observation"), "observação da correção", OBSERVATION_MAX_LENGTH)

            conn, cursor = get_db_connection()

            application_form = ApplicationFormModel.lock_for_update(cursor, application_form_id)

            if not application_form:
                raise NotFoundError("Formulário não encontrado")

            if application_form["form_status_id"] != STATUS_DEVOLVIDO_AUDITORIA:
                raise ConflictError("Só é possível reenviar para a auditoria formulários devolvidos pela auditoria")

            open_audit_return = ApplicationFormAuditReturnModel.lock_open_for_update(cursor, application_form_id)

            # ficha em 15 sem devolução aberta só acontece se o status foi alterado fora deste fluxo
            if not open_audit_return:
                raise ConflictError("Não foi encontrado o registro da devolução deste formulário")

            ApplicationFormAuditReturnModel.resolve_with_cursor(cursor, open_audit_return["id"], resolved_by, resolution_observation)
            ApplicationFormModel.update_status_with_cursor(cursor, STATUS_AGUARDANDO_AUDITORIA, application_form_id)

            conn.commit()

            return True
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

    # GET do histórico de devoluções de uma ficha, com as pendências
    def get_by_application_form_id(application_form_id):
        try:
            return ApplicationFormAuditReturnModel.get_by_application_form_id(application_form_id)
        except Exception as e:
            raise Exception(str(e))

    # GET de todas as devoluções com as pendências e os dados da ficha. Com consultant_id, só as das fichas
    # lançadas pelo consultor
    def get_all(consultant_id=None):
        try:
            return ApplicationFormAuditReturnModel.get_all(consultant_id)
        except Exception as e:
            raise Exception(str(e))
