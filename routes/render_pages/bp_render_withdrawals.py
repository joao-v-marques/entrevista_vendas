from flask import Blueprint, redirect, render_template, url_for
from middlewares.jwt_middleware import token_required
from middlewares.permissions import role_required

bp_render_withdrawals = Blueprint("bp_render_withdrawals", __name__)

@bp_render_withdrawals.route("/cancelamentos")
@token_required
@role_required("administrator", "director", "sales_manager", "sales_employee", "audit_employee")
def render_cancelamentos():
    return render_template("withdrawals.html")

# endereço antigo da tela, mantido para não quebrar favoritos; as permissões são conferidas no destino
@bp_render_withdrawals.route("/desistencias")
def redirect_desistencias():
    return redirect(url_for("bp_render_withdrawals.render_cancelamentos"))
