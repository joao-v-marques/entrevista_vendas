from models.audit_return_reasons import AuditReturnReason, AuditReturnReasonModel
from utils.exceptions import AppError, ConflictError, NotFoundError, ValidationError
from utils.validations import required_text, to_bool


# Mesmo tamanho da coluna audit_return_reasons.name (V16)
AUDIT_RETURN_REASON_NAME_MAX_LENGTH = 255


class AuditReturnReasonService:
    @staticmethod
    def get_all():
        return AuditReturnReasonModel.get_all()

    @staticmethod
    def get_active():
        return AuditReturnReasonModel.get_active()

    @staticmethod
    def get_by_id(audit_return_reason_id):
        try:
            audit_return_reason = AuditReturnReasonModel.get_by_id(audit_return_reason_id)
            if not audit_return_reason:
                raise NotFoundError("Nenhum motivo de devolução encontrado com o ID informado")
            return audit_return_reason
        except AppError:
            raise
        except Exception as e:
            raise Exception(str(e))

    @staticmethod
    def create(data):
        try:
            if not isinstance(data, dict):
                raise ValidationError("Nenhum dado foi recebido para o motivo de devolução")

            name = required_text(data.get("name"), "nome", AUDIT_RETURN_REASON_NAME_MAX_LENGTH)

            if AuditReturnReasonModel.get_by_name(name):
                raise ConflictError("Já existe um motivo de devolução cadastrado com esse nome")

            return AuditReturnReasonModel.create(AuditReturnReason(name=name))
        except AppError:
            raise
        except Exception as e:
            raise Exception(str(e))

    @staticmethod
    def update(audit_return_reason_id, data):
        try:
            existing_audit_return_reason = AuditReturnReasonModel.get_by_id(audit_return_reason_id)
            if not existing_audit_return_reason:
                raise NotFoundError("Nenhum motivo de devolução encontrado com o ID informado")

            if not isinstance(data, dict):
                raise ValidationError("Nenhum dado foi recebido para o motivo de devolução")

            name = required_text(data.get("name"), "nome", AUDIT_RETURN_REASON_NAME_MAX_LENGTH)
            is_active = to_bool(data.get("is_active", existing_audit_return_reason.is_active))
            audit_return_reason_with_name = AuditReturnReasonModel.get_by_name(name)

            if audit_return_reason_with_name and audit_return_reason_with_name.id != audit_return_reason_id:
                raise ConflictError("Já existe um motivo de devolução cadastrado com esse nome")

            audit_return_reason = AuditReturnReason(id=audit_return_reason_id, name=name, is_active=is_active)
            return AuditReturnReasonModel.update(audit_return_reason)
        except AppError:
            raise
        except Exception as e:
            raise Exception(str(e))

    @staticmethod
    def deactivate(audit_return_reason_id):
        try:
            audit_return_reason = AuditReturnReasonModel.get_by_id(audit_return_reason_id)
            if not audit_return_reason:
                raise NotFoundError("Nenhum motivo de devolução encontrado com o ID informado")

            AuditReturnReasonModel.deactivate(audit_return_reason_id)
        except AppError:
            raise
        except Exception as e:
            raise Exception(str(e))

    @staticmethod
    def reactivate(audit_return_reason_id):
        try:
            audit_return_reason = AuditReturnReasonModel.get_by_id(audit_return_reason_id)
            if not audit_return_reason:
                raise NotFoundError("Nenhum motivo de devolução encontrado com o ID informado")

            AuditReturnReasonModel.reactivate(audit_return_reason_id)
        except AppError:
            raise
        except Exception as e:
            raise Exception(str(e))
