from flask import Blueprint, request, jsonify
from services.application_form_services import ApplicationFormService
from services.application_form_withdrawals_services import ApplicationFormWithdrawalService
from utils.exceptions import ConflictError, ForbiddenError, NotFoundError, ValidationError
from middlewares.jwt_middleware import token_required
from middlewares.permissions import role_required

bp_application_form_withdrawals = Blueprint("bp_application_form_withdrawals", __name__)

# POST para registrar a desistência do beneficiário (status 1/2/3/4/5/13/15 -> 14).
# Recebe JSON com withdrawal_reason_id e observations (opcional).
@bp_application_form_withdrawals.route("/application-forms/<int:application_form_id>/withdraw", methods=['POST'])
@token_required
@role_required("administrator", "director", "sales_manager", "sales_employee", "audit_employee")
def withdraw(application_form_id):
    try:
        data = request.get_json(silent=True) or {}

        ApplicationFormService.check_access(application_form_id, request.user)

        # quem registrou vem do token, não do corpo: é o registro de quem fez a etapa
        withdrawal = ApplicationFormWithdrawalService.withdraw(application_form_id, request.user.get("id"), data)

        return jsonify({
            "message": "Desistência do beneficiário registrada com sucesso",
            "withdrawal": withdrawal.to_dict(),
        }), 201
    except ValidationError as e:
        return jsonify({
            "message": str(e)
        }), 400
    except ForbiddenError as e:
        return jsonify({
            "message": str(e)
        }), 403
    except NotFoundError as e:
        return jsonify({
            "message": str(e)
        }), 404
    except ConflictError as e:
        return jsonify({
            "message": str(e)
        }), 409
    except Exception as e:
        return jsonify({
            "message": str(e)
        }), 500

# POST para retomar uma ficha em desistência (status 14 -> status em que estava ao desistir).
# Recebe JSON com reversal_observation (opcional).
@bp_application_form_withdrawals.route("/application-forms/<int:application_form_id>/resume", methods=['POST'])
@token_required
@role_required("administrator", "director", "sales_manager", "sales_employee", "audit_employee")
def resume(application_form_id):
    try:
        data = request.get_json(silent=True) or {}

        ApplicationFormService.check_access(application_form_id, request.user)

        # quem retomou vem do token, não do corpo: é o registro de quem fez a etapa
        form_status_id = ApplicationFormWithdrawalService.resume(application_form_id, request.user.get("id"), data)

        return jsonify({
            "message": "Formulário retomado com sucesso",
            "form_status_id": form_status_id,
        }), 200
    except ValidationError as e:
        return jsonify({
            "message": str(e)
        }), 400
    except ForbiddenError as e:
        return jsonify({
            "message": str(e)
        }), 403
    except NotFoundError as e:
        return jsonify({
            "message": str(e)
        }), 404
    except ConflictError as e:
        return jsonify({
            "message": str(e)
        }), 409
    except Exception as e:
        return jsonify({
            "message": str(e)
        }), 500

# GET do histórico de desistências e retomadas de uma ficha
@bp_application_form_withdrawals.route("/application-forms/<int:application_form_id>/withdrawals", methods=['GET'])
@token_required
@role_required("administrator", "director", "sales_manager", "sales_employee", "audit_employee")
def get_by_application_form_id(application_form_id):
    try:
        ApplicationFormService.check_access(application_form_id, request.user)

        withdrawals = ApplicationFormWithdrawalService.get_by_application_form_id(application_form_id)

        return jsonify([withdrawal.to_dict() for withdrawal in withdrawals]), 200
    except ForbiddenError as e:
        return jsonify({
            "message": str(e)
        }), 403
    except NotFoundError as e:
        return jsonify({
            "message": str(e)
        }), 404
    except Exception as e:
        return jsonify({
            "message": str(e)
        }), 500

# GET de todas as desistências (ativas e retomadas) com os dados da ficha, para a tela de desistências.
# Diretoria e administradores veem todas; vendas só as das fichas que lançou; a auditoria só as que pararam
# na auditoria (13) ou na correção pedida por ela (15)
@bp_application_form_withdrawals.route("/application-form-withdrawals", methods=['GET'])
@token_required
@role_required("administrator", "director", "sales_manager", "sales_employee", "audit_employee")
def get_all():
    try:
        role_name = request.user.get("role_name", "").lower()

        if role_name == "sales_employee":
            withdrawals = ApplicationFormWithdrawalService.get_all(consultant_id=request.user.get("id"))
        elif role_name == "audit_employee":
            withdrawals = ApplicationFormWithdrawalService.get_all(previous_form_status_ids=[13, 15])
        else:
            withdrawals = ApplicationFormWithdrawalService.get_all()

        return jsonify([withdrawal.to_dict() for withdrawal in withdrawals]), 200
    except Exception as e:
        return jsonify({
            "message": str(e)
        }), 500
