import io

from flask import Blueprint, request, jsonify, send_file
from services.application_form_documents_services import ApplicationFormDocumentService
from services.application_form_services import ApplicationFormService
from utils.exceptions import ForbiddenError, NotFoundError, ValidationError
from utils.validations import to_id
from middlewares.jwt_middleware import token_required
from middlewares.permissions import role_required

bp_application_form_documents = Blueprint("bp_application_form_documents", __name__)

@bp_application_form_documents.route("/application-form-documents", methods=['GET'])
@token_required
@role_required("administrator", "director")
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
@role_required("administrator", "director", "finance_employee", "sales_employee", "backoffice_employee", "audit_employee")
def download_all(application_form_id):
    try:
        ApplicationFormService.check_access(application_form_id, request.user)

        # o financeiro não vê os anexos da entrevista e da gerência, a mesma regra do /details da ficha
        excluded_types = ()
        if request.user.get("role_name", "").lower() == "finance_employee":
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
@role_required("administrator", "director", "sales_employee", "backoffice_employee", "audit_employee")
def download_file(document_id):
    try:
        absolute_path, document = ApplicationFormDocumentService.get_document_file(document_id)

        ApplicationFormService.check_access(document.application_form_id, request.user)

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

@bp_application_form_documents.route("/application-form-documents", methods=['POST'])
@token_required
@role_required("administrator", "director", "sales_employee")
def create():
    try:
        application_form_id = to_id(request.form.get("application_form_id"), "formulário")
        files = request.files.getlist("anexed_docs")

        ApplicationFormService.check_access(application_form_id, request.user)

        application_form_documents = ApplicationFormDocumentService.create(application_form_id, files)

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
    except Exception as e:
        return jsonify({
            "message": str(e)
        }), 500
