import json

from flask import Blueprint, request, jsonify
from services.application_form_services import ApplicationFormService
from services.inclusion_responsibles_services import InclusionResponsiblesService
from utils.exceptions import ConflictError, ForbiddenError, NotFoundError, ValidationError
from middlewares.jwt_middleware import token_required
from middlewares.permissions import role_required

bp_application_form = Blueprint("bp_application_form", __name__)

@bp_application_form.route("/application-forms", methods=['GET'])
@token_required
@role_required("administrator", "director", "sales_manager", "finance_employee", "sales_employee", "interview_employee", "backoffice_employee", "audit_employee", "pre_billing_employee")
def get_all():
    try:
        user_id = request.user.get("id")
        role_name = request.user.get("role_name", "").lower()

        # diretoria, gerente de vendas e administradores veem tudo, vendas só o que lançou, financeiro só o que
        # analisou por último, o backoffice as filas de cadastro (5) e de auditoria (13), as devolvidas
        # pela auditoria (15), as em faturamento pré (16) e os finalizados (6), a auditoria só a própria fila (13),
        # as devolvidas (15), as em faturamento pré (16), os finalizados (6) e as canceladas (14) que pararam no 13
        # ou no 15, o faturamento pré só a própria fila (16) e os finalizados (6), e a entrevista não acompanha
        # fichas (só aprova pela fila)
        if role_name in ("administrator", "director", "sales_manager"):
            application_forms = ApplicationFormService.get_all()
        elif role_name == "sales_employee":
            application_forms = ApplicationFormService.get_all(consultant_id=user_id)
        elif role_name == "finance_employee":
            application_forms = ApplicationFormService.get_all(financial_reviewer_id=user_id)
        elif role_name == "backoffice_employee":
            application_forms = (
                ApplicationFormService.get_by_status(5)
                + ApplicationFormService.get_by_status(13)
                + ApplicationFormService.get_by_status(15)
                + ApplicationFormService.get_by_status(16)
                + ApplicationFormService.get_by_status(6)
            )
        elif role_name == "audit_employee":
            application_forms = (
                ApplicationFormService.get_by_status(13)
                + ApplicationFormService.get_by_status(15)
                + ApplicationFormService.get_by_status(16)
                + ApplicationFormService.get_by_status(6)
                + ApplicationFormService.get_by_status(14, withdrawn_from_status_ids=[13, 15])
            )
        elif role_name == "pre_billing_employee":
            application_forms = (
                ApplicationFormService.get_by_status(16)
                + ApplicationFormService.get_by_status(6)
            )
        else:
            application_forms = []

        return jsonify([
            application_form.to_dict()
            for application_form in application_forms
        ]), 200
    except Exception as e:
        return jsonify({
            "message": str(e)
        }), 500

# GET de todos por status (USANDO QUERY PARAMS, VARIÁVEL É status_id)
@bp_application_form.route("/application-forms/status", methods=['GET'])
@token_required
@role_required("administrator", "director", "sales_manager", "finance_employee", "sales_employee", "interview_employee", "backoffice_employee", "audit_employee", "pre_billing_employee")
def get_by_status():
    try:
        status_id = request.args.get('status_id')

        if not status_id:
            raise ValidationError("ID do status é inválido, verifique e tente novamente")

        user_id = request.user.get("id")
        role_name = request.user.get("role_name", "").lower()

        # as filas de aprovação (1. financeiro, 3. entrevista) ficam inteiras para quem aprova;
        # fora delas vale a mesma regra de visibilidade do GET geral (backoffice e auditoria também
        # enxergam as devolvidas pela auditoria, 15)
        if role_name in ("administrator", "director", "sales_manager"):
            application_forms = ApplicationFormService.get_by_status(status_id)
        elif role_name == "sales_employee":
            application_forms = ApplicationFormService.get_by_status(status_id, consultant_id=user_id)
        elif role_name == "finance_employee" and status_id == "1":
            application_forms = ApplicationFormService.get_by_status(status_id)
        elif role_name == "finance_employee":
            application_forms = ApplicationFormService.get_by_status(status_id, financial_reviewer_id=user_id)
        elif role_name == "interview_employee" and status_id == "3":
            application_forms = ApplicationFormService.get_by_status(status_id)
        elif role_name == "backoffice_employee" and status_id in ("5", "13", "15", "16", "6"):
            application_forms = ApplicationFormService.get_by_status(status_id)
        elif role_name == "audit_employee" and status_id in ("13", "15", "16", "6"):
            application_forms = ApplicationFormService.get_by_status(status_id)
        elif role_name == "pre_billing_employee" and status_id in ("16", "6"):
            application_forms = ApplicationFormService.get_by_status(status_id)
        elif role_name == "audit_employee" and status_id == "14":
            application_forms = ApplicationFormService.get_by_status(status_id, withdrawn_from_status_ids=[13, 15])
        else:
            application_forms = []

        return jsonify([
            application_form.to_dict()
            for application_form in application_forms
        ])
    except ValidationError as e:
        return jsonify({
            "message": str(e)
        }), 400
    except Exception as e:
        return jsonify({
            "message": str(e)
        }), 500

