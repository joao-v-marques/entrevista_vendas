-- Adicionado o cargo de gerente de vendas: consulta todas as fichas, em qualquer etapa e status, edita
-- os dados e documentos delas, faz a entrevista qualificada, controla desistências e reenvia para a
-- auditoria as devolvidas. Não aprova no financeiro nem na gerência, não conclui o cadastro no Backoffice e não audita.
-- O usuário que hoje está como director deve ser trocado para este cargo em Configurações -> Usuários.
INSERT INTO roles (name, description)
VALUES ('sales_manager', 'Consulta a todos os formulários, em qualquer etapa e status, e ao dashboard. Pode lançar novas fichas, editar fichas e documentos, agendar, reagendar e realizar a entrevista qualificada, registrar e retomar desistências e reenviar para a auditoria as fichas devolvidas. Não aprova nem reprova no financeiro e na gerência, não conclui cadastro, não confirma auditoria nem devolve para correção.');
