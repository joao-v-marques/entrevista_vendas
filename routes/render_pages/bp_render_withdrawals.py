from flask import Blueprint, render_template
from middlewares.jwt_middleware import token_required
from middlewares.permissions import role_required

bp_render_withdrawals = Blueprint("bp_render_withdrawals", __name__)

@bp_render_withdrawals.route("/desistencias")
@token_required
@role_required("administrator", "director", "sales_manager", "sales_employee", "audit_employee")
def render_desistencias():
    return render_template("withdrawals.html")