# GET das fichas pendentes de aprovação da gerência (status 4), junto com a entrevista qualificada
@bp_application_form.route("/application-forms/management-pending", methods=['GET'])
@token_required
@role_required("administrator", "director", "sales_manager", "sales_employee")
def get_pending_management_approval():
    try:
        # vendas acompanha só as fichas que lançou; diretoria, gerente de vendas e administradores veem todas
        if request.user.get("role_name", "").lower() == "sales_employee":
            pending_forms = ApplicationFormService.get_pending_management_approval(request.user.get("id"))
        else:
            pending_forms = ApplicationFormService.get_pending_management_approval()

        return jsonify(pending_forms)
    except Exception as e:
        return jsonify({
            "message": str(e)
        }), 500


# GET agregado com TODOS os dados de um formulário (usado pela tela de visualização)
@bp_application_form.route("/application-forms/<int:application_form_id>/details", methods=['GET'])
@token_required
@role_required("administrator", "director", "sales_manager", "finance_employee", "sales_employee", "backoffice_employee", "audit_employee", "pre_billing_employee")
def get_full_details(application_form_id):
    try:
        ApplicationFormService.check_access(application_form_id, request.user)

        details = ApplicationFormService.get_full_details(application_form_id)

        # o financeiro e o faturamento pré não veem os dados de saúde: entrevista, gerência e os anexos delas ficam de fora
        role_name = request.user.get("role_name", "").lower()
        if role_name in ("finance_employee", "pre_billing_employee"):
            details["interview"] = None
            details["qualify_interview"] = None
            details["management"] = None
            details["reanalysis_requests"] = [
                reanalysis_request
                for reanalysis_request in details["reanalysis_requests"]
                if reanalysis_request["stage"] == "financial"
            ]
            details["documents"] = [
                document
                for document in details["documents"]
                if document["document_type"] not in ("laudo_medico", "entrevista_assinada")
            ]

        return jsonify(details), 200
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


# GET só dos responsáveis pela inclusão de um formulário (usado pelo modal de finalizar cadastro, auditoria
# e faturamento pré, que já tem os dados da ficha vindos da listagem e não precisa do /details inteiro)
@bp_application_form.route("/application-forms/<int:application_form_id>/responsibles", methods=['GET'])
@token_required
@role_required("administrator", "director", "sales_manager", "sales_employee", "backoffice_employee", "audit_employee", "pre_billing_employee")
def get_responsibles(application_form_id):
    try:
        ApplicationFormService.check_access(application_form_id, request.user)

        responsibles = InclusionResponsiblesService.get_by_application_form_id(application_form_id)

        return jsonify([responsible.to_dict() for responsible in responsibles]), 200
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


# POST ATÔMICO: cria o formulário, seus responsáveis pela inclusão e os documentos
# anexados em uma única transação, evitando o cadastro de um registro sem os demais
# obrigatórios. Recebe multipart/form-data: "form" (JSON), "responsibles" (JSON) e os arquivos.
@bp_application_form.route("/application-forms/complete", methods=['POST'])
@token_required
@role_required("administrator", "director", "sales_manager", "sales_employee")
def create_form_complete():
    try:
        form_data = json.loads(request.form.get("form") or "{}")
        responsibles_data = json.loads(request.form.get("responsibles") or "[]")
        files = request.files.getlist("anexed_docs")
        proof_of_residence_file = request.files.get("proof_of_residence")
        proof_of_residence_validity = request.form.get("proof_of_residence_validity")

        application_form, responsibles, documents = ApplicationFormService.create_complete(
            form_data, responsibles_data, files, proof_of_residence_file, proof_of_residence_validity
        )

        return jsonify({
            "form": application_form.to_dict(),
            "responsibles": [responsible.to_dict() for responsible in responsibles],
            "documents": [document.to_dict() for document in documents],
        }), 201
    except ValidationError as e:
        return jsonify({
            "message": str(e)
        }), 400
    except Exception as e:
        return jsonify({
            "message": str(e)
        }), 500

