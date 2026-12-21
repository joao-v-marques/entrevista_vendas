from flask import Blueprint, jsonify, request
from middlewares.jwt_middleware import token_required
from middlewares.permissions import role_required
from services.audit_return_reasons_services import AuditReturnReasonService
from utils.exceptions import ConflictError, NotFoundError, ValidationError


bp_audit_return_reasons = Blueprint("bp_audit_return_reasons", __name__)


@bp_audit_return_reasons.route("/audit-return-reasons", methods=["GET"])
@token_required
@role_required("administrator")
def get_all():
    try:
        return jsonify([audit_return_reason.to_dict() for audit_return_reason in AuditReturnReasonService.get_all()]), 200
    except Exception as e:
        return jsonify({"message": str(e)}), 500


# GET dos motivos ativos, para o select das pendências da devolução. Liberado para quem pode devolver uma ficha (os mesmos do confirm-audit)
@bp_audit_return_reasons.route("/audit-return-reasons/active", methods=["GET"])
@token_required
@role_required("administrator", "director", "audit_employee")
def get_active():
    try:
        return jsonify([audit_return_reason.to_dict() for audit_return_reason in AuditReturnReasonService.get_active()]), 200
    except Exception as e:
        return jsonify({"message": str(e)}), 500


@bp_audit_return_reasons.route("/audit-return-reasons/<int:audit_return_reason_id>", methods=["GET"])
@token_required
@role_required("administrator")
def get_by_id(audit_return_reason_id):
    try:
        return jsonify(AuditReturnReasonService.get_by_id(audit_return_reason_id).to_dict()), 200
    except NotFoundError as e:
        return jsonify({"message": str(e)}), 404
    except Exception as e:
        return jsonify({"message": str(e)}), 500


@bp_audit_return_reasons.route("/audit-return-reasons", methods=["POST"])
@token_required
@role_required("administrator")
def create():
    try:
        audit_return_reason = AuditReturnReasonService.create(request.get_json(silent=True))
        return jsonify(audit_return_reason.to_dict()), 201
    except ValidationError as e:
        return jsonify({"message": str(e)}), 400
    except ConflictError as e:
        return jsonify({"message": str(e)}), 409
    except Exception as e:
        return jsonify({"message": str(e)}), 500


@bp_audit_return_reasons.route("/audit-return-reasons/<int:audit_return_reason_id>", methods=["PUT"])
@token_required
@role_required("administrator")
def update(audit_return_reason_id):
    try:
        audit_return_reason = AuditReturnReasonService.update(audit_return_reason_id, request.get_json(silent=True))
        return jsonify(audit_return_reason.to_dict()), 200
    except ValidationError as e:
        return jsonify({"message": str(e)}), 400
    except NotFoundError as e:
        return jsonify({"message": str(e)}), 404
    except ConflictError as e:
        return jsonify({"message": str(e)}), 409
    except Exception as e:
        return jsonify({"message": str(e)}), 500


@bp_audit_return_reasons.route("/audit-return-reasons/<int:audit_return_reason_id>/deactivate", methods=["DELETE"])
@token_required
@role_required("administrator")
def deactivate(audit_return_reason_id):
    try:
        AuditReturnReasonService.deactivate(audit_return_reason_id)
        return jsonify({"message": "Motivo de devolução desativado com sucesso"}), 200
    except NotFoundError as e:
        return jsonify({"message": str(e)}), 404
    except Exception as e:
        return jsonify({"message": str(e)}), 500


@bp_audit_return_reasons.route("/audit-return-reasons/<int:audit_return_reason_id>/reactivate", methods=["PATCH"])
@token_required
@role_required("administrator")
def reactivate(audit_return_reason_id):
    try:
        AuditReturnReasonService.reactivate(audit_return_reason_id)
        return jsonify({"message": "Motivo de devolução reativado com sucesso"}), 200
    except NotFoundError as e:
        return jsonify({"message": str(e)}), 404
    except Exception as e:
        return jsonify({"message": str(e)}), 500
