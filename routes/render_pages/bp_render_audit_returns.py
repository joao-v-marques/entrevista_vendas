from flask import Blueprint, render_template
from middlewares.jwt_middleware import token_required
from middlewares.permissions import role_required

bp_render_audit_returns = Blueprint("bp_render_audit_returns", __name__)

# Tela das devoluções pela auditoria. Mesmos perfis do GET /application-form-audit-returns
@bp_render_audit_returns.route("/devolucoes")
@token_required
@role_required("administrator", "director", "sales_manager", "sales_employee", "backoffice_employee", "audit_employee")
def render_devolucoes():
    return render_template("audit_returns.html")
