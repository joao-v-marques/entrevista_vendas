from database.connect_db import get_db_connection


# Pendência de uma devolução: a categoria (motivo), o que precisa ser alterado ou adicionado e o perfil (role)
# responsável pela correção. O responsável é só uma indicação: outros perfis com acesso à ficha também podem
# corrigir. Não tem resolução própria: a resolução vale para a devolução inteira.
class ApplicationFormAuditReturnItem:
    def __init__(self, audit_return_reason_id, description, responsible_role_id, audit_return_id=None, id=None, audit_return_reason_name=None, responsible_role_name=None, responsible_role_description=None):
        self.audit_return_id = audit_return_id
        self.audit_return_reason_id = audit_return_reason_id
        self.audit_return_reason_name = audit_return_reason_name
        self.description = description
        self.responsible_role_id = responsible_role_id
        self.responsible_role_name = responsible_role_name
        self.responsible_role_description = responsible_role_description
        self.id = id

    def to_dict(self):
        return {
            "id": self.id,
            "audit_return_id": self.audit_return_id,
            "audit_return_reason_id": self.audit_return_reason_id,
            "audit_return_reason_name": self.audit_return_reason_name,
            "description": self.description,
            "responsible_role_id": self.responsible_role_id,
            "responsible_role_name": self.responsible_role_name,
            "responsible_role_description": self.responsible_role_description
        }


# Devolução da ficha pela auditoria do cadastro (13 -> 15). Uma ficha pode ter várias (devolvida, corrigida,
# devolvida de novo), mas só uma aberta por vez: a aberta é a que ainda não foi reenviada (resolved_at null),
# garantido por índice único na V16.
class ApplicationFormAuditReturn:
    def __init__(self, application_form_id, returned_by, general_observation=None, id=None, returned_at=None, resolved_by=None, resolved_at=None, resolution_observation=None, returned_by_name=None, resolved_by_name=None, items=None, **application_form_fields):
        self.application_form_id = application_form_id
        self.general_observation = general_observation
        self.returned_by = returned_by
        self.returned_at = returned_at
        self.resolved_by = resolved_by
        self.resolved_at = resolved_at
        self.resolution_observation = resolution_observation
        self.returned_by_name = returned_by_name
        self.resolved_by_name = resolved_by_name
        self.items = items if items is not None else []
        self.id = id
        # dados da ficha, preenchidos só pela listagem geral (get_all), que mostra a devolução junto
        # com o beneficiário e o status atual da ficha
        self.application_form = application_form_fields or None

    def to_dict(self):
        audit_return = {
            "id": self.id,
            "application_form_id": self.application_form_id,
            "general_observation": self.general_observation,
            "returned_by": self.returned_by,
            "returned_by_name": self.returned_by_name,
            "returned_at": self.returned_at,
            "resolved_by": self.resolved_by,
            "resolved_by_name": self.resolved_by_name,
            "resolved_at": self.resolved_at,
            "resolution_observation": self.resolution_observation,
            "items": [item.to_dict() for item in self.items]
        }

        if self.application_form:
            audit_return["application_form"] = self.application_form

        return audit_return


