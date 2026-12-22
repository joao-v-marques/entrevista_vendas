from flask import Blueprint, jsonify, request
from middlewares.jwt_middleware import token_required
from middlewares.permissions import role_required
from services.withdrawal_reasons_services import WithdrawalReasonService
from utils.exceptions import ConflictError, NotFoundError, ValidationError


bp_withdrawal_reasons = Blueprint("bp_withdrawal_reasons", __name__)


@bp_withdrawal_reasons.route("/withdrawal-reasons", methods=["GET"])
@token_required
@role_required("administrator")
def get_all():
    try:
        return jsonify([withdrawal_reason.to_dict() for withdrawal_reason in WithdrawalReasonService.get_all()]), 200
    except Exception as e:
        return jsonify({"message": str(e)}), 500


# GET dos motivos ativos, para o select do registro de desistência. Liberado para quem pode desistir de uma ficha
@bp_withdrawal_reasons.route("/withdrawal-reasons/active", methods=["GET"])
@token_required
@role_required("administrator", "director", "sales_manager", "sales_employee", "audit_employee")
def get_active():
    try:
        return jsonify([withdrawal_reason.to_dict() for withdrawal_reason in WithdrawalReasonService.get_active()]), 200
    except Exception as e:
        return jsonify({"message": str(e)}), 500


@bp_withdrawal_reasons.route("/withdrawal-reasons/<int:withdrawal_reason_id>", methods=["GET"])
@token_required
@role_required("administrator")
def get_by_id(withdrawal_reason_id):
    try:
        return jsonify(WithdrawalReasonService.get_by_id(withdrawal_reason_id).to_dict()), 200
    except NotFoundError as e:
        return jsonify({"message": str(e)}), 404
    except Exception as e:
        return jsonify({"message": str(e)}), 500


@bp_withdrawal_reasons.route("/withdrawal-reasons", methods=["POST"])
@token_required
@role_required("administrator")
def create():
    try:
        withdrawal_reason = WithdrawalReasonService.create(request.get_json(silent=True))
        return jsonify(withdrawal_reason.to_dict()), 201
    except ValidationError as e:
        return jsonify({"message": str(e)}), 400
    except ConflictError as e:
        return jsonify({"message": str(e)}), 409
    except Exception as e:
        return jsonify({"message": str(e)}), 500


@bp_withdrawal_reasons.route("/withdrawal-reasons/<int:withdrawal_reason_id>", methods=["PUT"])
@token_required
@role_required("administrator")
def update(withdrawal_reason_id):
    try:
        withdrawal_reason = WithdrawalReasonService.update(withdrawal_reason_id, request.get_json(silent=True))
        return jsonify(withdrawal_reason.to_dict()), 200
    except ValidationError as e:
        return jsonify({"message": str(e)}), 400
    except NotFoundError as e:
        return jsonify({"message": str(e)}), 404
    except ConflictError as e:
        return jsonify({"message": str(e)}), 409
    except Exception as e:
        return jsonify({"message": str(e)}), 500


@bp_withdrawal_reasons.route("/withdrawal-reasons/<int:withdrawal_reason_id>/deactivate", methods=["DELETE"])
@token_required
@role_required("administrator")
def deactivate(withdrawal_reason_id):
    try:
        WithdrawalReasonService.deactivate(withdrawal_reason_id)
        return jsonify({"message": "Motivo de desistência desativado com sucesso"}), 200
    except NotFoundError as e:
        return jsonify({"message": str(e)}), 404
    except Exception as e:
        return jsonify({"message": str(e)}), 500


@bp_withdrawal_reasons.route("/withdrawal-reasons/<int:withdrawal_reason_id>/reactivate", methods=["PATCH"])
@token_required
@role_required("administrator")
def reactivate(withdrawal_reason_id):
    try:
        WithdrawalReasonService.reactivate(withdrawal_reason_id)
        return jsonify({"message": "Motivo de desistência reativado com sucesso"}), 200
    except NotFoundError as e:
        return jsonify({"message": str(e)}), 404
    except Exception as e:
        return jsonify({"message": str(e)}), 500
