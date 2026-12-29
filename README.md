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

Todas as rotas são registradas sob o prefixo **`/entrevista-adesao`**.

### Páginas

| Método | Rota | Descrição |
| --- | --- | --- |
| `GET` | `/login` | Tela de login |
| `GET` | `/home` | Página inicial com os atalhos por setor |
| `GET` | `/dashboard` | Visão consolidada das fichas |
| `GET` | `/nova-ficha` | Seleção do tipo de ficha |
| `GET` | `/nova-ficha/formulario` | Formulário de adesão |
| `GET` | `/fichas` | Fichas cadastradas pelo consultor |
| `GET` | `/aprovar-ficha` | Fila de aprovação financeira |
| `GET` | `/fichas-reprovadas` | Fichas reprovadas pelo financeiro |
| `GET` | `/agendar-entrevista` | Agendamento de entrevistas |
| `GET` | `/analisar-entrevista` | Análise das entrevistas realizadas |
| `GET` | `/fichas-reprovadas-entrevista` | Fichas reprovadas na entrevista |
| `GET` | `/aprovar-gerencia` | Fila de aprovação da gerência |
| `GET` | `/fichas-reprovadas-gerencia` | Fichas reprovadas pela gerência |
| `GET` | `/usuarios` | Gestão de usuários |

### Autenticação

| Método | Rota | Descrição |
| --- | --- | --- |
| `POST` | `/login` | Autentica e devolve o JWT em cookie `HttpOnly` (10h de validade) |
| `GET` | `/me` | Dados do usuário logado. Exige token |
| `POST` | `/logout` | Expira o cookie de sessão |

### Fichas de adesão

| Método | Rota | Descrição |
| --- | --- | --- |
| `GET` | `/application-forms` | Lista todas as fichas |
| `GET` | `/application-forms/status?status_id=` | Lista as fichas de um status específico |
| `GET` | `/application-forms/{id}/details` | Retorno agregado: ficha, responsáveis, aprovações, entrevista, reanálises e documentos |
| `POST` | `/application-forms/complete` | Cria ficha + responsáveis + documentos em uma transação (`multipart/form-data`) |
| `POST` | `/application-forms/{id}/request-reanalysis` | Reanálise financeira: status 7 volta para 1. JSON com `requester_id` e `reanalysis_observation` (opcional) |
| `POST` | `/application-forms/{id}/close-negotiation` | Encerra a negociação após reprovação financeira (status 8) |
| `POST` | `/application-forms/{id}/finalize` | Efetiva o cadastro no backoffice: status 5 avança para 13 |
| `POST` | `/application-forms/{id}/confirm-audit` | Confirma a auditoria do cadastro: status 13 avança para 16 |
| `POST` | `/application-forms/{id}/confirm-pre-billing` | Confirma o Faturamento Pré e finaliza a ficha: status 16 avança para 6. JSON com `observation` (opcional, até 2000 caracteres). Administração, diretoria e faturamento pré |

### Devolução pela auditoria

| Método | Rota | Descrição |
| --- | --- | --- |
| `POST` | `/application-forms/{id}/return-audit` | Devolve a ficha para correção: status 13 vai para 15. JSON com `general_observation` (opcional) e `items` (1 a 20) com `audit_return_reason_id`, `description` e `responsible_role_id` (perfil ativo de `roles`). Administração, diretoria e auditoria |
| `POST` | `/application-forms/{id}/resubmit-audit` | Reenvia a ficha corrigida para a auditoria: status 15 volta para 13. JSON com `resolution_observation` (obrigatória). Administração, diretoria, gerente de vendas, backoffice, auditoria e o consultor dono da ficha |
| `GET` | `/application-forms/{id}/audit-returns` | Histórico de devoluções da ficha, com as pendências |
| `GET` | `/application-form-audit-returns` | Todas as devoluções com as pendências e os dados da ficha; vendas vê só as das fichas que lançou |

### Motivos de devolução da auditoria

| Método | Rota | Descrição |
| --- | --- | --- |
| `GET` | `/audit-return-reasons` | Lista todos os motivos, ativos e inativos. Administração |
| `GET` | `/audit-return-reasons/active` | Lista os motivos ativos, para o select das pendências. Administração, diretoria e auditoria |
| `GET` | `/audit-return-reasons/{id}` | Busca por ID. Administração |
| `POST` | `/audit-return-reasons` | Cadastra um motivo (nome obrigatório e único). Administração |
| `PUT` | `/audit-return-reasons/{id}` | Altera o nome e o `is_active`. Administração |
| `DELETE` | `/audit-return-reasons/{id}/deactivate` | Desativa o motivo sem apagar o histórico. Administração |
| `PATCH` | `/audit-return-reasons/{id}/reactivate` | Reativa o motivo. Administração |

### Responsáveis pela inclusão

