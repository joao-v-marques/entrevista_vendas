-- O status 14 passa a representar qualquer cancelamento da ficha, e não só a desistência do beneficiário.
-- Só muda a nomenclatura: o id, as tabelas de registro (V15) e o fluxo continuam os mesmos.
-- O nome precisa ser igual à chave usada em static/js/utils/statusPill.js, que define a cor da etiqueta.
UPDATE form_status
SET name = 'Cancelado',
    description = 'Status para cancelamento do formulário, por desistência do beneficiário ou por qualquer outro motivo, ainda com possibilidade de retomar o formulário.'
WHERE id = 14;

-- Troca só o termo na descrição do cargo, preservando o restante do texto
UPDATE roles
SET description = REPLACE(description, 'desistências', 'cancelamentos')
WHERE name = 'sales_manager';
