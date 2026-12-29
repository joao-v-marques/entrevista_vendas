import io

from flask import Blueprint, request, jsonify, send_file
from services.application_form_documents_services import ApplicationFormDocumentService
from services.application_form_services import ApplicationFormService
from utils.exceptions import ConflictError, ForbiddenError, NotFoundError, ValidationError
from utils.validations import to_id
from middlewares.jwt_middleware import token_required
from middlewares.permissions import role_required

bp_application_form_documents = Blueprint("bp_application_form_documents", __name__)

@bp_application_form_documents.route("/application-form-documents", methods=['GET'])
@token_required
@role_required("administrator", "director", "sales_manager")
def get_all():
    try:
        application_form_documents = ApplicationFormDocumentService.get_all()

        return jsonify([
            application_form_document.to_dict()
            for application_form_document in application_form_documents
        ]), 200
    except Exception as e:
        return jsonify({
            "message": str(e)
        }), 500

# GET que baixa, em um único .zip, todos os documentos anexados a um formulário
@bp_application_form_documents.route("/application-form-documents/<int:application_form_id>/download", methods=['GET'])
@token_required
@role_required("administrator", "director", "sales_manager", "finance_employee", "sales_employee", "backoffice_employee", "audit_employee", "pre_billing_employee")
def download_all(application_form_id):
    try:
        ApplicationFormService.check_access(application_form_id, request.user)

        # o financeiro e o faturamento pré não veem os anexos da entrevista e da gerência, a mesma regra do /details da ficha
        excluded_types = ()
        if request.user.get("role_name", "").lower() in ("finance_employee", "pre_billing_employee"):
            excluded_types = ("laudo_medico", "entrevista_assinada")

        zip_bytes, zip_filename = ApplicationFormDocumentService.build_documents_zip(application_form_id, excluded_types)

        return send_file(
            io.BytesIO(zip_bytes),
            mimetype="application/zip",
            as_attachment=True,
            download_name=zip_filename,
        )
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

# GET que devolve UM documento específico. Por padrão abre no navegador (inline), o que
# permite visualizar o laudo médico da reanálise; com ?download=true força o download.
@bp_application_form_documents.route("/application-form-documents/<int:document_id>/file", methods=['GET'])
@token_required
@role_required("administrator", "director", "sales_manager", "sales_employee", "backoffice_employee", "audit_employee", "pre_billing_employee")
def download_file(document_id):
    try:
        absolute_path, document = ApplicationFormDocumentService.get_document_file(document_id)

        ApplicationFormService.check_access(document.application_form_id, request.user)

        role_name = request.user.get("role_name", "").lower()

        # os anexos da entrevista e da gerência têm dados de saúde e ficam fora do acesso do faturamento pré
        if role_name == "pre_billing_employee" and document.document_type in ("laudo_medico", "entrevista_assinada"):
            raise ForbiddenError("Você não tem permissão para acessar este documento")

        # documento excluído só abre para quem gerencia os documentos e pode restaurá-lo
        if document.deleted_at and role_name not in ("administrator", "director", "sales_manager", "sales_employee"):
            raise NotFoundError("Documento não encontrado")

        # o tipo sai da extensão gravada: registros antigos guardam o que o navegador informou no envio
        response = send_file(
            absolute_path,
            mimetype=ApplicationFormDocumentService.get_content_type(document.stored_path),
            as_attachment=request.args.get("download") == "true",
            download_name=document.original_filename,
        )
        response.headers["X-Content-Type-Options"] = "nosniff"

        return response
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

# GET dos documentos excluídos de um formulário, com quem excluiu, quando e o motivo
@bp_application_form_documents.route("/application-form-documents/<int:application_form_id>/deleted", methods=['GET'])
@token_required
@role_required("administrator", "director", "sales_manager", "sales_employee")
def get_deleted(application_form_id):
    try:
        ApplicationFormService.check_access(application_form_id, request.user)

        documents = ApplicationFormDocumentService.get_deleted(application_form_id)

        return jsonify([document.to_dict() for document in documents]), 200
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

