import jwt, os
from functools import wraps
from flask import request, jsonify, flash, redirect, url_for

# sessão vencida ou inválida: rotas de página (blueprints bp_render_*) vão para o login,
# senão o usuário recebe a resposta técnica na tela; os endpoints seguem com o JSON de 401
def unauthorized(message):
    blueprint = request.blueprint or ""

    if blueprint.startswith("bp_render"):
        flash("Sua sessão expirou. Entre novamente para continuar.")
        return redirect(url_for("bp_render_login.render_login"))

    return jsonify({
        "message": message
    }), 401


def token_required(f):

    @wraps(f)
    def decorated(*args, **kwargs):
        token = request.cookies.get("token")

        if not token:
            flash("Faça login para acessar essa página")
            return redirect(url_for("bp_render_login.render_login"))
        
        try:
            data = jwt.decode(
                token,
                os.getenv("SECRET_KEY"),
                algorithms=["HS256"]
            )

            request.user = data
        except jwt.ExpiredSignatureError:
            return unauthorized("Token expirado")
        except jwt.InvalidTokenError:
            return unauthorized("Token inválido")
        
        return f(*args, **kwargs)
    
    return decorated