# PUT ATÔMICO: edita os dados editáveis do formulário e substitui os responsáveis pela inclusão.
# Recebe JSON: "form" (objeto) e "responsibles" (lista). Status, consultor, tipo de beneficiário
# e datas de controle não são alterados por aqui, mesmo que venham no corpo.
@bp_application_form.route("/application-forms/<int:application_form_id>", methods=['PUT'])
@token_required
@role_required("administrator", "director", "sales_manager")
def update_form_complete(application_form_id):
    try:
        data = request.get_json(silent=True) or {}

        application_form, responsibles = ApplicationFormService.update_complete(
            application_form_id, data.get("form"), data.get("responsibles")
        )

        return jsonify({
            "form": application_form.to_dict(),
            "responsibles": [responsible.to_dict() for responsible in responsibles],
        }), 200
    except ValidationError as e:
        return jsonify({
            "message": str(e)
        }), 400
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

# POST para solicitar reanálise financeira de uma ficha reprovada.
# Recebe JSON com requester_id e reanalysis_observation (opcional).
@bp_application_form.route("/application-forms/<int:application_form_id>/request-reanalysis", methods=['POST'])
@token_required
@role_required("administrator", "director", "sales_employee")
def request_reanalysis(application_form_id):
    try:
        data = request.get_json(silent=True) or {}

        ApplicationFormService.check_access(application_form_id, request.user)

        reanalysis_request = ApplicationFormService.request_reanalysis(
            application_form_id, data.get("requester_id"), data.get("reanalysis_observation")
        )

        return jsonify({
            "message": "Reanálise solicitada com sucesso",
            "reanalysis_request": reanalysis_request.to_dict(),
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

# POST para encerrar a negociação de uma ficha reprovada pelo financeiro
@bp_application_form.route("/application-forms/<int:application_form_id>/close-negotiation", methods=['POST'])
@token_required
@role_required("administrator", "director", "sales_employee")
def close_negotiation(application_form_id):
    try:
        ApplicationFormService.check_access(application_form_id, request.user)

        ApplicationFormService.close_negotiation(application_form_id)

        return jsonify({"message": "Negociação encerrada com sucesso"}), 200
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

# POST para concluir o cadastro no Backoffice (status 5 -> 13. Aguardando Auditoria do Cadastro)
@bp_application_form.route("/application-forms/<int:application_form_id>/finalize", methods=['POST'])
@token_required
@role_required("administrator", "director", "sales_employee", "backoffice_employee")
def finalize_registration(application_form_id):
    try:
        ApplicationFormService.check_access(application_form_id, request.user)

        # quem concluiu vem do token, não do corpo: é o registro de quem fez a etapa
        ApplicationFormService.finalize_registration(application_form_id, request.user.get("id"))

        return jsonify({"message": "Cadastro concluído e enviado para auditoria"}), 200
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

# POST para confirmar a auditoria do cadastro (status 13 -> 16. Aguardando Faturamento Pré)
@bp_application_form.route("/application-forms/<int:application_form_id>/confirm-audit", methods=['POST'])
@token_required
@role_required("administrator", "director", "audit_employee")
def confirm_audit(application_form_id):
    try:
        ApplicationFormService.check_access(application_form_id, request.user)

        # quem auditou vem do token, não do corpo: é o registro de quem fez a etapa
        ApplicationFormService.confirm_audit(application_form_id, request.user.get("id"))

        return jsonify({"message": "Auditoria confirmada e ficha enviada para o Faturamento Pré"}), 200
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

# POST para confirmar o Faturamento Pré (status 16 -> 6. Finalizado). Recebe JSON com observation (opcional)
@bp_application_form.route("/application-forms/<int:application_form_id>/confirm-pre-billing", methods=['POST'])
@token_required
@role_required("administrator", "director", "pre_billing_employee")
def confirm_pre_billing(application_form_id):
    try:
        data = request.get_json(silent=True) or {}

        ApplicationFormService.check_access(application_form_id, request.user)

        # quem confirmou vem do token, não do corpo: é o registro de quem fez a etapa
        ApplicationFormService.confirm_pre_billing(application_form_id, request.user.get("id"), data)

        return jsonify({"message": "Faturamento Pré confirmado e ficha finalizada com sucesso"}), 200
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