# POST de um ou mais documentos do mesmo tipo. Recebe multipart/form-data: application_form_id, anexed_docs,
# document_type (padrão "adesao"), proof_of_residence_validity (só no comprovante de residência) e
# reanalysis_request_id (opcional, só no laudo médico). Em todas as rotas de alteração o autor vem do token.
@bp_application_form_documents.route("/application-form-documents", methods=['POST'])
@token_required
@role_required("administrator", "director", "sales_manager", "sales_employee")
def create():
    try:
        application_form_id = to_id(request.form.get("application_form_id"), "formulário")

        ApplicationFormService.check_access(application_form_id, request.user)

        application_form_documents = ApplicationFormDocumentService.create(
            application_form_id,
            request.files.getlist("anexed_docs"),
            request.user.get("id"),
            document_type=request.form.get("document_type") or "adesao",
            proof_of_residence_validity=request.form.get("proof_of_residence_validity"),
            reanalysis_request_id=request.form.get("reanalysis_request_id"),
        )

        return jsonify([
            application_form_document.to_dict()
            for application_form_document in application_form_documents
        ]), 201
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

# PUT do nome, do tipo e do vínculo com a reanálise. Recebe JSON: original_filename, document_type,
# reanalysis_request_id e proof_of_residence_validity (só quando o tipo muda para comprovante de residência)
@bp_application_form_documents.route("/application-form-documents/<int:document_id>", methods=['PUT'])
@token_required
@role_required("administrator", "director", "sales_manager", "sales_employee")
def update(document_id):
    try:
        document = ApplicationFormDocumentService.get_by_id(document_id)

        ApplicationFormService.check_access(document.application_form_id, request.user)

        updated_document = ApplicationFormDocumentService.update(
            document_id, request.get_json(silent=True), request.user.get("id")
        )

        return jsonify(updated_document.to_dict()), 200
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

# POST que troca o arquivo de um documento; o anterior vai para os excluídos. Recebe multipart/form-data:
# document (um arquivo) e proof_of_residence_validity (só no comprovante de residência)
@bp_application_form_documents.route("/application-form-documents/<int:document_id>/replace", methods=['POST'])
@token_required
@role_required("administrator", "director", "sales_manager", "sales_employee")
def replace(document_id):
    try:
        document = ApplicationFormDocumentService.get_by_id(document_id)

        ApplicationFormService.check_access(document.application_form_id, request.user)

        new_document = ApplicationFormDocumentService.replace(
            document_id,
            request.files.getlist("document"),
            request.user.get("id"),
            proof_of_residence_validity=request.form.get("proof_of_residence_validity"),
        )

        return jsonify(new_document.to_dict()), 201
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

# DELETE reversível de um documento. Recebe JSON com deletion_reason (obrigatório)
@bp_application_form_documents.route("/application-form-documents/<int:document_id>", methods=['DELETE'])
@token_required
@role_required("administrator", "director", "sales_manager", "sales_employee")
def delete(document_id):
    try:
        document = ApplicationFormDocumentService.get_by_id(document_id)

        ApplicationFormService.check_access(document.application_form_id, request.user)

        data = request.get_json(silent=True) or {}

        ApplicationFormDocumentService.delete(document_id, data.get("deletion_reason"), request.user.get("id"))

        return jsonify({"message": "Documento excluído com sucesso"}), 200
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

# POST que desfaz a exclusão de um documento
@bp_application_form_documents.route("/application-form-documents/<int:document_id>/restore", methods=['POST'])
@token_required
@role_required("administrator", "director", "sales_manager", "sales_employee")
def restore(document_id):
    try:
        document = ApplicationFormDocumentService.get_by_id(document_id)

        ApplicationFormService.check_access(document.application_form_id, request.user)

        restored_document = ApplicationFormDocumentService.restore(document_id, request.user.get("id"))

        return jsonify(restored_document.to_dict()), 200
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
