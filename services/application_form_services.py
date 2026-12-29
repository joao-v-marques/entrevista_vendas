from datetime import datetime
from database.connect_db import get_db_connection
from models.application_form_models import ApplicationFormModel, ApplicationForm
from models.inclusion_responsibles import InclusionResponsiblesModel, InclusionResponsibles
from models.application_forms_approvals import ApplicationFormApprovalModel
from models.application_form_interviews import ApplicationFormInterviewModel
from models.qualify_interview import QualifyInterviewModel
from models.application_form_management import ApplicationFormManagementModel
from models.application_form_documents import ApplicationFormDocumentModel
from models.application_form_reanalysis_request import ApplicationFormReanalysisRequestModel, ApplicationFormReanalysisRequest
from models.application_form_withdrawals import ApplicationFormWithdrawalModel
from models.application_form_audit_returns import ApplicationFormAuditReturnModel
from services.application_form_documents_services import (
    ApplicationFormDocumentService,
    MAX_TOTAL_SIZE_BYTES,
    PROOF_OF_RESIDENCE_DOCUMENT_TYPE,
)
from utils.exceptions import AppError, ConflictError, ForbiddenError, NotFoundError, ValidationError
from utils.validations import optional_text, to_id, to_bool, to_number

PRE_BILLING_OBSERVATION_MAX_LENGTH = 2000

