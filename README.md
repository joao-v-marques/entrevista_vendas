<h1 align="center">Sistema de Entrevista de Adesão</h1>

<p align="center">
  Aplicação web para gestão do fluxo de adesão de beneficiários a planos de saúde —<br>
  do lançamento da ficha pelo consultor até a finalização no Faturamento Pré.
</p>

<p align="center">
  <img alt="Python" src="https://img.shields.io/badge/Python-3.13-3776AB?style=for-the-badge&logo=python&logoColor=white">
  <img alt="Flask" src="https://img.shields.io/badge/Flask-3.1-000000?style=for-the-badge&logo=flask&logoColor=white">
  <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-14+-4169E1?style=for-the-badge&logo=postgresql&logoColor=white">
  <img alt="JavaScript" src="https://img.shields.io/badge/JavaScript-ES6-F7DF1E?style=for-the-badge&logo=javascript&logoColor=black">
  <img alt="Licença MIT" src="https://img.shields.io/badge/Licença-MIT-22c55e?style=for-the-badge">
</p>

<p align="center">
  <a href="#sobre-o-projeto">Sobre</a> ·
  <a href="#fluxo-do-processo">Fluxo</a> ·
  <a href="#funcionalidades">Funcionalidades</a> ·
  <a href="#cargos-e-permissões">Permissões</a> ·
  <a href="#stack">Stack</a> ·
  <a href="#arquitetura">Arquitetura</a> ·
  <a href="#como-executar">Como executar</a> ·
  <a href="#endpoints">Endpoints</a> ·
  <a href="#segurança">Segurança</a>
</p>

---

## Sobre o projeto

A adesão de um novo beneficiário a um plano de saúde passa por várias mãos: o consultor lança a ficha
e anexa a documentação, o financeiro avalia a viabilidade, a entrevista qualificada levanta as
preexistências, a gerência decide os casos com preexistência, o backoffice efetiva o cadastro, a
auditoria confere o que foi cadastrado e o Faturamento Pré libera a finalização.

Quando esse trâmite é feito por planilhas, e-mails e mensagens soltas, ninguém sabe onde a ficha está
parada, documentos se perdem e reprovações não deixam rastro.

Esta aplicação centraliza o processo em um único sistema, com **16 status** e **9 cargos**. Cada etapa
tem seu responsável e registra quem fez, quando e com qual observação. Uma ficha que sai do caminho
principal continua rastreável, e pode ser:

- **reprovada**, com opção de pedir reanálise ou encerrar a negociação;
- **devolvida pela auditoria** para correção, com as pendências descritas uma a uma;
- **cancelada**, com motivo, e retomada depois na mesma etapa em que parou.

---

## Fluxo do processo

```mermaid
flowchart TD
    START([Consultor lança a ficha]) --> S1

    S1["1 · Aguardando aprovação financeira"]
    S2["2 · Aguardando agendamento de entrevista"]
    S3["3 · Aguardando aprovação da entrevista"]
    S4["4 · Aguardando aprovação da gerência"]
    S5["5 · Aguardando cadastro no backoffice"]
    S13["13 · Aguardando auditoria do cadastro"]
    S16["16 · Aguardando faturamento pré"]
    S6(["6 · Finalizado"])

    S7["7 · Reprovado pelo financeiro"]
    S11["11 · Reprovado pela gerência"]
    S15["15 · Devolvido pela auditoria"]

    S8(["8 · Negociação encerrada (financeiro)"])
    S12(["12 · Negociação encerrada (gerência)"])

    S1 -->|aprovado| S2
    S1 -->|aprovado com carência 3, 5, 6 ou 8| S5
    S1 -->|reprovado| S7
    S7 -->|reanálise| S1
    S7 -->|encerrar| S8

    S2 -->|entrevista agendada| S3
    S3 -->|reagendar| S2
    S3 -->|sem preexistências| S5
    S3 -->|com preexistências ou recusa de perícia/exames| S4

    S4 -->|aprovado| S5
    S4 -->|reprovado| S11
    S11 -->|reanálise| S4
    S11 -->|encerrar| S12

    S5 -->|cadastro concluído| S13
    S13 -->|devolvida com pendências| S15
    S15 -->|corrigida e reenviada| S13
    S13 -->|auditoria confirmada| S16
    S16 -->|faturamento pré confirmado| S6

    style S6 fill:#16a34a,stroke:#15803d,color:#fff
    style S7 fill:#dc2626,stroke:#b91c1c,color:#fff
    style S11 fill:#dc2626,stroke:#b91c1c,color:#fff
    style S15 fill:#ea580c,stroke:#c2410c,color:#fff
    style S8 fill:#64748b,stroke:#475569,color:#fff
    style S12 fill:#64748b,stroke:#475569,color:#fff
```

