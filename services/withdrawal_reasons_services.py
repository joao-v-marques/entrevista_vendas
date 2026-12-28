from models.withdrawal_reasons import WithdrawalReason, WithdrawalReasonModel
from utils.exceptions import AppError, ConflictError, NotFoundError, ValidationError
from utils.validations import required_text, to_bool


# Mesmo tamanho da coluna withdrawal_reasons.name (V15)
WITHDRAWAL_REASON_NAME_MAX_LENGTH = 255


class WithdrawalReasonService:
    @staticmethod
    def get_all():
        return WithdrawalReasonModel.get_all()

    @staticmethod
    def get_active():
        return WithdrawalReasonModel.get_active()

    @staticmethod
    def get_by_id(withdrawal_reason_id):
        try:
            withdrawal_reason = WithdrawalReasonModel.get_by_id(withdrawal_reason_id)
            if not withdrawal_reason:
                raise NotFoundError("Nenhum motivo de cancelamento encontrado com o ID informado")
            return withdrawal_reason
        except AppError:
            raise
        except Exception as e:
            raise Exception(str(e))

    @staticmethod
    def create(data):
        try:
            if not isinstance(data, dict):
                raise ValidationError("Nenhum dado foi recebido para o motivo de cancelamento")

            name = required_text(data.get("name"), "nome", WITHDRAWAL_REASON_NAME_MAX_LENGTH)

            if WithdrawalReasonModel.get_by_name(name):
                raise ConflictError("Já existe um motivo de cancelamento cadastrado com esse nome")

            return WithdrawalReasonModel.create(WithdrawalReason(name=name))
        except AppError:
            raise
        except Exception as e:
            raise Exception(str(e))

    @staticmethod
    def update(withdrawal_reason_id, data):
        try:
            existing_withdrawal_reason = WithdrawalReasonModel.get_by_id(withdrawal_reason_id)
            if not existing_withdrawal_reason:
                raise NotFoundError("Nenhum motivo de cancelamento encontrado com o ID informado")

            if not isinstance(data, dict):
                raise ValidationError("Nenhum dado foi recebido para o motivo de cancelamento")

            name = required_text(data.get("name"), "nome", WITHDRAWAL_REASON_NAME_MAX_LENGTH)
            is_active = to_bool(data.get("is_active", existing_withdrawal_reason.is_active))
            withdrawal_reason_with_name = WithdrawalReasonModel.get_by_name(name)

            if withdrawal_reason_with_name and withdrawal_reason_with_name.id != withdrawal_reason_id:
                raise ConflictError("Já existe um motivo de cancelamento cadastrado com esse nome")

            withdrawal_reason = WithdrawalReason(id=withdrawal_reason_id, name=name, is_active=is_active)
            return WithdrawalReasonModel.update(withdrawal_reason)
        except AppError:
            raise
        except Exception as e:
            raise Exception(str(e))

    @staticmethod
    def deactivate(withdrawal_reason_id):
        try:
            withdrawal_reason = WithdrawalReasonModel.get_by_id(withdrawal_reason_id)
            if not withdrawal_reason:
                raise NotFoundError("Nenhum motivo de cancelamento encontrado com o ID informado")

            WithdrawalReasonModel.deactivate(withdrawal_reason_id)
        except AppError:
            raise
        except Exception as e:
            raise Exception(str(e))

    @staticmethod
    def reactivate(withdrawal_reason_id):
        try:
            withdrawal_reason = WithdrawalReasonModel.get_by_id(withdrawal_reason_id)
            if not withdrawal_reason:
                raise NotFoundError("Nenhum motivo de cancelamento encontrado com o ID informado")

            WithdrawalReasonModel.reactivate(withdrawal_reason_id)
        except AppError:
            raise
        except Exception as e:
            raise Exception(str(e))