class ApplicationFormService:
    # GET de todos cadastrados no sistema, opcionalmente filtrados pelo colaborador
    def get_all(consultant_id=None, financial_reviewer_id=None):
        try:
            application_forms = ApplicationFormModel.get_all(consultant_id, financial_reviewer_id)

            return application_forms
        except Exception as e:
            raise Exception(str(e))

    # Garante que o usuário logado pode acessar uma ficha específica: diretoria, gerente de vendas
    # (as rotas de aprovação, backoffice e auditoria barram o cargo) e administradores acessam todas, vendas só as que lançou, o financeiro só as que analisou por último e o
    # backoffice as aguardando cadastro (5), aguardando auditoria (13), devolvidas pela auditoria (15)
    # e finalizadas (6). A auditoria só acessa as aguardando auditoria (13), devolvidas (15) e
    # finalizadas (6): o 15 entra para os dois porque são eles que corrigem e acompanham a devolução.
    # A auditoria também acessa as canceladas (14) que pararam no 13 ou no 15, para poder retomá-las.
    # O faturamento pré só acessa a própria fila (16) e as finalizadas (6); o backoffice e a auditoria também
    # acessam o 16, para a ficha não sumir entre a auditoria e a finalização
    def check_access(application_form_id, user):
        try:
            role_name = (user.get("role_name") or "").lower()

            if role_name in ("administrator", "director", "sales_manager"):
                return True

            application_form = ApplicationFormModel.get_by_id(application_form_id)

            if not application_form:
                raise NotFoundError("Formulário não encontrado")

            if role_name == "sales_employee" and application_form.consultant_id == user.get("id"):
                return True

            if role_name == "backoffice_employee" and application_form.form_status_id in (5, 13, 15, 16, 6):
                return True

            if role_name == "audit_employee" and application_form.form_status_id in (13, 15, 16, 6):
                return True

            if role_name == "pre_billing_employee" and application_form.form_status_id in (16, 6):
                return True

            if role_name == "audit_employee" and application_form.form_status_id == 14:
                withdrawals = ApplicationFormWithdrawalModel.get_by_application_form_id(application_form_id)

                # só o cancelamento ativo conta: os já retomados não dizem onde a ficha está parada agora
                if any(
                    withdrawal.reverted_at is None and withdrawal.previous_form_status_id in (13, 15)
                    for withdrawal in withdrawals
                ):
                    return True

            if role_name == "finance_employee":
                if application_form.form_status_id == 1:
                    return True

                approval = ApplicationFormApprovalModel.get_by_application_form_id(application_form_id)

                if approval and approval.financial_reviewer_id == user.get("id"):
                    return True

            raise ForbiddenError("Você não tem permissão para acessar este formulário")
        except AppError:
            raise
        except Exception as e:
            raise Exception(str(e))

    # GET agregado com TODOS os dados de um formulário. Usado para a tela de visualização geral
    def get_full_details(application_form_id):
        try:
            application_form = ApplicationFormModel.get_by_id(application_form_id)

            if not application_form:
                raise NotFoundError("Formulário não encontrado")

            responsibles = InclusionResponsiblesModel.get_by_application_form_id(application_form_id)
            approval = ApplicationFormApprovalModel.get_by_application_form_id(application_form_id)
            interview = ApplicationFormInterviewModel.get_by_application_form_id(application_form_id)
            management = ApplicationFormManagementModel.get_by_application_form_id(application_form_id)
            reanalysis_requests = ApplicationFormReanalysisRequestModel.get_by_application_form_id(application_form_id)
            documents = ApplicationFormDocumentModel.get_by_application_form_id(application_form_id)
            withdrawals = ApplicationFormWithdrawalModel.get_by_application_form_id(application_form_id)
            audit_returns = ApplicationFormAuditReturnModel.get_by_application_form_id(application_form_id)

            # a entrevista qualificada pende da entrevista, não da ficha: só existe se a
            # entrevista já foi analisada (as duas são gravadas na mesma transação)
            qualify_interview = (
                QualifyInterviewModel.get_by_application_form_interview_id(interview.id)
                if interview else None
            )

            return {
                "form": application_form.to_dict(),
                "responsibles": [responsible.to_dict() for responsible in responsibles],
                "approval": approval.to_dict() if approval else None,
                "interview": interview.to_dict() if interview else None,
                "qualify_interview": qualify_interview.to_dict() if qualify_interview else None,
                "management": management.to_dict() if management else None,
                "reanalysis_requests": [
                    reanalysis_request.to_dict()
                    for reanalysis_request in reanalysis_requests
                ],
                "documents": [document.to_dict() for document in documents],
                "withdrawals": [withdrawal.to_dict() for withdrawal in withdrawals],
                "audit_returns": [audit_return.to_dict() for audit_return in audit_returns],
            }
        except AppError:
            raise
        except Exception as e:
            raise Exception(str(e))
    
    # GET por status, opcionalmente filtrados pelo colaborador ou, nas fichas canceladas (14), pela etapa
    # em que pararam (withdrawn_from_status_ids)
    def get_by_status(status_id, consultant_id=None, financial_reviewer_id=None, withdrawn_from_status_ids=None):
        try:
            application_forms = ApplicationFormModel.get_by_status(status_id, consultant_id, financial_reviewer_id, withdrawn_from_status_ids)

            return application_forms
        except Exception as e:
            raise Exception(str(e))

    # GET das fichas aguardando aprovação da gerência (status 4) juntamente com as entrevistas qualificadas
    def get_pending_management_approval(consultant_id=None):
        try:
            application_forms = ApplicationFormModel.get_by_status(4, consultant_id)

            qualify_by_form_id = QualifyInterviewModel.get_by_application_form_ids(
                [application_form.id for application_form in application_forms]
            )

            return [
                {
                    "form": application_form.to_dict(),
                    "qualify_interview": qualify_by_form_id.get(application_form.id),
                }
                for application_form in application_forms
            ]
        except Exception as e:
            raise Exception(str(e))

    # Monta e valida os campos EDITÁVEIS da ficha a partir dos dados recebidos.
    # Compartilhado entre o cadastro e a edição, para que uma regra nova de campo valha nos dois.
    # Status, consultor, tipo de beneficiário e datas de controle ficam de fora de propósito.
    @staticmethod
    def _build_form_fields(form_data):
        # discount_percentage é salvo como fração (ex: 10,50% -> 0.1050) em numeric(5, 4).
        # Só vale quando há desconto; sem desconto qualquer valor recebido é descartado.
        discount_percentage = None
        if to_bool(form_data.get("is_discount")):
            discount_percentage = to_number(form_data.get("discount_percentage"), "porcentagem de desconto")

            if discount_percentage <= 0 or discount_percentage > 99:
                raise ValidationError("A porcentagem de desconto precisa ser maior que 0 e no máximo 99")

            # numeric(5, 4) guarda a fração com 4 casas, ou seja, a porcentagem com 2
            if round(discount_percentage, 2) != discount_percentage:
                raise ValidationError("A porcentagem de desconto aceita no máximo 2 casas decimais")

            discount_percentage = round(discount_percentage / 100, 4)

        # validação para garantir que quando for troca de plano chegar a data do cancelamento do plano anterior
        if form_data.get("inclusion_type") == "Troca de Plano" and not form_data.get("previous_plan_cancellation_date"):
            raise ValidationError("Informe a data do cancelamento do plano anterior")

        cnpj = form_data.get("cnpj") or None
        caepf = form_data.get("caepf") or None

        # Troca de Plano pode ser para um contrato existente ou para um novo contrato; a marcação só vale nela
        is_new_contract = form_data.get("inclusion_type") == "Troca de Plano" and to_bool(form_data.get("is_new_contract"))

        # Novo Contrato (ou Troca de Plano para novo contrato) aceita no máximo um documento do
        # contratante: CNPJ ou CAEPF (o CNPJ é opcional)
        if form_data.get("inclusion_type") == "Novo Contrato" or is_new_contract:
            if cnpj and caepf:
                raise ValidationError("Informe apenas o CNPJ ou o CAEPF, não os dois")
        else:
            cnpj = caepf = None

        return {
            "inclusion_type": form_data.get("inclusion_type"),
            "cnpj": cnpj,
            "caepf": caepf,
            "is_new_contract": is_new_contract,
            "previous_plan": form_data.get("previous_plan"),
            "previous_plan_cancellation_date": form_data.get("previous_plan_cancellation_date") or None,
            "inclusion_date": form_data.get("inclusion_date"),
            "contract_type": form_data.get("contract_type"),
            "plan_type": form_data.get("plan_type"),
            "model_proposal": form_data.get("model_proposal") or None,
            "expiration_month": form_data.get("expiration_month"),
            "is_pa_digital": form_data.get("is_pa_digital"),
            "is_aeromedic": form_data.get("is_aeromedic"),
            "is_discount": form_data.get("is_discount"),
            "discount_percentage": discount_percentage,
            "discount_observation": form_data.get("discount_observation"),
            "beneficiary_name": form_data.get("beneficiary_name"),
            "beneficiary_cpf": form_data.get("beneficiary_cpf"),
            "beneficiary_birth_date": form_data.get("beneficiary_birth_date"),
            "beneficiary_phone": form_data.get("beneficiary_phone"),
            "beneficiary_email": form_data.get("beneficiary_email"),
            "beneficiary_marital_state": form_data.get("beneficiary_marital_state"),
            "billing_email": form_data.get("billing_email"),
            "secondary_beneficiary_primary_name": form_data.get("secondary_beneficiary_primary_name"),
            "secondary_beneficiary_kinship": form_data.get("secondary_beneficiary_kinship"),
            "is_portability": form_data.get("is_portability"),
            "portability_accepted": form_data.get("portability_accepted"),
            "portability_accepted_date": form_data.get("portability_accepted_date"),
            "portability_observation": form_data.get("portability_observation") or None,
            "grace_option": form_data.get("grace_option"),
            "especial_observations": form_data.get("especial_observations") or None,
        }

    # Monta os responsáveis pela inclusão a partir dos dados recebidos (cadastro e edição)
    @staticmethod
    def _build_responsibles(responsibles_data, application_form_id=None):
        return [
            InclusionResponsibles(
                name=responsible.get("name"),
                cpf=responsible.get("cpf"),
                marital_state=responsible.get("marital_state"),
                profession=responsible.get("profession"),
                application_form_id=application_form_id,
            )
            for responsible in responsibles_data
        ]

    # POST ATÔMICO: cria o formulário, seus responsáveis pela inclusão e os documentos
    # anexados numa única transação (tudo ou nada). Os arquivos são gravados em disco e,
    # se qualquer insert falhar, é feito rollback do banco E os arquivos salvos são removidos,
    # evitando o cadastro de um registro sem os demais obrigatórios.
    def create_complete(form_data, responsibles_data, files, proof_of_residence_file=None, proof_of_residence_validity=None):
        conn = None
        cursor = None
        saved_paths = []
        try:
            responsibles_data = responsibles_data or []

            if not responsibles_data:
                raise ValidationError("É necessário informar ao menos um responsável pela inclusão")

            # documentos gerais: ao menos um, só extensões permitidas
            files = ApplicationFormDocumentService.validate_files(files or [])
            if not files:
                raise ValidationError("É necessário anexar ao menos um documento")

            # comprovante de residência: obrigatório, um único arquivo, mês de referência dos últimos 3 meses
            proof_of_residence_files = ApplicationFormDocumentService.validate_files(
                [proof_of_residence_file], max_files=1
            )
            if not proof_of_residence_files:
                raise ValidationError("É necessário anexar o comprovante de residência")

            ApplicationFormDocumentService.validate_proof_of_residence_validity(proof_of_residence_validity)

            # limite total de 20 MB somando documentos gerais e comprovante
            ApplicationFormDocumentService.validate_files(
                files + proof_of_residence_files, max_total_size_bytes=MAX_TOTAL_SIZE_BYTES
            )

            # validação para garantir que o status que chegar do formulário vai ser 1
            form_status_id = form_data.get("form_status_id")
            if form_status_id != "1":
                raise ValidationError("O status do formulário está incorreto. Entre em contato com o suporte.")

            new_application_form = ApplicationForm(
                beneficiary_type=form_data.get("beneficiary_type"),
                consultant_id=form_data.get("consultant_id"),
                form_status_id=form_status_id,
                form_status_name=form_data.get("form_status_name"),
                **ApplicationFormService._build_form_fields(form_data),
            )

            new_responsibles = ApplicationFormService._build_responsibles(responsibles_data)

            conn, cursor = get_db_connection()

            # 1. ficha (gera o id usado pelos demais registros)
            ApplicationFormModel.insert_form(cursor, new_application_form)

            # 2. responsáveis pela inclusão
            for responsible in new_responsibles:
                responsible.application_form_id = new_application_form.id
                InclusionResponsiblesModel.insert(cursor, responsible)

            # 3. documentos: grava os arquivos em disco e insere os registros na mesma transação.
            # Gerais e comprovante são salvos em chamadas separadas, cada uma com o seu tipo, mas com
            # o mesmo uploaded_at (mesma pasta). Os caminhos entram em saved_paths logo após cada
            # chamada, para que uma falha na segunda também desfaça os arquivos da primeira.
            uploaded_at = datetime.now()

            new_documents, general_paths = ApplicationFormDocumentService.save_files(
                new_application_form.id, new_application_form.beneficiary_name, files,
                uploaded_at=uploaded_at, uploaded_by=new_application_form.consultant_id,
            )
            saved_paths.extend(general_paths)

            proof_documents, proof_paths = ApplicationFormDocumentService.save_files(
                new_application_form.id, new_application_form.beneficiary_name, proof_of_residence_files,
                document_type=PROOF_OF_RESIDENCE_DOCUMENT_TYPE, uploaded_at=uploaded_at,
                uploaded_by=new_application_form.consultant_id,
            )
            saved_paths.extend(proof_paths)

            new_documents += proof_documents

            for document in new_documents:
                ApplicationFormDocumentModel.insert(cursor, document)

            conn.commit()

            return new_application_form, new_responsibles, new_documents
        except AppError:
            if conn:
                conn.rollback()
            ApplicationFormDocumentService.delete_files(saved_paths)
            raise
        except Exception as e:
            if conn:
                conn.rollback()
            ApplicationFormDocumentService.delete_files(saved_paths)
            raise Exception(str(e))
        finally:
            if cursor:
                cursor.close()
            if conn:
                conn.close()

    # PUT ATÔMICO: edita os campos editáveis da ficha e substitui os responsáveis pela inclusão
    # numa única transação (tudo ou nada). Status, consultor, tipo de beneficiário e datas de
    # controle não são lidos do corpo, então nunca são alterados por aqui.
    def update_complete(application_form_id, form_data, responsibles_data):
        conn = None
        cursor = None
        try:
            application_form_id = to_id(application_form_id, "formulário")
            form_data = form_data or {}
            responsibles_data = responsibles_data or []

            if not responsibles_data:
                raise ValidationError("É necessário informar ao menos um responsável pela inclusão")

            # valida tudo antes de abrir a transação
            fields = ApplicationFormService._build_form_fields(form_data)
            new_responsibles = ApplicationFormService._build_responsibles(responsibles_data, application_form_id)

            conn, cursor = get_db_connection()

            # trava a ficha até o fim da transação, para o status não mudar entre a checagem e o update
            application_form = ApplicationFormModel.lock_for_update(cursor, application_form_id)

            if not application_form:
                raise NotFoundError("Formulário não encontrado")

            # 6. Finalizado, 8/10/12. Negociação Encerrada, 14. Cancelado (volta a ser editável ao retomar).
            # O 16 (aguardando faturamento pré) continua editável de propósito
            if application_form["form_status_id"] in (6, 8, 10, 12, 14):
                raise ConflictError("Não é possível editar formulários finalizados, com negociação encerrada ou cancelados")

            # 1. ficha
            ApplicationFormModel.update_form(cursor, application_form_id, fields)

            # 2. responsáveis: apaga os atuais e insere a lista recebida
            InclusionResponsiblesModel.delete_by_application_form_id(cursor, application_form_id)
            for responsible in new_responsibles:
                InclusionResponsiblesModel.insert(cursor, responsible)

            conn.commit()

            updated_application_form = ApplicationFormModel.get_by_id(application_form_id)

            return updated_application_form, new_responsibles
        except AppError:
            if conn:
                conn.rollback()
            raise
        except Exception as e:
            if conn:
                conn.rollback()
            raise Exception(str(e))
        finally:
            if cursor:
                cursor.close()
            if conn:
                conn.close()

    # UPDATE do campo de status do formulário
    def update_status(new_status_id, data):
        try:
            ApplicationFormModel.update_status(new_status_id, data['application_form_id'])

            return True
        except Exception as e:
            raise Exception(str(e))

    # Solicita reanálise financeira de uma ficha reprovada (volta o status para 1).
    # A observação é opcional: vazia vira null, mas a solicitação é gravada mesmo assim
    # para manter o histórico de quem pediu e quando.
    def request_reanalysis(application_form_id, requester_id, reanalysis_observation):
        try:
            application_form = ApplicationFormModel.get_by_id(application_form_id)

            if not application_form:
                raise NotFoundError("Ficha não encontrada")

            if application_form.form_status_id != 7:
                raise ConflictError("Só é possível solicitar reanálise de fichas reprovadas pelo financeiro")

            requester_id = to_id(requester_id, "solicitante da reanálise")

            observation = str(reanalysis_observation or "").strip() or None

            reanalysis_request = ApplicationFormReanalysisRequest(
                requester_id=requester_id,
                reanalysis_observation=observation,
                application_form_id=application_form_id,
                stage="financial"
            )

            return ApplicationFormReanalysisRequestModel.create_and_return_to_financial(reanalysis_request)
        except AppError:
            raise
        except Exception as e:
            raise Exception(str(e))

    # Encerra a negociação de uma ficha reprovada pelo financeiro (soft delete, status 8)
    def close_negotiation(application_form_id):
        try:
            application_form = ApplicationFormModel.get_by_id(application_form_id)

            if not application_form:
                raise NotFoundError("Ficha não encontrada")

            if application_form.form_status_id != 7:
                raise ConflictError("Só é possível encerrar a negociação de fichas reprovadas pelo financeiro")

            ApplicationFormModel.close_negotiation(application_form_id)

            return True
        except AppError:
            raise
        except Exception as e:
            raise Exception(str(e))

    # Conclui o cadastro de um formulário que está aguardando cadastro no Backoffice. Muda de status 5 para status 13
    # (aguardando auditoria do cadastro) e grava quem concluiu e quando. A ficha fica travada na transação para que
    # duas conclusões simultâneas não passem as duas pela checagem de status (a segunda sobrescreveria o registro).
    def finalize_registration(application_form_id, finalized_by):
        conn = None
        cursor = None
        try:
            finalized_by = to_id(finalized_by, "usuário que finalizou")

            conn, cursor = get_db_connection()

            application_form = ApplicationFormModel.lock_for_update(cursor, application_form_id)

            if not application_form:
                raise NotFoundError("Formulário não encontrado")

            if application_form["form_status_id"] != 5:
                raise ConflictError("Só é possível finalizar o cadastro de formulários aguardando cadastro no Backoffice")

            ApplicationFormModel.finalize_with_cursor(cursor, application_form_id, finalized_by)

            conn.commit()

            return True
        except AppError:
            if conn:
                conn.rollback()
            raise
        except Exception as e:
            if conn:
                conn.rollback()
            raise Exception(str(e))
        finally:
            if cursor:
                cursor.close()
            if conn:
                conn.close()

    # Confirma a auditoria do cadastro. Muda de status 13 para status 16 (aguardando faturamento pré) e grava quem
    # auditou e quando. É o único caminho até o status 16: todo cadastro precisa passar pela auditoria.
    def confirm_audit(application_form_id, audited_by):
        conn = None
        cursor = None
        try:
            audited_by = to_id(audited_by, "usuário que auditou")

            conn, cursor = get_db_connection()

            application_form = ApplicationFormModel.lock_for_update(cursor, application_form_id)

            if not application_form:
                raise NotFoundError("Formulário não encontrado")

            if application_form["form_status_id"] != 13:
                raise ConflictError("Só é possível confirmar a auditoria de formulários aguardando auditoria do cadastro")

            ApplicationFormModel.confirm_audit_with_cursor(cursor, application_form_id, audited_by)

            conn.commit()

            return True
        except AppError:
            if conn:
                conn.rollback()
            raise
        except Exception as e:
            if conn:
                conn.rollback()
            raise Exception(str(e))
        finally:
            if cursor:
                cursor.close()
            if conn:
                conn.close()

    # Confirma o Faturamento Pré e finaliza o formulário. Muda de status 16 para status 6 e grava quem confirmou,
    # quando e a observação (opcional). É o único caminho até o status 6, e a ficha não volta a partir do 16.
    def confirm_pre_billing(application_form_id, pre_billed_by, data):
        conn = None
        cursor = None
        try:
            data = data if isinstance(data, dict) else {}

            pre_billed_by = to_id(pre_billed_by, "usuário que confirmou o Faturamento Pré")
            observation = optional_text(data.get("observation"), "observação", PRE_BILLING_OBSERVATION_MAX_LENGTH)

            conn, cursor = get_db_connection()

            application_form = ApplicationFormModel.lock_for_update(cursor, application_form_id)

            if not application_form:
                raise NotFoundError("Formulário não encontrado")

            if application_form["form_status_id"] != 16:
                raise ConflictError("Só é possível confirmar o Faturamento Pré de formulários aguardando faturamento pré")

            ApplicationFormModel.confirm_pre_billing_with_cursor(cursor, application_form_id, pre_billed_by, observation)

            conn.commit()

            return True
        except AppError:
            if conn:
                conn.rollback()
            raise
        except Exception as e:
            if conn:
                conn.rollback()
            raise Exception(str(e))
        finally:
            if cursor:
                cursor.close()
            if conn:
                conn.close()