O cancelamento (status 14) fica fora do diagrama acima porque pode partir de várias etapas; veja
[Cancelamento e retomada](#cancelamento-e-retomada).

As transições são validadas nos *services*: uma ação pedida para uma ficha que não está no status
esperado é recusada com `409`. Só se chega ao status 6 passando pela auditoria (13) e pelo Faturamento
Pré (16).

### Status

| Status | Nome | Próximo passo | Quem age |
| --- | --- | --- | --- |
| 1 | Aguardando aprovação financeira | 2, 5 ou 7 | Financeiro |
| 2 | Aguardando Agendamento de Entrevista | 3 | Vendas, gerente de vendas |
| 3 | Aguardando Aprovação da Entrevista | 4 ou 5 (reagendar volta para 2) | Entrevistas, gerente de vendas |
| 4 | Aguardando Aprovação da Gerência | 5 ou 11 | Diretoria |
| 5 | Aguardando Cadastro no Backoffice | 13 | Backoffice, vendas |
| 13 | Aguardando Auditoria do Cadastro | 16 ou 15 | Auditoria |
| 15 | Devolvido pela Auditoria | 13 | Backoffice, auditoria, vendas, gerente de vendas |
| 16 | Aguardando Faturamento Pré | 6 | Faturamento Pré |
| 6 | Finalizado | — | — |
| 7 | Reprovado Pelo Financeiro | 1 (reanálise) ou 8 (encerrar) | Vendas |
| 8 | Negociação Encerrada Financeiro | — | — |
| 9 | Reprovado na Entrevista | 2 (reanálise) ou 10 (encerrar) | Vendas |
| 10 | Negociação Encerrada Entrevista | — | — |
| 11 | Reprovado pela Gerência | 4 (reanálise) ou 12 (encerrar) | Vendas |
| 12 | Negociação Encerrada Gerência | — | — |
| 14 | Cancelado | Volta para o status em que estava | Vendas, gerente de vendas, auditoria |

Administração e diretoria podem agir em todas as etapas. O colaborador de vendas só age nas fichas que
ele mesmo lançou.

> **Status 9 e 10:** nenhuma ação do sistema leva uma ficha ao status 9 hoje. Toda entrevista analisada
> é gravada como aprovada, e o parecer é que decide o destino da ficha. A tela e as rotas de reprovados na
> entrevista continuam disponíveis para tratar fichas antigas que estejam nesse status.

A descrição detalhada de cada status está em [form_status_docs.md](form_status_docs.md).

### Atalho por opção de carência

Toda ficha lançada passa pelo financeiro. Depois de aprovada, a opção de carência escolhida na seção 5
do formulário define o caminho. As opções abaixo dispensam a entrevista e a gerência, e a ficha vai
direto para o backoffice (status 5):

| Opção | Texto no formulário |
| --- | --- |
| 3 | Incluir s/carências conforme regra de port. - RN 438/2018 |
| 5 | Incluir Sem Carências, Criança nasceu pela Unimed |
| 6 | Incluir sem carências, beneficiário inscrito dentro dos 30 dias de contratação. |
| 8 | Incluir conforme regra de RN, titular com mais de 180 dias de plano |

Vale a carência gravada no momento da aprovação: editá-la depois não muda o status da ficha.

### Destino da ficha após a entrevista

Há **preexistência** quando ocorre qualquer uma destas condições:

- alguma pergunta do questionário de saúde marcada "Sim";
- obesidade de qualquer grau (IMC maior ou igual a 30);
- qualquer texto na declaração da CPT (Cobertura Parcial Temporária), inclusive os comentários do
  beneficiário copiados para lá.

| Parecer | Exige | Próximo status |
| --- | --- | --- |
| `sem_preexistencias` | Nenhuma preexistência | 5 · Backoffice |
| `com_preexistencias_aceitou_cpt` | Preexistência | 4 · Gerência |
| `com_preexistencias_recusou_cpt` | Preexistência | 4 · Gerência |
| `recusou_pericia_exames` | — | 4 · Gerência |

O servidor calcula a preexistência e recusa com `400` o parecer incoerente. Também são recusados o
questionário com pergunta sem resposta e a doença declarada sem especificação.

### Reprovação, reanálise e encerramento

| Reprovado por | Reanálise | O que a reanálise pede |
| --- | --- | --- |
| Financeiro (7) | Volta para 1 | Observação opcional |
| Entrevista (9) | Volta para 2, apagando a entrevista anterior | — |
| Gerência (11) | Volta para 4 | Observação obrigatória e laudos médicos opcionais |

Encerrar a negociação é definitivo: a ficha fica disponível para consulta, mas não pode mais ser editada
nem ter seus documentos alterados.

### Devolução pela auditoria

A auditoria pode devolver a ficha (13 → 15) com 1 a 20 pendências. Cada uma leva o motivo, a descrição do
que corrigir e o perfil responsável. O perfil é uma indicação, não uma trava: qualquer cargo autorizado a
reenviar pode corrigir. O reenvio (15 → 13) exige uma observação do que foi corrigido.

Uma ficha pode ser devolvida várias vezes, com uma única devolução aberta por vez, e todo o histórico
fica guardado.

### Cancelamento e retomada

```mermaid
flowchart LR
    ANDAMENTO["Em andamento<br/>1, 2, 3, 4, 5, 13 ou 15"]
    S14["14 · Cancelado"]

    ANDAMENTO -->|cancelar, com motivo| S14
    S14 -->|retomar, na mesma etapa em que parou| ANDAMENTO

    style S14 fill:#64748b,stroke:#475569,color:#fff
```

- O motivo é obrigatório e vem da lista cadastrada nas configurações; a observação é opcional.
- Enquanto cancelada, a ficha não pode ser editada, mas os documentos continuam liberados.
- A auditoria só cancela e retoma fichas que estão, ou pararam, nos status 13 ou 15.
- Nos status 13 e 15 o cadastro já existe no TOTVS e **precisa ser desfeito manualmente**.
- A partir do Faturamento Pré (16) a ficha não pode mais ser cancelada nem devolvida.

---

## Funcionalidades

### Vendas

- Lançamento da ficha em formulário por etapas, para **titular ou dependente**
- Novo contrato, com CNPJ ou CAEPF opcional, e troca de plano para contrato existente ou novo
- Portabilidade, desconto, opções de carência, observações especiais e um ou mais responsáveis pela inclusão
- Comprovante de residência obrigatório, com mês de referência dentro dos últimos 3 meses
- Criação **atômica**: ficha, responsáveis e documentos são gravados em uma única transação; se algo
  falhar, o banco é desfeito e os arquivos já salvos são removidos
- Tela **Formulários**, com a próxima ação de cada ficha em destaque e as demais em um menu
- Visualização completa da ficha, com dados, pareceres, documentos e linha do tempo
- Edição dos dados da ficha por administração, diretoria e gerente de vendas
- Telas de **Cancelamentos** e de **Devoluções da auditoria**, com pendências abertas e histórico

### Documentos

- Aba **Documentos** para conferir, anexar, renomear, mudar o tipo, substituir, excluir com motivo e restaurar
- Exclusão reversível: o registro e o arquivo continuam guardados
- Download de todos os anexos em um único `.zip`, nomeado pelo beneficiário
- Bloqueio de alterações em fichas com negociação encerrada

| Tipo | Uso | Arquivos aceitos |
| --- | --- | --- |
| `adesao` | Documentos do beneficiário. Obrigatório no lançamento | PDF, JPG, JPEG, PNG |
| `comprovante_residencia` | Comprovante de residência. Obrigatório no lançamento | PDF, JPG, JPEG, PNG (um por envio) |
| `entrevista_assinada` | Entrevista assinada pelo beneficiário, aceita só depois da análise | PDF (um por envio) |
| `laudo_medico` | Laudos e exames das reanálises da gerência | PDF, JPG, JPEG, PNG |
| `outros` | Anexos que não se encaixam nos demais tipos | PDF, JPG, JPEG, PNG |

O limite é de 20 MB somando os arquivos de um envio.

### Financeiro

- Fila de fichas aguardando aprovação financeira
- Aprovação ou reprovação, com observação obrigatória ao reprovar
- Tela de fichas reprovadas pelo financeiro

### Entrevistas

- Agendamento e reagendamento da entrevista
- Entrevista qualificada com **159 perguntas de saúde em 27 grupos**, além de peso e altura para o cálculo do IMC
- Pareceres liberados conforme as respostas e conferidos de novo no servidor
- Tela **Entrevistas Realizadas**, com geração do PDF da entrevista e envio da via assinada

### Gerência

- Fila com as fichas que têm preexistência ou recusa de perícia/exames, com filtro por preexistência
- Análise com o histórico das etapas anteriores, a entrevista qualificada e os documentos
- Aprovação ou reprovação, sempre com observação

### Backoffice, auditoria e Faturamento Pré

- Conferência dos dados da ficha antes de cada confirmação, na tela **Formulários**
- Conclusão do cadastro pelo backoffice, com registro de quem concluiu e quando
- Confirmação da auditoria ou devolução para correção com pendências
- Confirmação do Faturamento Pré, com observação opcional, que finaliza a ficha

### Administração e acompanhamento

- Dashboard com as abas Visão geral, Vendas, Pipeline, Entrevistas & Saúde e Colaboradores
- Configurações de usuários, setores, cargos, motivos de cancelamento e motivos de devolução
- Alteração da própria senha pelo menu do usuário e tema claro ou escuro

---

## Cargos e permissões

O acesso é definido pelo cargo do usuário e conferido no servidor em cada rota. As telas também escondem
o que o cargo não pode usar.

| Cargo | Nome na tela | Fichas que enxerga | O que faz |
| --- | --- | --- | --- |
| `administrator` | Administrador | Todas | Tudo, inclusive as configurações |
| `director` | Diretoria | Todas | Todas as etapas, inclusive a aprovação da gerência. Não acessa as configurações |
| `sales_manager` | Gerente de Vendas | Todas | Lança, edita, agenda, faz a entrevista, gerencia documentos, cancela, retoma e reenvia para a auditoria |
| `sales_employee` | Colaborador de Vendas | As que lançou | Lança, agenda, gerencia documentos, conclui o cadastro, pede reanálise, encerra, cancela, retoma e reenvia |
| `finance_employee` | Colaborador Financeiro | Status 1 e as que analisou por último | Aprova ou reprova no financeiro |
| `interview_employee` | Colaborador de Entrevistas | Status 3, na fila de análise | Analisa e reagenda entrevistas |
| `backoffice_employee` | Colaborador de Backoffice | Status 5, 13, 15, 16 e 6 | Conclui o cadastro e reenvia para a auditoria |
| `audit_employee` | Colaborador de Auditoria | Status 13, 15, 16, 6 e as canceladas no 13 ou 15 | Confirma a auditoria, devolve, reenvia, cancela e retoma |
| `pre_billing_employee` | Colaborador de Faturamento Pré | Status 16 e 6 | Confirma o Faturamento Pré |

Pontos de atenção:

- O **gerente de vendas** não aprova no financeiro nem na gerência, não conclui o cadastro, não confirma nem
  devolve na auditoria, não pede reanálise e não encerra negociação.
- O **financeiro** e o **Faturamento Pré** não recebem dados de saúde: entrevista qualificada, parecer da
  gerência, laudos médicos e entrevista assinada ficam de fora das respostas e do `.zip`.
- Fichas finalizadas, encerradas ou canceladas não podem ser editadas.
- O cargo é gravado no token. Ao trocar o cargo de um usuário, ele precisa sair e entrar de novo.
- Um cargo criado pela tela de configurações não dá acesso a nada sozinho: as permissões ficam no
  `@role_required` de cada rota.

---

## Stack

| Camada | Tecnologia |
| --- | --- |
| Backend | [Flask 3.1](https://flask.palletsprojects.com/) (blueprints, sem ORM) |
| Banco de dados | [PostgreSQL](https://www.postgresql.org/) via [psycopg 3](https://www.psycopg.org/psycopg3/) com `dict_row` |
| Templates | [Jinja2](https://jinja.palletsprojects.com/) renderizado no servidor |
| Frontend | HTML, CSS e JavaScript ES6 modules — **sem framework e sem build step** |
| Autenticação | [PyJWT](https://pyjwt.readthedocs.io/) em cookie `HttpOnly` |
| Senhas | [Argon2](https://argon2-cffi.readthedocs.io/) (`argon2-cffi`) |
| Geração de PDF | [ReportLab](https://docs.reportlab.com/) |
| Servidor de produção | [Waitress](https://docs.pylonsproject.org/projects/waitress/) |
| Bibliotecas no cliente | [Chart.js](https://www.chartjs.org/) (gráficos), [Flatpickr](https://flatpickr.js.org/) (datas) e [Notyf](https://github.com/caroso1222/notyf) (avisos) |

As bibliotecas do cliente e as fontes são carregadas por CDN, então o navegador precisa de acesso à internet.

A escolha por **SQL puro em vez de ORM** foi deliberada: o domínio tem consultas agregadas pesadas (uma
ficha reúne responsáveis, pareceres, entrevista, reanálises, cancelamentos, devoluções e documentos) e
escrever o SQL diretamente deixa explícito o custo de cada consulta.

---

## Arquitetura

O backend é separado em três camadas:

```
routes/     ->  Controllers: recebem a requisição, conferem o acesso e traduzem exceções em HTTP
services/   ->  Regras de negócio: validações, transições de status e orquestração de transações
models/     ->  Acesso a dados: SQL e mapeamento para objetos Python
```

A regra prática é que um *controller* nunca escreve SQL e um *model* nunca decide regra de negócio.

```
api_entrevista_vendas/
├── app.py                      # Criação da aplicação, limite de upload e entrypoint
├── configs.py                  # Registro dos blueprints sob o prefixo /entrevista-adesao
├── requirements.txt
├── form_status_docs.md         # Descrição detalhada de cada status
├── database/
│   ├── connect_db.py           # Conexão com o PostgreSQL
│   └── migrations/             # V1 a V19, aplicadas manualmente em ordem
├── middlewares/
│   ├── jwt_middleware.py       # @token_required — valida o JWT do cookie
│   └── permissions.py          # @role_required — restringe por cargo
├── models/                     # Classes de dados e consultas SQL por tabela
├── routes/
│   ├── *.py                    # Endpoints de API (JSON)
│   └── render_pages/           # Blueprints que renderizam as páginas Jinja
├── services/                   # Regras de negócio por domínio
├── utils/                      # Exceções, validações, JWT, senhas, questionário e PDF da entrevista
├── static/
│   ├── css/                    # Um arquivo por tela, mais os estilos compartilhados
│   ├── js/
│   │   ├── utils/              # Módulos compartilhados entre as telas
│   │   ├── *Modals/            # Modais separados por contexto
│   │   ├── configsSections/    # Seções da tela de configurações
│   │   └── dashboardTabs/      # Abas do dashboard
│   ├── favicon/
│   └── img/
├── templates/                  # Uma página Jinja por tela
└── upload_docs/                # Documentos anexados (fora do controle de versão)
```

### Modelo de dados

| Tabela | Papel |
| --- | --- |
| `users`, `roles`, `sectors` | Usuários, cargos e setores |
| `form_status` | Os 16 status possíveis de uma ficha |
| `application_forms` | Tabela central: dados do plano e do beneficiário, status atual e quem concluiu o cadastro, auditou e confirmou o Faturamento Pré |
| `inclusion_responsibles` | Responsáveis pela inclusão (um ou mais por ficha) |
| `application_form_documents` | Documentos anexados, com tipo, caminho em disco, autoria e exclusão reversível |
| `application_form_approvals` | Pareceres do financeiro |
| `application_form_interviews` | Agendamento e análise da entrevista |
| `qualify_interviews` | Entrevista qualificada: respostas do questionário, peso, altura, parecer e declaração da CPT |
| `application_form_management` | Pareceres da gerência. Não existe nas fichas que pulam a etapa |
| `application_form_reanalysis_requests` | Solicitações de reanálise do financeiro e da gerência, identificadas por `stage` |
| `withdrawal_reasons` | Motivos de cancelamento, que podem ser desativados |
| `application_form_withdrawals` | Cancelamentos e retomadas, com o status em que a ficha estava. No máximo um ativo por ficha |
| `audit_return_reasons` | Motivos das pendências da auditoria, que podem ser desativados |
| `application_form_audit_returns` | Devoluções da auditoria e seus reenvios. No máximo uma aberta por ficha |
| `application_form_audit_return_items` | Pendências de cada devolução: motivo, descrição e perfil responsável |

> As tabelas e rotas de cancelamento usam `withdrawal` no nome porque o status 14 se chamava "Desistência
> do Beneficiário" até a migration `V18`.

---

## Como executar

### Pré-requisitos

- [Python 3.13+](https://www.python.org/downloads/)
- [PostgreSQL 14+](https://www.postgresql.org/download/) em execução, com o `psql` disponível no terminal

### 1. Clonar o repositório

```bash
git clone https://github.com/joao-v-marques/entrevista_vendas.git
cd entrevista_vendas
```

### 2. Criar e ativar o ambiente virtual

```bash
python -m venv .venv
```

Windows (PowerShell):

```powershell
.venv\Scripts\Activate.ps1
```

Linux / macOS:

```bash
source .venv/bin/activate
```

### 3. Instalar as dependências

```bash
pip install -r requirements.txt
```

### 4. Criar o banco de dados

```bash
psql -U postgres -c "CREATE DATABASE entrevista_adesao ENCODING 'UTF8' TEMPLATE template0;"
```

Aplique **todas** as migrations em ordem numérica, da `V1` à mais recente. Os comandos abaixo param no
primeiro erro.

Windows (PowerShell):

```powershell
$env:PGCLIENTENCODING = "UTF8"
$migrations = Get-ChildItem database\migrations\V*.sql | Sort-Object { [int]($_.Name -replace '^V(\d+)__.*', '$1') }
foreach ($m in $migrations) { psql -U postgres -d entrevista_adesao -v ON_ERROR_STOP=1 -f $m.FullName; if ($LASTEXITCODE -ne 0) { break } }
```

Linux / macOS:

```bash
export PGCLIENTENCODING=UTF8
for m in $(ls database/migrations/V*.sql | sort -V); do
  psql -U postgres -d entrevista_adesao -v ON_ERROR_STOP=1 -f "$m" || break
done
```

As migrations criam as tabelas, os 9 cargos, os setores, os motivos iniciais, o usuário `admin` e os status
13 a 16. Os **status 1 a 12 não são criados por elas**. Abra o banco com
`psql -U postgres -d entrevista_adesao` e execute:

```sql
INSERT INTO form_status (id, name, description)
OVERRIDING SYSTEM VALUE
VALUES
    (1,  'Aguardando aprovação financeira',      'Em análise pelo setor financeiro.'),
    (2,  'Aguardando Agendamento de Entrevista', 'Aprovado pelo financeiro, aguardando a marcação da entrevista.'),
    (3,  'Aguardando Aprovação da Entrevista',   'Entrevista agendada, aguardando a análise.'),
    (4,  'Aguardando Aprovação da Gerência',     'Com preexistências ou recusa de perícia/exames, aguardando a gerência.'),
    (5,  'Aguardando Cadastro no Backoffice',    'Liberado para a efetivação do cadastro pelo backoffice.'),
    (6,  'Finalizado',                           'Cadastro efetivado, auditado e confirmado pelo Faturamento Pré.'),
    (7,  'Reprovado Pelo Financeiro',            'Reprovado pelo financeiro, com opção de reanálise ou encerramento.'),
    (8,  'Negociação Encerrada Financeiro',      'Negociação encerrada após a reprovação do financeiro.'),
    (9,  'Reprovado na Entrevista',              'Reprovado na entrevista, com opção de reanálise ou encerramento.'),
    (10, 'Negociação Encerrada Entrevista',      'Negociação encerrada após a reprovação na entrevista.'),
    (11, 'Reprovado pela Gerência',              'Reprovado pela gerência, com opção de reanálise ou encerramento.'),
    (12, 'Negociação Encerrada Gerência',        'Negociação encerrada após a reprovação da gerência.');
```

Mantenha os ids e os nomes exatamente assim: o código compara os status pelo id e a cor das etiquetas
depende do nome.

### 5. Configurar as variáveis de ambiente

Crie um arquivo `.env` na raiz do projeto:

```env
SECRET_KEY=troque-por-uma-chave-longa-e-aleatoria
FLASK_ENV=development

DB_HOST=localhost
DB_PORT=5432
DB_NAME=entrevista_adesao
DB_USER=postgres
DB_PASSWORD=sua-senha
```

| Variável | Descrição |
| --- | --- |
| `SECRET_KEY` | Chave usada para assinar os tokens JWT. Obrigatória |
| `FLASK_ENV` | `development` sobe o servidor de debug do Flask. Qualquer outro valor, ou a ausência da variável, sobe o Waitress |
| `DB_HOST` | Host do PostgreSQL |
| `DB_PORT` | Porta do PostgreSQL |
| `DB_NAME` | Nome do banco |
| `DB_USER` | Usuário do banco |
| `DB_PASSWORD` | Senha do banco |

### 6. Definir a senha do administrador

A migration `V4` cria o usuário `admin` com uma senha padrão, que deve ser trocada antes do primeiro uso.
Gere o hash da nova senha (mínimo de 8 caracteres):

```bash
python -c "from getpass import getpass; from utils.security import hash_password; print(hash_password(getpass('Nova senha: ')))"
```

E grave o resultado no banco, dentro do `psql`:

```sql
UPDATE users SET password_hash = 'cole-o-hash-aqui' WHERE username = 'admin';
```

Os demais usuários são criados pelo `admin`, em **Configurações → Usuários**.

### 7. Subir a aplicação

```bash
python app.py
```

| Ambiente | Servidor | Endereço |
| --- | --- | --- |
| `FLASK_ENV=development` | Flask em modo debug | `http://localhost:5000/entrevista-adesao/login` |
| Demais valores | Waitress, com 8 threads | `http://localhost:5005/entrevista-adesao/login` |

Nos dois casos a aplicação só aceita conexões da própria máquina. Para publicá-la na rede, coloque um proxy
reverso, como o Nginx, à frente do Waitress e permita nele corpos de requisição de pelo menos 21 MB.

---

## Endpoints

Todas as rotas ficam sob o prefixo **`/entrevista-adesao`**. Com exceção das telas e ações de login e logout
e do redirecionamento `/desistencias`, todas exigem uma sessão válida.

As colunas de acesso usam nomes curtos e **não citam administração e diretoria quando elas têm acesso junto
com outros cargos**. "Gestão" significa só administração e diretoria. O colaborador de vendas só alcança as
fichas que lançou.

| Código | Significado |
| --- | --- |
| `400` | Dados ausentes ou inválidos |
| `401` | Credenciais inválidas ou sessão vencida |
| `403` | Cargo sem permissão ou ficha fora do alcance do usuário |
| `404` | Registro não encontrado |
| `409` | O estado atual do registro não permite a ação |
| `413` | Envio acima do limite de tamanho |
| `500` | Erro inesperado |

Nas páginas, sessão vencida leva ao login e cargo sem permissão leva à página inicial. Uma requisição **sem
o cookie de sessão**, inclusive para a API, é redirecionada para o login.

### Páginas

| Rota | Tela | Acesso |
| --- | --- | --- |
| `/login` | Login | Público |
| `/home` | Página inicial | Todos os cargos |
| `/nova-ficha` | Escolha entre titular e dependente | Vendas, gerente de vendas |
| `/nova-ficha/formulario?type=` | Formulário de adesão (`primary` ou `secondary`) | Vendas, gerente de vendas |
| `/fichas` | Formulários | Todos, exceto entrevistas |
| `/cancelamentos` | Cancelamentos | Vendas, gerente de vendas, auditoria |
| `/devolucoes` | Devoluções da auditoria | Vendas, gerente de vendas, backoffice, auditoria |
| `/dashboard` | Dashboard | Gerente de vendas |
| `/aprovar-ficha` | Aprovação financeira | Financeiro, vendas, gerente de vendas |
| `/fichas-reprovadas` | Reprovadas pelo financeiro | Financeiro, vendas, gerente de vendas |
| `/agendar-entrevista` | Agendamento de entrevistas | Vendas, gerente de vendas |
| `/analisar-entrevista` | Análise de entrevistas | Entrevistas, vendas, gerente de vendas |
| `/entrevistas-realizadas` | Entrevistas realizadas | Vendas, gerente de vendas |
| `/fichas-reprovadas-entrevista` | Reprovadas na entrevista | Vendas, gerente de vendas |
| `/aprovar-gerencia` | Aprovação da gerência | Vendas, gerente de vendas |
| `/fichas-reprovadas-gerencia` | Reprovadas pela gerência | Vendas, gerente de vendas |
| `/configs` | Configurações | Só administração |

Abrir a tela não significa poder agir nela: vendas, por exemplo, só consulta as filas de aprovação. O
endereço antigo `/desistencias` redireciona para `/cancelamentos`.

### Autenticação

| Método | Rota | Descrição |
| --- | --- | --- |
| `POST` | `/login` | Autentica com `username` e `password` e grava o JWT em cookie `HttpOnly`, com 10 horas de validade |
| `POST` | `/logout` | Expira o cookie de sessão |
| `GET` | `/me` | Dados do usuário logado |
| `PATCH` | `/me/change-password` | Troca a própria senha (`password` e `password_confirm`) e encerra a sessão |

### Fichas de adesão

| Método | Rota | Descrição | Acesso |
| --- | --- | --- | --- |
| `GET` | `/application-forms` | Lista as fichas que o cargo enxerga | Todos os cargos |
| `GET` | `/application-forms/status?status_id=` | Lista as fichas de um status | Todos os cargos |
| `GET` | `/application-forms/management-pending` | Fichas no status 4, com a entrevista qualificada | Vendas, gerente de vendas |
| `GET` | `/application-forms/{id}/details` | Todos os dados da ficha, sem os de saúde para financeiro e Faturamento Pré | Todos, exceto entrevistas |
| `GET` | `/application-forms/{id}/responsibles` | Responsáveis pela inclusão da ficha | Todos, exceto financeiro e entrevistas |
| `POST` | `/application-forms/complete` | Cria a ficha com responsáveis e documentos (`multipart/form-data`) | Vendas, gerente de vendas |
| `PUT` | `/application-forms/{id}` | Edita os dados e substitui os responsáveis. Não altera status, consultor nem tipo de beneficiário | Gerente de vendas |
| `POST` | `/application-forms/{id}/request-reanalysis` | Reanálise financeira: 7 → 1. `reanalysis_observation` opcional | Vendas |
| `POST` | `/application-forms/{id}/close-negotiation` | Encerra após a reprovação financeira: 7 → 8 | Vendas |
| `POST` | `/application-forms/{id}/finalize` | Conclui o cadastro: 5 → 13 | Backoffice, vendas |
| `POST` | `/application-forms/{id}/confirm-audit` | Confirma a auditoria: 13 → 16 | Auditoria |
| `POST` | `/application-forms/{id}/confirm-pre-billing` | Confirma o Faturamento Pré: 16 → 6. `observation` opcional, até 2000 caracteres | Faturamento Pré |

O `POST /application-forms/complete` recebe os campos `form` e `responsibles` (JSON em texto), os arquivos
`anexed_docs` e `proof_of_residence`, e `proof_of_residence_validity` no formato `AAAA-MM`.

### Aprovação financeira

| Método | Rota | Descrição | Acesso |
| --- | --- | --- | --- |
| `GET` | `/application_form_approval` | Lista os pareceres | Gerente de vendas |
| `POST` | `/application_form_approval` | Registra o parecer: 1 → 2, 5 ou 7 | Financeiro |

### Entrevistas

| Método | Rota | Descrição | Acesso |
| --- | --- | --- | --- |
| `GET` | `/application-form-interviews` | Lista as entrevistas | Gerente de vendas |
| `GET` | `/application-form-interviews/completed` | Lista as entrevistas já analisadas | Vendas, gerente de vendas |
| `GET` | `/qualify-interviews` | Lista as entrevistas qualificadas | Gerente de vendas |
| `POST` | `/application-form-interviews` | Agenda a entrevista: 2 → 3 | Vendas, gerente de vendas |
| `PUT` | `/application-form-interviews` | Grava a análise e a entrevista qualificada: 3 → 5 ou 4 | Entrevistas, gerente de vendas |
| `DELETE` | `/application-form-interviews?application-form-id=` | Apaga o agendamento para remarcar: 3 → 2 | Entrevistas, vendas, gerente de vendas |
| `GET` | `/application-form-interviews/{application_form_id}/document` | Gera o PDF da entrevista | Vendas, gerente de vendas, backoffice, auditoria |
| `POST` | `/application-form-interviews/{application_form_id}/signed-document` | Recebe a entrevista assinada em PDF (`signed_document`) | Vendas, gerente de vendas |
| `POST` | `/application-form-interviews/{application_form_id}/request-reanalysis` | Reanálise da entrevista: 9 → 2 | Vendas |
| `POST` | `/application-form-interviews/{application_form_id}/close-negotiation` | Encerra após a reprovação na entrevista: 9 → 10 | Vendas |

### Gerência

| Método | Rota | Descrição | Acesso |
| --- | --- | --- | --- |
| `GET` | `/application_form_management` | Lista os pareceres | Gerente de vendas |
| `POST` | `/application_form_management` | Registra o parecer: 4 → 5 ou 11 | Gestão |
| `POST` | `/application_form_management/{application_form_id}/request-reanalysis` | Reanálise: 11 → 4. `reanalysis_observation` obrigatória e laudos opcionais em `medical_report` (`multipart/form-data`) | Vendas |
| `POST` | `/application_form_management/{application_form_id}/close-negotiation` | Encerra após a reprovação da gerência: 11 → 12 | Vendas |

### Devolução pela auditoria

| Método | Rota | Descrição | Acesso |
| --- | --- | --- | --- |
| `POST` | `/application-forms/{id}/return-audit` | Devolve para correção: 13 → 15. `general_observation` opcional e `items` com `audit_return_reason_id`, `description` e `responsible_role_id` | Auditoria |
| `POST` | `/application-forms/{id}/resubmit-audit` | Reenvia para a auditoria: 15 → 13. `resolution_observation` obrigatória | Vendas, gerente de vendas, backoffice, auditoria |
| `GET` | `/application-forms/{id}/audit-returns` | Histórico de devoluções da ficha | Vendas, gerente de vendas, backoffice, auditoria |
| `GET` | `/application-form-audit-returns` | Lista as devoluções com as pendências | Vendas, gerente de vendas, backoffice, auditoria |

### Cancelamentos

| Método | Rota | Descrição | Acesso |
| --- | --- | --- | --- |
| `POST` | `/application-forms/{id}/withdraw` | Cancela a ficha. `withdrawal_reason_id` obrigatório e `observations` opcional | Vendas, gerente de vendas, auditoria |
| `POST` | `/application-forms/{id}/resume` | Retoma a ficha no status em que estava. `reversal_observation` opcional | Vendas, gerente de vendas, auditoria |
| `GET` | `/application-forms/{id}/withdrawals` | Histórico de cancelamentos da ficha | Vendas, gerente de vendas, auditoria |
| `GET` | `/application-form-withdrawals` | Lista os cancelamentos, ativos e retomados | Vendas, gerente de vendas, auditoria |

### Documentos

| Método | Rota | Descrição | Acesso |
| --- | --- | --- | --- |
| `GET` | `/application-form-documents` | Lista os metadados de todos os documentos | Gerente de vendas |
| `GET` | `/application-form-documents/{application_form_id}/download` | Baixa os anexos da ficha em um `.zip` | Todos, exceto entrevistas |
| `GET` | `/application-form-documents/{document_id}/file` | Abre um documento no navegador; `?download=true` força o download | Todos, exceto financeiro e entrevistas |
| `GET` | `/application-form-documents/{application_form_id}/deleted` | Lista os documentos excluídos da ficha | Vendas, gerente de vendas |
| `POST` | `/application-form-documents` | Anexa documentos de um tipo a uma ficha (`multipart/form-data`) | Vendas, gerente de vendas |
| `PUT` | `/application-form-documents/{document_id}` | Altera o nome, o tipo e o vínculo com a reanálise | Vendas, gerente de vendas |
| `POST` | `/application-form-documents/{document_id}/replace` | Substitui o arquivo; o anterior vai para os excluídos | Vendas, gerente de vendas |
| `DELETE` | `/application-form-documents/{document_id}` | Exclui de forma reversível. `deletion_reason` obrigatório | Vendas, gerente de vendas |
| `POST` | `/application-form-documents/{document_id}/restore` | Restaura um documento excluído | Vendas, gerente de vendas |

### Responsáveis pela inclusão

| Método | Rota | Descrição | Acesso |
| --- | --- | --- | --- |
| `GET` | `/inclusion-responsibles` | Lista todos os responsáveis | Gerente de vendas |
| `POST` | `/inclusion-responsibles` | Cadastra um responsável em uma ficha | Vendas |

### Usuários

Acesso só da administração.

| Método | Rota | Descrição |
| --- | --- | --- |
| `GET` | `/users` | Lista os usuários |
| `GET` | `/users/{id}` | Busca por ID |
| `GET` | `/users/{username}` | Busca por nome de usuário |
| `POST` | `/users` | Cria um usuário |
| `PUT` | `/users/{id}` | Atualiza os dados e o `is_active`, sem alterar a senha |
| `PATCH` | `/users/{id}/change-password` | Define uma nova senha para o usuário |
| `DELETE` | `/users/{id}` | Remove um usuário. Quem já tem registros vinculados não pode ser removido: desative-o |

### Cargos, setores e motivos

`/roles`, `/sectors`, `/withdrawal-reasons` e `/audit-return-reasons` seguem o mesmo padrão, com acesso só da
administração, salvo as exceções abaixo.

| Método | Rota | Descrição |
| --- | --- | --- |
| `GET` | `/{recurso}` | Lista todos, ativos e inativos |
| `GET` | `/{recurso}/{id}` | Busca por ID |
| `POST` | `/{recurso}` | Cadastra |
| `PUT` | `/{recurso}/{id}` | Altera |
| `DELETE` | `/{recurso}/{id}/deactivate` | Desativa, sem apagar o histórico |
| `PATCH` | `/{recurso}/{id}/reactivate` | Reativa |

Exceções:

| Método | Rota | Descrição | Acesso |
| --- | --- | --- | --- |
| `GET` | `/roles` | Usada também para indicar o responsável de cada pendência | Auditoria |
| `GET` | `/withdrawal-reasons/active` | Motivos ativos, para registrar o cancelamento | Vendas, gerente de vendas, auditoria |
| `GET` | `/audit-return-reasons/active` | Motivos ativos, para descrever as pendências | Auditoria |

---

## Segurança

- Todos os endpoints de dados exigem sessão (`@token_required`) e, fora os da própria conta (`/me`), um cargo
  autorizado (`@role_required`)
- Nas ações e consultas de uma ficha, o colaborador de vendas só alcança **as que lançou**, com a exceção listada
  nos pontos em aberto
- Sessão em **JWT dentro de cookie `HttpOnly`** com `SameSite=Lax` e validade de 10 horas
- Senhas com **Argon2** e mínimo de 8 caracteres
- Login com a mesma mensagem para usuário inexistente e senha errada, e bloqueio de usuários inativos
- Documentos com extensão conferida em todo envio e conteúdo conferido na gestão de documentos e na entrevista
  assinada; o tipo servido ao navegador sai da extensão, com `nosniff`
- Nomes de arquivo tratados antes de ir para o disco, e leitura restrita à pasta de uploads
- Limite de **21 MB por requisição**, com resposta `413` em JSON

### Pontos em aberto

- O cookie de sessão é emitido com `secure=False`. Sob HTTPS, deve passar a `secure=True`.
- O id do autor ainda vem do corpo da requisição no lançamento da ficha, nos pareceres do financeiro, da
  entrevista e da gerência e nos pedidos de reanálise. Nas demais ações ele sai do token.
- `POST /inclusion-responsibles` não confere se a ficha informada foi lançada pelo próprio colaborador de vendas.
- Desativar um usuário ou trocar seu cargo não invalida o token já emitido, que vale até expirar.
- Ainda não há testes automatizados no repositório.

---

## Licença

Distribuído sob a licença MIT.

---

<p align="center">
  Desenvolvido por <a href="https://github.com/joao-v-marques">João Victor Marques</a>
</p>
