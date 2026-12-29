## 1
Aguardando aprovação financeira	O formulário foi enviado e está em análise pelo setor financeiro, que avalia a viabilidade financeira do cadastro antes de prosseguir para as próximas etapas. Toda ficha lançada passa por aqui. Aprovada, segue para o status 2; com as opções de carência 3, 5, 6 ou 8 (seção 5), segue direto para o status 5, sem entrevista qualificada e gerência. O que vale é a carência gravada no momento da aprovação: editá-la depois não muda o status.

## 2
Aguardando Agendamento de Entrevista	A aprovação financeira foi concluída e o cadastro aguarda a marcação de uma data/horário para a entrevista com o titular ou dependente. Fichas com as opções de carência 3, 5, 6 ou 8 não passam por aqui.

## 3
Aguardando Aprovação da Entrevista	A entrevista já foi realizada e o resultado está em análise para aprovação, verificando se as informações apresentadas atendem aos critérios exigidos. Sem preexistências, o formulário segue direto para o status 5; com preexistências ou recusa de perícia/exames, segue para o status 4.

## 4
Aguardando Aprovação da Gerência	O formulário foi aprovado nas etapas anteriores e aguarda a validação final da gerência responsável. Recebe os formulários com preexistências e os de beneficiários que recusaram perícia ou exames.

## 5
Aguardando Cadastro no Backoffice	O formulário foi aprovado pela gerência, ou dispensado dessa etapa por não ter preexistências, ou aprovado pelo financeiro com as opções de carência 3, 5, 6 ou 8 (que dispensam a entrevista qualificada e a gerência), e está na fila para efetivação do cadastro definitivo pela equipe de Backoffice.

## 6
Finalizado	O processo foi concluído com sucesso: o cadastro foi efetivado, a auditoria e o Faturamento Pré foram confirmados e não há mais pendências. Só se chega aqui pelo status 16; as fichas finalizadas antes da criação dessa etapa não têm o registro do Faturamento Pré.

## 7
Reprovado Pelo Financeiro	O formulário foi reprovado pelo financeiro, disponibilizado a opção de reanálise ou encerramento da negociação

## 8
Negociação Encerrada Financeiro	A negociação foi encerrada pelo consultor após a reprovação do formulário pelo financeiro.

## 9
Reprovado na Entrevista	A entrevista foi reprovada pelo médico, é disponibilizado a opção de reanálise ou encerramento da negociação

## 10
Negociação Encerrada Entrevista	A negociação foi encerrada pelo consultor após a reprovação da entrevista

## 11
Reprovado pela Gerência	O formulário foi reprovado pela gerência, disponibilizado a opção de reanálise ou encerramento da negociação

## 12
Negociação Encerrada Gerência	A negociação foi encerrada pelo consultor após a reprovação do formulário pela gerência.

## 13
Aguardando Auditoria do Cadastro	Após pré-cadastro do formulário pelo backoffice, deve ser realizado uma auditoria para validar e garantir os dados inseridos no sistema principal (TOTVS). Fica entre os status 5 e 16. A auditoria pode confirmar (segue para o 16) ou devolver a ficha para correção (segue para o 15); depois de corrigida, a ficha volta para este status.

## 14
Cancelado	O formulário foi cancelado, por desistência do beneficiário ou por qualquer outro motivo. Pode ser registrado pelo consultor dono da ficha, gerente de vendas, diretoria ou administração a partir dos status 1, 2, 3, 4, 5, 13 ou 15, e pela auditoria a partir do 13 ou do 15, informando o motivo (cadastrado nas configurações) e uma observação opcional; fica gravado quem registrou, quando e em qual status a ficha estava. Enquanto estiver neste status a ficha não pode ser editada, mas os documentos continuam liberados. A ficha pode ser retomada pelos mesmos perfis (a auditoria só vê e retoma as que foram canceladas no 13 ou no 15) e volta exatamente para o status em que estava ao ser cancelada, gravando quem retomou, quando e uma observação opcional. Se for cancelada na auditoria (13) ou com a ficha devolvida pela auditoria (15), o cadastro já feito no TOTVS precisa ser desfeito manualmente. Uma ficha cancelada no 15 volta para o 15 ao ser retomada, com a devolução ainda aberta. Depois que a auditoria é confirmada (16 em diante), a ficha não pode mais ser cancelada.

## 15
Devolvido pela Auditoria	A auditoria do cadastro encontrou pendências e devolveu o formulário para correção. Pode ser devolvido a partir do status 13 pela auditoria, diretoria ou administração (os mesmos perfis que confirmam a auditoria), informando uma ou mais pendências, cada uma com o motivo (cadastrado nas configurações), a descrição obrigatória do que precisa ser alterado ou adicionado e o perfil (role) responsável pela correção, que pode ser qualquer setor (Backoffice, consultor, diretoria, entrevista etc.), além de uma observação geral opcional; fica gravado quem devolveu e quando. Não é uma reprova: não tem encerrar negociação nem reanálise. Neste status a ficha continua editável e os documentos continuam liberados, para que o que falta seja corrigido ou anexado. Depois de corrigida, a ficha é reenviada para a auditoria pelo Backoffice, auditoria, gerente de vendas, diretoria, administração ou pelo consultor dono da ficha (o perfil responsável é só uma indicação de quem deve corrigir, não uma trava: outros perfis com acesso à ficha também podem corrigir e reenviar), com uma observação obrigatória do que foi corrigido, e volta para o status 13; a correção vale para a devolução inteira e grava quem reenviou e quando. O reenvio não altera quem concluiu o cadastro nem quem auditou. Uma ficha pode ser devolvida várias vezes, mas só tem uma devolução aberta por vez, e todo o histórico fica guardado. A ficha pode ser cancelada a partir deste status (14); ao ser retomada, a ficha volta para o 15 com a devolução ainda aberta.

## 16
Aguardando Faturamento Pré	A auditoria do cadastro foi confirmada e a ficha aguarda a confirmação do Faturamento Pré para ser finalizada. Fica entre os status 13 e 6. Confirmam o cargo de Faturamento Pré (`pre_billing_employee`), a diretoria e a administração, com uma observação opcional; fica gravado quem confirmou e quando, e a ficha segue para o 6. É uma etapa só de ida: a ficha não volta para a auditoria, não é devolvida para correção e não pode ser cancelada. A ficha continua editável por administração, diretoria e gerente de vendas, e os documentos continuam liberados. O cargo de Faturamento Pré só vê as fichas neste status e as finalizadas, sem os dados de saúde (entrevista qualificada, parecer da gerência, laudo médico e entrevista assinada). O Backoffice e a auditoria acompanham as fichas neste status, sem poder confirmar.