class ApplicationFormAuditReturnModel:
    # Executa apenas o INSERT usando um cursor externo, sem commit/close.
    # Permite que o registro participe da transação junto com os itens e a mudança de status para 15.
    @staticmethod
    def insert(cursor, audit_return):
        sql_query = """
            INSERT INTO application_form_audit_returns (
                application_form_id,
                general_observation,
                returned_by
            ) VALUES (
                %s,
                %s,
                %s
            )
            RETURNING id, returned_at
        """
        values = (
            audit_return.application_form_id,
            audit_return.general_observation,
            audit_return.returned_by,
        )

        cursor.execute(sql_query, values)
        created_audit_return = cursor.fetchone()

        audit_return.id = created_audit_return["id"]
        audit_return.returned_at = created_audit_return["returned_at"]

        return audit_return

    # INSERT das pendências da devolução usando um cursor externo, sem commit/close. Um INSERT por item para
    # devolver o id de cada um; a devolução tem no máximo poucas dezenas de itens, então não pesa.
    @staticmethod
    def insert_items(cursor, audit_return_id, items):
        sql_query = """
            INSERT INTO application_form_audit_return_items (
                audit_return_id,
                audit_return_reason_id,
                description,
                responsible_role_id
            ) VALUES (
                %s,
                %s,
                %s,
                %s
            )
            RETURNING id
        """

        for item in items:
            values = (
                audit_return_id,
                item.audit_return_reason_id,
                item.description,
                item.responsible_role_id,
            )

            cursor.execute(sql_query, values)

            item.id = cursor.fetchone()["id"]
            item.audit_return_id = audit_return_id

        return items

    # SELECT ... FOR UPDATE da devolução aberta (não reenviada) da ficha, usando um cursor externo.
    # Trava o registro até o fim da transação para que dois reenvios simultâneos não passem os dois.
    @staticmethod
    def lock_open_for_update(cursor, application_form_id):
        sql_query = """
            SELECT id
            FROM application_form_audit_returns
            WHERE application_form_id = %s AND resolved_at IS NULL
            FOR UPDATE
        """
        values = (application_form_id,)

        cursor.execute(sql_query, values)

        return cursor.fetchone()

    # UPDATE que marca a devolução como resolvida (ficha corrigida e reenviada), usando um cursor externo,
    # sem commit/close. A data vem do now() do banco, nunca do cliente.
    @staticmethod
    def resolve_with_cursor(cursor, audit_return_id, resolved_by, resolution_observation):
        sql_query = """
            UPDATE application_form_audit_returns
            SET resolved_by = %s, resolved_at = now(), resolution_observation = %s
            WHERE id = %s
        """
        values = (resolved_by, resolution_observation, audit_return_id)

        cursor.execute(sql_query, values)

        return True

    # Busca as pendências de várias devoluções numa query só (ANY) e pendura cada uma na sua devolução,
    # evitando uma query por devolução (N+1) nas listagens.
    @staticmethod
    def _attach_items(cursor, audit_returns):
        if not audit_returns:
            return audit_returns

        sql_query = """
            SELECT
                i.id,
                i.audit_return_id,
                i.audit_return_reason_id,
                arr.name AS audit_return_reason_name,
                i.description,
                i.responsible_role_id,
                ro.name AS responsible_role_name,
                ro.description AS responsible_role_description
            FROM application_form_audit_return_items i
            INNER JOIN audit_return_reasons arr ON arr.id = i.audit_return_reason_id
            INNER JOIN roles ro ON ro.id = i.responsible_role_id
            WHERE i.audit_return_id = ANY(%s)
            ORDER BY i.id
        """
        values = ([audit_return.id for audit_return in audit_returns],)

        cursor.execute(sql_query, values)
        items_data = cursor.fetchall()

        audit_returns_by_id = {audit_return.id: audit_return for audit_return in audit_returns}

        for item in items_data:
            audit_returns_by_id[item["audit_return_id"]].items.append(ApplicationFormAuditReturnItem(**item))

        return audit_returns

    # GET do histórico de devoluções de uma ficha, com as pendências e os nomes de quem devolveu/reenviou,
    # da mais recente para a mais antiga.
    @staticmethod
    def get_by_application_form_id(application_form_id):
        conn = None
        cursor = None
        try:
            conn, cursor = get_db_connection()

            sql_query = """
                SELECT
                    r.id,
                    r.application_form_id,
                    r.general_observation,
                    r.returned_by,
                    ru.name AS returned_by_name,
                    r.returned_at,
                    r.resolved_by,
                    vu.name AS resolved_by_name,
                    r.resolved_at,
                    r.resolution_observation
                FROM application_form_audit_returns r
                LEFT JOIN users ru ON ru.id = r.returned_by
                LEFT JOIN users vu ON vu.id = r.resolved_by
                WHERE r.application_form_id = %s
                ORDER BY r.returned_at DESC
            """
            values = (application_form_id,)

            cursor.execute(sql_query, values)
            audit_returns_data = cursor.fetchall()

            audit_returns = [
                ApplicationFormAuditReturn(**audit_return)
                for audit_return in audit_returns_data
            ]

            return ApplicationFormAuditReturnModel._attach_items(cursor, audit_returns)
        except Exception as e:
            raise Exception(str(e))
        finally:
            if cursor:
                cursor.close()
            if conn:
                conn.close()

    # GET de todas as devoluções (abertas e resolvidas) com as pendências e os dados da ficha.
    # consultant_id restringe às fichas lançadas pelo consultor (mesma regra de visibilidade do GET de fichas).
    @staticmethod
    def get_all(consultant_id=None):
        conn = None
        cursor = None
        try:
            conn, cursor = get_db_connection()

            sql_query = """
                SELECT
                    r.id,
                    r.application_form_id,
                    r.general_observation,
                    r.returned_by,
                    ru.name AS returned_by_name,
                    r.returned_at,
                    r.resolved_by,
                    vu.name AS resolved_by_name,
                    r.resolved_at,
                    r.resolution_observation,
                    af.beneficiary_name,
                    af.beneficiary_cpf,
                    af.beneficiary_type,
                    af.consultant_id,
                    cu.name AS consultant_name,
                    af.form_status_id,
                    fs.name AS form_status_name
                FROM application_form_audit_returns r
                INNER JOIN application_forms af ON af.id = r.application_form_id
                INNER JOIN form_status fs ON fs.id = af.form_status_id
                LEFT JOIN users cu ON cu.id = af.consultant_id
                LEFT JOIN users ru ON ru.id = r.returned_by
                LEFT JOIN users vu ON vu.id = r.resolved_by
                WHERE (%s::int IS NULL OR af.consultant_id = %s::int)
                ORDER BY r.returned_at DESC
            """
            values = (consultant_id, consultant_id)

            cursor.execute(sql_query, values)
            audit_returns_data = cursor.fetchall()

            audit_returns = [
                ApplicationFormAuditReturn(**audit_return)
                for audit_return in audit_returns_data
            ]

            return ApplicationFormAuditReturnModel._attach_items(cursor, audit_returns)
        except Exception as e:
            raise Exception(str(e))
        finally:
            if cursor:
                cursor.close()
            if conn:
                conn.close()
