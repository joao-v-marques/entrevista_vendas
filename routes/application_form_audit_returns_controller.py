from flask import Blueprint, request, jsonify
from services.application_form_services import ApplicationFormService
from services.application_form_audit_returns_services import ApplicationFormAuditReturnService
from utils.exceptions import ConflictError, ForbiddenError, NotFoundError, ValidationError
from middlewares.jwt_middleware import token_required
from middlewares.permissions import role_required

bp_application_form_audit_returns = Blueprint("bp_application_form_audit_returns", __name__)

# POST para devolver a ficha para correção (status 13 -> 15). Mesmos perfis do confirm-audit.
# Recebe JSON com general_observation (opcional) e items: [{ audit_return_reason_id, description, responsible_role_id }].
@bp_application_form_audit_returns.route("/application-forms/<int:application_form_id>/return-audit", methods=['POST'])
@token_required
@role_required("administrator", "director", "audit_employee")
def return_for_correction(application_form_id):
    try:
        data = request.get_json(silent=True) or {}

        ApplicationFormService.check_access(application_form_id, request.user)

        # quem devolveu vem do token, não do corpo: é o registro de quem fez a etapa
        audit_return = ApplicationFormAuditReturnService.return_for_correction(application_form_id, request.user.get("id"), data)

        return jsonify({
            "message": "Formulário devolvido para correção",
            "audit_return": audit_return.to_dict(),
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

# POST para reenviar para a auditoria uma ficha corrigida (status 15 -> 13).
# Recebe JSON com resolution_observation (obrigatória). O consultor só reenvia as fichas que lançou (check_access);
# não há trava pelo perfil responsável das pendências, que é só uma indicação de quem deve corrigir.
@bp_application_form_audit_returns.route("/application-forms/<int:application_form_id>/resubmit-audit", methods=['POST'])
@token_required
@role_required("administrator", "director", "sales_manager", "backoffice_employee", "audit_employee", "sales_employee")
def resubmit(application_form_id):
    try:
        data = request.get_json(silent=True) or {}

        ApplicationFormService.check_access(application_form_id, request.user)

        # quem reenviou vem do token, não do corpo: é o registro de quem fez a correção
        ApplicationFormAuditReturnService.resubmit(application_form_id, request.user.get("id"), data)

        return jsonify({
            "message": "Formulário reenviado para a auditoria",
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

# GET do histórico de devoluções e reenvios de uma ficha, com as pendências
@bp_application_form_audit_returns.route("/application-forms/<int:application_form_id>/audit-returns", methods=['GET'])
@token_required
@role_required("administrator", "director", "sales_manager", "sales_employee", "backoffice_employee", "audit_employee")
def get_by_application_form_id(application_form_id):
    try:
        ApplicationFormService.check_access(application_form_id, request.user)

        audit_returns = ApplicationFormAuditReturnService.get_by_application_form_id(application_form_id)

        return jsonify([audit_return.to_dict() for audit_return in audit_returns]), 200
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

# GET de todas as devoluções (abertas e resolvidas) com as pendências e os dados da ficha.
# Vendas vê só as das fichas que lançou; os demais perfis veem todas
@bp_application_form_audit_returns.route("/application-form-audit-returns", methods=['GET'])
@token_required
@role_required("administrator", "director", "sales_manager", "sales_employee", "backoffice_employee", "audit_employee")
def get_all():
    try:
        if request.user.get("role_name", "").lower() == "sales_employee":
            audit_returns = ApplicationFormAuditReturnService.get_all(consultant_id=request.user.get("id"))
        else:
            audit_returns = ApplicationFormAuditReturnService.get_all()

        return jsonify([audit_return.to_dict() for audit_return in audit_returns]), 200
    except Exception as e:
        return jsonify({
            "message": str(e)
        }), 500