| Método | Rota | Descrição |
| --- | --- | --- |
| `GET` | `/inclusion-responsibles` | Lista os responsáveis cadastrados |
| `POST` | `/inclusion-responsibles` | Cadastra um responsável |

### Documentos

| Método | Rota | Descrição |
| --- | --- | --- |
| `GET` | `/application-form-documents` | Lista os metadados de todos os documentos |
| `GET` | `/application-form-documents/{application_form_id}/download` | Baixa todos os anexos da ficha em um `.zip` |
| `GET` | `/application-form-documents/{document_id}/file` | Abre um documento no navegador; `?download=true` força o download |
| `GET` | `/application-form-documents/{application_form_id}/deleted` | Lista os documentos excluídos da ficha |
| `POST` | `/application-form-documents` | Anexa documentos de um tipo a uma ficha existente (`multipart/form-data`) |
| `PUT` | `/application-form-documents/{document_id}` | Altera o nome e o tipo do documento |
| `POST` | `/application-form-documents/{document_id}/replace` | Substitui o arquivo; o anterior vai para os excluídos |
| `DELETE` | `/application-form-documents/{document_id}` | Exclui o documento, com motivo obrigatório (reversível) |
| `POST` | `/application-form-documents/{document_id}/restore` | Restaura um documento excluído |

### Aprovação financeira

| Método | Rota | Descrição |
| --- | --- | --- |
| `GET` | `/application_form_approval` | Lista os pareceres financeiros |
| `POST` | `/application_form_approval` | Registra o parecer e move a ficha para o status 2, 5 (carências 3, 5, 6 ou 8) ou 7 |

### Entrevistas

| Método | Rota | Descrição |
| --- | --- | --- |
| `GET` | `/application-form-interviews` | Lista as entrevistas |
| `POST` | `/application-form-interviews` | Agenda a entrevista |
| `PUT` | `/application-form-interviews` | Registra a análise da entrevista e move a ficha para o status 5 (sem preexistências) ou 4 (demais pareceres) |
| `DELETE` | `/application-form-interviews?application-form-id=` | Cancela o agendamento e devolve a ficha ao status 2 |
| `POST` | `/application-form-interviews/{id}/request-reanalysis` | Reanálise da entrevista: status 9 volta para 2 |
| `POST` | `/application-form-interviews/{id}/close-negotiation` | Encerra a negociação após reprovação na entrevista (status 10) |

### Gerência

| Método | Rota | Descrição |
| --- | --- | --- |
| `GET` | `/application_form_management` | Lista os pareceres da gerência |
| `POST` | `/application_form_management` | Registra o parecer e move a ficha para o status 5 ou 11 |
| `POST` | `/application_form_management/{id}/request-reanalysis` | Reanálise com laudo médico anexado: status 11 volta para 4 (`multipart/form-data`) |
| `POST` | `/application_form_management/{id}/close-negotiation` | Encerra a negociação após reprovação da gerência (status 12) |

### Usuários, cargos e setores

| Método | Rota | Descrição |
| --- | --- | --- |
| `GET` | `/users` | Lista os usuários |
| `GET` | `/users/{id}` | Busca por ID |
| `GET` | `/users/{username}` | Busca por nome de usuário |
| `POST` | `/users` | Cria um usuário (senha com hash Argon2) |
| `PUT` | `/users/{id}` | Atualiza um usuário |
| `DELETE` | `/users/{id}` | Remove um usuário |
| `GET` | `/roles` | Lista os cargos |
| `GET` | `/sectors` | Lista os setores |

---

## Segurança

- Senhas armazenadas com **Argon2**, o algoritmo recomendado atualmente para hashing de senhas
- Sessão em **JWT dentro de cookie `HttpOnly`** com `SameSite=Lax`, inacessível ao JavaScript da página e com expiração de 10 horas
- Downloads de documentos validam o caminho absoluto contra a raiz de uploads, bloqueando *path traversal*
- Nomes de arquivo passam por `secure_filename` antes de tocar o disco
- Limite de **21 MB por requisição**, com resposta `413` em JSON para o frontend tratar
- Dados vindos do backend são escapados antes de qualquer inserção via `innerHTML`

> **Ponto em aberto:** apenas as rotas de renderização e `/me` exigem token hoje. A proteção dos
> demais endpoints de API com `@token_required` e `@role_required` — os decorators já estão prontos
> em `middlewares/` — é o próximo passo antes de qualquer exposição fora de uma rede interna.
> Ao rodar sob HTTPS, o cookie de sessão também deve ser emitido com `secure=True`.

---

## Licença

Distribuído sob a licença MIT. Consulte o arquivo [LICENSE](LICENSE) para mais detalhes.

---

<p align="center">
  Desenvolvido por <a href="https://github.com/joao-v-marques">João Victor Marques</a>
</p>
