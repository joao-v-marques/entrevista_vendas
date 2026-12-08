import io
import os
import re
import zipfile
import unicodedata
from contextlib import contextmanager
from datetime import datetime
from werkzeug.utils import secure_filename
from database.connect_db import get_db_connection
from utils.exceptions import AppError, ConflictError, ForbiddenError, NotFoundError, ValidationError

from models.application_form_documents import ApplicationFormDocumentModel, ApplicationFormDocument
from models.application_form_interviews import ApplicationFormInterviewModel
from models.application_form_models import ApplicationFormModel
from models.application_form_reanalysis_request import ApplicationFormReanalysisRequestModel
from utils.validations import required_text, to_id

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UPLOAD_ROOT = os.path.join(PROJECT_ROOT, "upload_docs")

# extensões aceitas nos uploads, mesmo conjunto do accept do input de arquivos no front
ALLOWED_EXTENSIONS = (".pdf", ".jpg", ".jpeg", ".png")

# mesmo limite já comunicado ao usuário no front (static/js/new_form.js), agora garantido
# também no backend para quem chamar a API diretamente
MAX_TOTAL_SIZE_BYTES = 20 * 1024 * 1024

# comprovante de residência: mês de referência dentro dos últimos 3 meses, contando o atual,
# e nunca um mês futuro (mesma regra do front)
PROOF_OF_RESIDENCE_MAX_AGE_MONTHS = 3
PROOF_OF_RESIDENCE_DOCUMENT_TYPE = "comprovante_residencia"
SIGNED_INTERVIEW_DOCUMENT_TYPE = "entrevista_assinada"
MEDICAL_REPORT_DOCUMENT_TYPE = "laudo_medico"

# tipos aceitos na gestão de documentos (espelhados em static/js/utils/documentTypes.js).
# Um tipo novo sem regra própria só precisa de uma linha aqui e outra no front.
DOCUMENT_TYPES = {
    "adesao": {"extensions": ALLOWED_EXTENSIONS, "max_files": None},
    PROOF_OF_RESIDENCE_DOCUMENT_TYPE: {"extensions": ALLOWED_EXTENSIONS, "max_files": 1},
    SIGNED_INTERVIEW_DOCUMENT_TYPE: {"extensions": (".pdf",), "max_files": 1},
    MEDICAL_REPORT_DOCUMENT_TYPE: {"extensions": ALLOWED_EXTENSIONS, "max_files": None},
    # anexos específicos de um cliente, que não se encaixam nos demais tipos
    "outros": {"extensions": ALLOWED_EXTENSIONS, "max_files": None},
}

# o tipo do conteúdo sai da extensão já validada, nunca do que o navegador informou no envio:
# os arquivos são abertos dentro da página, e um "text/html" informado seria executado nela
CONTENT_TYPES = {
    ".pdf": "application/pdf",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
}

MAX_FILENAME_SIZE = 150
MAX_DELETION_REASON_SIZE = 300

class ApplicationFormDocumentService:
    # GET de todos os documentos cadastrados no sistema
    def get_all():
        try:
            application_form_documents = ApplicationFormDocumentModel.get_all()

            return application_form_documents
        except Exception as e:
            raise Exception(str(e))

    # Monta um .zip em memória com todos os documentos anexados a um form.
    # Retorna (zip_bytes, zip_filename) para o controller enviar como download.
    # - excluded_types: tipos que o usuário logado não pode ver e por isso ficam fora do arquivo
    def build_documents_zip(application_form_id, excluded_types=()):
        try:
            documents = [
                document
                for document in ApplicationFormDocumentModel.get_by_application_form_id(application_form_id)
                if document.document_type not in excluded_types
            ]

            if not documents:
                raise NotFoundError("Nenhum documento anexado foi encontrado para este formulário")

            zip_buffer = io.BytesIO()
            used_names = {}

            with zipfile.ZipFile(zip_buffer, "w", zipfile.ZIP_DEFLATED) as zip_file:
                for document in documents:
                    absolute_path = os.path.join(PROJECT_ROOT, document.stored_path)

                    # ignora silenciosamente registros cujo arquivo físico não existe mais
                    if not os.path.isfile(absolute_path):
                        continue

                    arcname = ApplicationFormDocumentService._build_unique_arcname(
                        document.original_filename, used_names
                    )
                    zip_file.write(absolute_path, arcname)

            if not zip_buffer.getbuffer().nbytes or not used_names:
                raise NotFoundError("Os arquivos deste formulário não foram encontrados no servidor")

            zip_buffer.seek(0)

            beneficiary_name = ApplicationFormModel.get_beneficiary_name(application_form_id)
            zip_filename = ApplicationFormDocumentService._build_zip_filename(beneficiary_name, application_form_id)

            return zip_buffer.getvalue(), zip_filename
        except AppError:
            raise
        except Exception as e:
            raise Exception(str(e))

    # Resolve o caminho absoluto de um único documento, para o download individual
    # (usado para abrir o laudo médico sem precisar baixar o zip com todos os anexos).
    # Retorna (caminho_absoluto, documento).
    @staticmethod
    def get_document_file(document_id):
        try:
            document = ApplicationFormDocumentModel.get_by_id(document_id)

            if not document:
                raise NotFoundError("Documento não encontrado")

            absolute_path = os.path.abspath(os.path.join(PROJECT_ROOT, document.stored_path))

            # trava de segurança: só servimos arquivos que estão dentro da pasta de uploads
            if not absolute_path.startswith(os.path.abspath(UPLOAD_ROOT)):
                raise ForbiddenError("Documento inválido")

            if not os.path.isfile(absolute_path):
                raise NotFoundError("O arquivo deste documento não foi encontrado no servidor")

            return absolute_path, document
        except AppError:
            raise
        except Exception as e:
            raise Exception(str(e))

    # garante que nomes de arquivos repetidos não sobrescrevam uns aos outros dentro do zip
    @staticmethod
    def _build_unique_arcname(original_filename, used_names):
        name = original_filename or "documento"
        base, extension = os.path.splitext(name)

        if name not in used_names:
            used_names[name] = 0
            return name

        used_names[name] += 1
        return f"{base}_{used_names[name]}{extension}"

    # monta o nome do arquivo zip: documentos_nome_do_beneficiario_id.zip
    @staticmethod
    def _build_zip_filename(beneficiary_name, application_form_id):
        normalized_name = unicodedata.normalize("NFKD", beneficiary_name or "sem_nome").encode("ascii", "ignore").decode("ascii")
        safe_name = re.sub(r"[^a-zA-Z0-9]+", "_", normalized_name).strip("_").lower()

        return f"documentos_{safe_name}_{application_form_id}.zip"

    # Valida os arquivos recebidos e devolve apenas os que realmente foram enviados.
    # O input de arquivos do front manda uma entrada vazia quando nada é selecionado, por isso
    # essas entradas são descartadas antes da validação (permite upload opcional).
    @staticmethod
    def validate_files(files, allowed_extensions=ALLOWED_EXTENSIONS, max_files=None, max_total_size_bytes=None):
        valid_files = [file for file in files if file and file.filename]

        if not valid_files:
            return []

        if max_files and len(valid_files) > max_files:
            raise ValidationError(f"É permitido anexar no máximo {max_files} arquivo(s) por envio")

        for file in valid_files:
            extension = os.path.splitext(file.filename)[1].lower()

            if extension not in allowed_extensions:
                raise ValidationError(
                    f"O arquivo '{file.filename}' não é permitido. Envie apenas arquivos {', '.join(allowed_extensions)}"
                )

        if max_total_size_bytes:
            total_size_bytes = 0
            for file in valid_files:
                file.stream.seek(0, os.SEEK_END)
                total_size_bytes += file.stream.tell()
                file.stream.seek(0)

            if total_size_bytes > max_total_size_bytes:
                total_mb = total_size_bytes / (1024 * 1024)
                max_mb = max_total_size_bytes / (1024 * 1024)
                raise ValidationError(
                    f"Os documentos somam {total_mb:.1f} MB e excedem o limite de {max_mb:.0f} MB. Reduza os arquivos e tente novamente."
                )

        return valid_files

    # Valida o mês/ano de referência do comprovante de residência ("AAAA-MM"):
    # - mês futuro é recusado, pois não existe comprovante de um mês que ainda não chegou;
    # - aceita o mês atual e os 2 anteriores (em dez/2026, aceita 10/2026, 11/2026 e 12/2026);
    # - mais antigo que isso é recusado.
    # A janela conta a partir de reference_date (padrão: hoje). Ao reclassificar um arquivo já anexado,
    # ela é a data do envio: o comprovante precisava valer quando chegou, não no dia da correção.
    @staticmethod
    def validate_proof_of_residence_validity(value, reference_date=None):
        match = re.fullmatch(r"(\d{4})-(0[1-9]|1[0-2])", (value or "").strip())

        if not match:
            raise ValidationError("Informe o mês/ano de referência do comprovante de residência")

        today = reference_date or datetime.now()
        current_index = today.year * 12 + today.month - 1
        months_ago = current_index - (int(match.group(1)) * 12 + int(match.group(2)) - 1)

        def month_label(index):
            return f"{index % 12 + 1:02d}/{index // 12}"

        if months_ago < 0:
            raise ValidationError(
                "O mês de referência do comprovante de residência não pode ser um mês futuro "
                f"(máximo {month_label(current_index)})."
            )

        if months_ago >= PROOF_OF_RESIDENCE_MAX_AGE_MONTHS:
            min_index = current_index - (PROOF_OF_RESIDENCE_MAX_AGE_MONTHS - 1)
            raise ValidationError(
                f"O comprovante de residência precisa ser dos últimos {PROOF_OF_RESIDENCE_MAX_AGE_MONTHS} meses "
                f"(mês de referência a partir de {month_label(min_index)})."
            )

    # Salva os arquivos em disco e devolve (documentos, caminhos_salvos), SEM gravar no banco.
    # Os caminhos salvos permitem desfazer os arquivos caso a transação do banco falhe.
    # - document_type: tipo de todos os documentos desta chamada, definido já na criação
    #   (nunca ajustado depois pela posição na lista). O padrão "adesao" é o mesmo do banco.
    # - uploaded_at: permite que duas chamadas do mesmo envio (ex.: documentos gerais e comprovante)
    #   usem a mesma pasta e o mesmo horário; sem ele, cada chamada usa o horário atual.
    # - uploaded_by: id de quem está enviando.
    # Se um arquivo falhar no meio, os já gravados por esta chamada são removidos antes de relançar
    # o erro, pois o chamador não chega a receber os caminhos para desfazer.
    @staticmethod
    def save_files(application_form_id, beneficiary_name, files, document_type="adesao", uploaded_at=None, uploaded_by=None):
        uploaded_at = uploaded_at or datetime.now()

        folder_name = ApplicationFormDocumentService._build_folder_name(beneficiary_name, application_form_id, uploaded_at)
        folder_path = os.path.join(UPLOAD_ROOT, folder_name)
        os.makedirs(folder_path, exist_ok=True)

        documents = []
        saved_paths = []
        try:
            for file in files:
                safe_filename = ApplicationFormDocumentService._build_safe_filename(file.filename)

                file.stream.seek(0, os.SEEK_END)
                size_bytes = file.stream.tell()
                file.stream.seek(0)

                # nome repetido na pasta ganha _1, _2... no disco; o original_filename (exibido na tela) não muda
                final_filename = ApplicationFormDocumentService._save_with_unique_name(file, folder_path, safe_filename)

                absolute_path = os.path.join(folder_path, final_filename)
                saved_paths.append(absolute_path)

                stored_path = os.path.join("upload_docs", folder_name, final_filename)

                documents.append(ApplicationFormDocument(
                    original_filename=file.filename,
                    content_type=ApplicationFormDocumentService.get_content_type(final_filename),
                    stored_path=stored_path,
                    size_bytes=size_bytes,
                    uploaded_at=uploaded_at,
                    application_form_id=application_form_id,
                    document_type=document_type,
                    uploaded_by=uploaded_by,
                ))
        except Exception:
            ApplicationFormDocumentService.delete_files(saved_paths)
            raise

        return documents, saved_paths

    @staticmethod
    def get_content_type(filename):
        extension = os.path.splitext(filename or "")[1].lower()

        return CONTENT_TYPES.get(extension, "application/octet-stream")

    # Nome seguro para gravar em disco. O secure_filename descarta caracteres não ASCII e pode
    # devolver um nome vazio ou sem extensão (ex.: "日本.pdf" -> "pdf"); nesses casos usa
    # "documento" + a extensão original, já validada em validate_files.
    @staticmethod
    def _build_safe_filename(original_filename):
        safe_filename = secure_filename(original_filename or "")
        original_extension = os.path.splitext(original_filename or "")[1].lower()

        if not safe_filename or os.path.splitext(safe_filename)[1].lower() != original_extension:
            return f"documento{original_extension}"

        return safe_filename

    # Grava o arquivo com um nome que ainda não existe na pasta: nome.ext, nome_1.ext, nome_2.ext...
    # O open em modo "xb" (criação exclusiva) reserva o nome de forma atômica, então também cobre
    # arquivos já existentes na pasta e envios simultâneos para a mesma pasta. Retorna o nome final.
    @staticmethod
    def _save_with_unique_name(file, folder_path, safe_filename):
        base, extension = os.path.splitext(safe_filename)
        counter = 0

        while True:
            final_filename = safe_filename if counter == 0 else f"{base}_{counter}{extension}"
            absolute_path = os.path.join(folder_path, final_filename)

            try:
                destination = open(absolute_path, "xb")
            except FileExistsError:
                counter += 1
                continue

            try:
                with destination:
                    file.save(destination)
            except Exception:
                # remove o arquivo parcial: ele ainda não está em saved_paths para ser desfeito depois
                if os.path.isfile(absolute_path):
                    os.remove(absolute_path)
                raise

            return final_filename

    # Remove do disco arquivos já salvos. Usado para desfazer o upload quando a
    # transação do banco falha (mantém disco e banco consistentes).
    @staticmethod
    def delete_files(saved_paths):
        for path in saved_paths:
            try:
                if os.path.isfile(path):
                    os.remove(path)
            except OSError:
                pass

    # ---------- Gestão de documentos (aba Documentos em /fichas) ----------

    # Abre a transação de uma alteração de documentos com a ficha travada, para que o status não mude no meio
    # e duas pessoas não alterem os mesmos documentos ao mesmo tempo. Confirma no fim do bloco e desfaz em erro.
    @staticmethod
    @contextmanager
    def _locked_form_transaction(application_form_id):
        conn = None
        cursor = None
        try:
            conn, cursor = get_db_connection()

            application_form = ApplicationFormModel.lock_for_update(cursor, application_form_id)

            if not application_form:
                raise NotFoundError("Ficha não encontrada")

            # 8/10/12. Negociação Encerrada. A ficha finalizada (6) continua aceitando documentos
            if application_form["form_status_id"] in (8, 10, 12):
                raise ConflictError("Não é possível alterar os documentos de fichas com negociação encerrada")

            yield cursor

            conn.commit()
        except Exception:
            if conn:
                conn.rollback()
            raise
        finally:
            if cursor:
                cursor.close()
            if conn:
                conn.close()

    # Busca um documento pelo id, inclusive excluído, para o controller conferir o acesso à ficha dele
    @staticmethod
    def get_by_id(document_id):
        document = ApplicationFormDocumentModel.get_by_id(document_id)

        if not document:
            raise NotFoundError("Documento não encontrado")

        return document

    # GET dos documentos excluídos de uma ficha
    @staticmethod
    def get_deleted(application_form_id):
        return ApplicationFormDocumentModel.get_deleted_by_application_form_id(application_form_id)

    # relê o documento com a ficha já travada: outra pessoa pode tê-lo excluído desde que a tela foi carregada
    @staticmethod
    def _get_active_document(cursor, document_id):
        document = ApplicationFormDocumentModel.get_by_id_with_cursor(cursor, document_id)

        if not document:
            raise NotFoundError("Documento não encontrado")

        if document.deleted_at:
            raise ConflictError("Este documento já foi excluído")

        return document

    @staticmethod
    def _validate_document_type(document_type):
        if document_type not in DOCUMENT_TYPES:
            raise ValidationError("O tipo de documento informado é inválido")

        return document_type

    # A extensão sozinha não garante nada: confere o começo do arquivo para barrar os renomeados.
    # O PDF aceita alguns bytes antes do cabeçalho, como fazem os próprios leitores.
    @staticmethod
    def _validate_file_content(file):
        extension = os.path.splitext(file.filename)[1].lower()

        file.stream.seek(0)
        header = file.stream.read(1024)
        file.stream.seek(0)

        if extension == ".pdf":
            is_valid = b"%PDF-" in header
        elif extension == ".png":
            is_valid = header.startswith(b"\x89PNG\r\n\x1a\n")
        else:
            is_valid = header.startswith(b"\xff\xd8\xff")

        if not is_valid:
            label = extension.lstrip(".").upper()
            raise ValidationError(f"O arquivo '{file.filename}' não é um {label} válido")

    # Valida os arquivos de um envio conforme o tipo do documento. Usado também pelo envio do
    # documento assinado em Entrevistas Realizadas (InterviewDocumentService).
    @staticmethod
    def validate_files_for_type(files, document_type):
        rules = DOCUMENT_TYPES[document_type]

        valid_files = ApplicationFormDocumentService.validate_files(
            files,
            allowed_extensions=rules["extensions"],
            max_files=rules["max_files"],
            max_total_size_bytes=MAX_TOTAL_SIZE_BYTES,
        )

        for file in valid_files:
            ApplicationFormDocumentService._validate_file_content(file)

        return valid_files

    # o documento assinado só existe depois que a entrevista foi analisada
    @staticmethod
    def validate_interview_reviewed(application_form_id):
        interview = ApplicationFormInterviewModel.get_by_application_form_id(application_form_id)

        if not interview or not interview.interview_reviewed_at:
            raise ConflictError("A entrevista desta ficha ainda não foi analisada")

    # Regras que dependem da ficha, aplicadas quando um documento passa a ser deste tipo
    @staticmethod
    def _validate_type_requirements(application_form_id, document_type, proof_of_residence_validity, reference_date=None):
        if document_type == PROOF_OF_RESIDENCE_DOCUMENT_TYPE:
            ApplicationFormDocumentService.validate_proof_of_residence_validity(proof_of_residence_validity, reference_date)

        if document_type == SIGNED_INTERVIEW_DOCUMENT_TYPE:
            ApplicationFormDocumentService.validate_interview_reviewed(application_form_id)

    # Só o laudo médico tem vínculo com a reanálise, e ele é opcional. A reanálise precisa ser da
    # própria ficha e da gerência: as do financeiro não recebem laudo.
    @staticmethod
    def _resolve_reanalysis_request_id(application_form_id, document_type, reanalysis_request_id):
        if document_type != MEDICAL_REPORT_DOCUMENT_TYPE or not reanalysis_request_id:
            return None

        reanalysis_request_id = to_id(reanalysis_request_id, "reanálise")
        reanalysis_requests = ApplicationFormReanalysisRequestModel.get_by_application_form_id(application_form_id)

        if not any(
            request.id == reanalysis_request_id and request.stage == "management"
            for request in reanalysis_requests
        ):
            raise ValidationError("A reanálise informada não pertence a esta ficha")

        return reanalysis_request_id

    # Monta o novo nome exibido. A extensão é sempre a atual: ela diz como o arquivo é aberto
    @staticmethod
    def _build_display_name(new_name, current_filename):
        extension = os.path.splitext(current_filename)[1]
        name = str(new_name or "").strip()

        if extension and name.lower().endswith(extension.lower()):
            name = name[:-len(extension)]

        name = required_text(name, "nome do documento", MAX_FILENAME_SIZE)

        # caracteres que não podem existir em nome de arquivo no Windows e quebrariam o .zip
        if re.search(r'[\\/:*?"<>|\x00-\x1f]', name):
            raise ValidationError('O nome do documento não pode conter os caracteres \\ / : * ? " < > |')

        return f"{name}{extension}"

    # POST de um ou mais documentos, todos do mesmo tipo
    @staticmethod
    def create(application_form_id, files, uploaded_by, document_type="adesao", proof_of_residence_validity=None, reanalysis_request_id=None):
        saved_paths = []
        try:
            application_form_id = to_id(application_form_id, "formulário")
            document_type = ApplicationFormDocumentService._validate_document_type(document_type)

            application_form = ApplicationFormModel.get_by_id(application_form_id)

            if not application_form:
                raise NotFoundError("Ficha não encontrada")

            valid_files = ApplicationFormDocumentService.validate_files_for_type(files, document_type)

            if not valid_files:
                raise ValidationError("É necessário anexar ao menos um documento")

            ApplicationFormDocumentService._validate_type_requirements(
                application_form_id, document_type, proof_of_residence_validity
            )
            reanalysis_request_id = ApplicationFormDocumentService._resolve_reanalysis_request_id(
                application_form_id, document_type, reanalysis_request_id
            )

            with ApplicationFormDocumentService._locked_form_transaction(application_form_id) as cursor:
                documents, saved_paths = ApplicationFormDocumentService.save_files(
                    application_form_id, application_form.beneficiary_name, valid_files,
                    document_type=document_type, uploaded_by=uploaded_by,
                )

                for document in documents:
                    document.reanalysis_request_id = reanalysis_request_id
                    ApplicationFormDocumentModel.insert(cursor, document)

            return documents
        except AppError:
            ApplicationFormDocumentService.delete_files(saved_paths)
            raise
        except Exception as e:
            ApplicationFormDocumentService.delete_files(saved_paths)
            raise Exception(str(e))

    # PUT do nome, do tipo e do vínculo com a reanálise. As exigências do tipo só são cobradas quando ele
    # muda, para que renomear um comprovante antigo não peça o mês de referência de novo.
    @staticmethod
    def update(document_id, data, updated_by):
        try:
            data = data or {}
            application_form_id = ApplicationFormDocumentService.get_by_id(document_id).application_form_id
            document_type = ApplicationFormDocumentService._validate_document_type(data.get("document_type"))

            with ApplicationFormDocumentService._locked_form_transaction(application_form_id) as cursor:
                document = ApplicationFormDocumentService._get_active_document(cursor, document_id)

                original_filename = ApplicationFormDocumentService._build_display_name(
                    data.get("original_filename"), document.original_filename
                )

                if document_type != document.document_type:
                    extension = os.path.splitext(document.stored_path)[1].lower()
                    allowed_extensions = DOCUMENT_TYPES[document_type]["extensions"]

                    if extension not in allowed_extensions:
                        raise ValidationError(f"Este tipo de documento aceita apenas arquivos {', '.join(allowed_extensions)}")

                    ApplicationFormDocumentService._validate_type_requirements(
                        application_form_id, document_type, data.get("proof_of_residence_validity"),
                        reference_date=document.uploaded_at,
                    )

                reanalysis_request_id = ApplicationFormDocumentService._resolve_reanalysis_request_id(
                    application_form_id, document_type, data.get("reanalysis_request_id")
                )

                ApplicationFormDocumentModel.update_with_cursor(
                    cursor, document_id, original_filename, document_type, reanalysis_request_id, updated_by
                )

            return ApplicationFormDocumentModel.get_by_id(document_id)
        except AppError:
            raise
        except Exception as e:
            raise Exception(str(e))

    # Troca o arquivo de um documento: o novo entra com o mesmo tipo e vínculo, e o antigo vai para os
    # excluídos, de onde pode ser restaurado. As duas coisas acontecem na mesma transação.
    @staticmethod
    def replace(document_id, files, replaced_by, proof_of_residence_validity=None):
        saved_paths = []
        try:
            current_document = ApplicationFormDocumentService.get_by_id(document_id)
            application_form_id = current_document.application_form_id
            application_form = ApplicationFormModel.get_by_id(application_form_id)

            with ApplicationFormDocumentService._locked_form_transaction(application_form_id) as cursor:
                # o tipo é lido com a ficha travada: ele decide quais regras valem para o arquivo novo
                document = ApplicationFormDocumentService._get_active_document(cursor, document_id)
                document_type = ApplicationFormDocumentService._validate_document_type(document.document_type)

                valid_files = ApplicationFormDocumentService.validate_files_for_type(files, document_type)

                if len(valid_files) != 1:
                    raise ValidationError("Envie um único arquivo para substituir o documento")

                ApplicationFormDocumentService._validate_type_requirements(
                    application_form_id, document_type, proof_of_residence_validity
                )

                new_documents, saved_paths = ApplicationFormDocumentService.save_files(
                    application_form_id, application_form.beneficiary_name, valid_files,
                    document_type=document_type, uploaded_by=replaced_by,
                )

                new_document = new_documents[0]
                new_document.reanalysis_request_id = document.reanalysis_request_id
                ApplicationFormDocumentModel.insert(cursor, new_document)

                ApplicationFormDocumentModel.soft_delete_with_cursor(
                    cursor, document_id, replaced_by, f'Substituído por "{new_document.original_filename}"'
                )

            return new_document
        except AppError:
            ApplicationFormDocumentService.delete_files(saved_paths)
            raise
        except Exception as e:
            ApplicationFormDocumentService.delete_files(saved_paths)
            raise Exception(str(e))

    # Exclusão reversível: o documento sai das listas e do .zip, mas o registro e o arquivo continuam guardados
    @staticmethod
    def delete(document_id, deletion_reason, deleted_by):
        try:
            application_form_id = ApplicationFormDocumentService.get_by_id(document_id).application_form_id
            deletion_reason = required_text(deletion_reason, "motivo da exclusão", MAX_DELETION_REASON_SIZE)

            with ApplicationFormDocumentService._locked_form_transaction(application_form_id) as cursor:
                ApplicationFormDocumentService._get_active_document(cursor, document_id)
                ApplicationFormDocumentModel.soft_delete_with_cursor(cursor, document_id, deleted_by, deletion_reason)

            return True
        except AppError:
            raise
        except Exception as e:
            raise Exception(str(e))

    # Desfaz a exclusão: o documento volta para a lista com o mesmo tipo e vínculo
    @staticmethod
    def restore(document_id, restored_by):
        try:
            application_form_id = ApplicationFormDocumentService.get_by_id(document_id).application_form_id

            with ApplicationFormDocumentService._locked_form_transaction(application_form_id) as cursor:
                document = ApplicationFormDocumentModel.get_by_id_with_cursor(cursor, document_id)

                if not document.deleted_at:
                    raise ConflictError("Este documento já foi restaurado")

                ApplicationFormDocumentModel.restore_with_cursor(cursor, document_id, restored_by)

            return ApplicationFormDocumentModel.get_by_id(document_id)
        except AppError:
            raise
        except Exception as e:
            raise Exception(str(e))

    # monta o nome da subpasta: nome_do_beneficiario_id_do_form_uploaded_at
    @staticmethod
    def _build_folder_name(beneficiary_name, application_form_id, uploaded_at):
        normalized_name = unicodedata.normalize("NFKD", beneficiary_name or "sem_nome").encode("ascii", "ignore").decode("ascii")
        safe_name = re.sub(r"[^a-zA-Z0-9]+", "_", normalized_name).strip("_").lower()
        timestamp = uploaded_at.strftime("%Y%m%d_%H%M%S")

        return f"{safe_name}_{application_form_id}_{timestamp}"
