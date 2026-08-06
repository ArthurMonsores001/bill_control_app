# Integração Google Sheets → Bill Control: pendências

**Data:** 2026-08-06
**Status:** aprovado para planejamento

## Problema

O usuário mantém uma planilha no Google Sheets com os boletos da empresa: o que já
pagou e o que ainda vai pagar. Hoje ele redigita essas linhas à mão no Bill Control
(as 24 despesas atuais no banco vieram dela). Quer que o app leia a planilha
direto e mostre as pendências separadas do gasto consumado.

## Formato da planilha

Uma aba por ano (`2025`, `2026`, …). Cabeçalho na linha 1, dados a partir da 2.

| Col | Cabeçalho | Exemplo | Uso |
|-----|-----------|---------|-----|
| A | `Mes` | `maio` | Rótulo informativo. **Ignorado** — a data vem de `Vencimento` |
| B | `Vencimento` | `06/05/2026` | `despesas.data` (DD/MM/YYYY) |
| C | `Loja` | `Granvia` | `despesas.beneficiario` |
| D | `Valor` | `R$ 427,00` | `despesas.valor` (formato BR) |
| E | `Quantitativo` | `1/3` | `despesas.parcela`. Vazio = não parcelado |
| F | `Situação` | `Pago!` | `despesas.status` |
| G | `Observação` | `Boleto Junta Motor` | `despesas.descricao` |

`Situação` tem exatamente dois valores: `Pago!` e `Aberto!`.

Normalização: `trim` → minúsculas → remove `!` e acentos. Assim `Pago!`, `PAGO`
e `pago` caem no mesmo lugar. Valor não reconhecido **não vira pendente por
padrão** — a linha é pulada e reportada como aviso na resposta da sync. Adivinhar
status de conta a pagar é como se paga boleto duas vezes.

## Decisões de arquitetura

### 1. Estender `despesas`, não criar tabela nova

Pendência é a mesma conta em outro estado, não outra entidade. Quando a planilha
vira `Pago!`, é `UPDATE status` — a linha não migra de tabela, mantém id, imagem,
categoria e histórico.

Colunas novas:

| Coluna | Tipo | Default | Papel |
|--------|------|---------|-------|
| `status` | TEXT | `'pago'` | `pago` \| `pendente` |
| `origem` | TEXT | `'manual'` | `manual` \| `sheets` |
| `origem_chave` | TEXT | NULL | chave natural da linha da planilha |
| `parcela` | TEXT | NULL | `1/3`, ou NULL |

O `DEFAULT 'pago'` faz as 24 linhas existentes continuarem se comportando como
hoje, sem backfill.

Índice único parcial em `origem_chave` onde `origem='sheets'`, para o upsert.

O `db.js` mantém dois caminhos (Postgres e SQLite), então a migration precisa
rodar nos dois. `ADD COLUMN ... DEFAULT` e índice parcial funcionam em ambos, mas
a criação vai junto do `CREATE TABLE IF NOT EXISTS` já existente em cada branch —
não dá pra escrever um SQL só.

### 2. Chave natural: `vencimento | loja | parcela`

Normalizada (minúsculas, sem acento, espaços colapsados).

**Valor fica de fora de propósito.** É o campo mais corrigido na planilha; incluí-lo
transformaria correção de valor em apagar+recriar, perdendo a imagem anexada à
despesa. Fora da chave, correção de valor é um `UPDATE` limpo.

Limitação conhecida: duas contas no mesmo dia, mesma loja, ambas sem parcela,
colidem em uma linha só. Se aparecer na prática, a solução é uma coluna `ID` na
planilha — o app passa a usar ela e o problema some.

### 3. Espelho parcial: a planilha só manda no que ela conhece

A planilha é fonte da verdade, mas **não tem** categoria, perfil nem forma de
pagamento. Se a sync desse `UPDATE` na linha inteira, toda categorização feita no
app seria apagada na sync seguinte.

- **Campos espelhados** (sobrescritos a cada sync): `data`, `beneficiario`,
  `valor`, `descricao`, `status`, `parcela`
- **Campos do app** (gravados só no INSERT, nunca mais tocados): `categoria`,
  `perfil`, `forma_pagamento`, `tem_imagem`, `observacao`

Cuidado com o nome: a coluna `Observação` da planilha vai para
`despesas.descricao` (é o texto que identifica o boleto, tipo "Boleto Junta
Motor"). O campo `despesas.observacao` é outro, do app, e a sync não encosta
nele.

Padrões no INSERT: `categoria='pontual'`, `perfil='empresa'`,
`forma_pagamento='boleto'`.

### 4. Adoção das linhas já digitadas

Na primeira sync, antes de inserir, o app procura em `despesas` uma linha com
`origem='manual'` que case por `data + beneficiario + valor`. Se achar, **adota**:
grava `origem='sheets'` e `origem_chave` nela em vez de criar outra. Sem
duplicata e sem perder imagem já anexada.

Essa chave de adoção **inclui o valor** e é diferente da chave natural da seção 2
— de propósito. São coisas distintas: a adoção é uma heurística de uma vez só
contra linhas digitadas à mão, onde o valor é justamente o que dá confiança no
casamento. A chave natural é permanente e precisa tolerar correção de valor.

Adoção só roda contra linhas `origem='manual'` — depois da primeira sync o
casamento é sempre por `origem_chave`.

### 5. Sync mostra o diff antes de aplicar

Duas rotas:

- `POST /api/sheets/preview` — lê a planilha, calcula o diff, **não escreve nada**.
  Devolve `{ novas[], atualizadas[], adotadas[], removidas[], avisos[] }`
- `POST /api/sheets/sync` — aplica o diff

A aba mostra o resumo e pede confirmação quando houver remoções. O usuário pediu
"sumiu da planilha, some do app", e isso está implementado — mas deleção
silenciosa em sync é como se perde comprovante sem notar.

### 6. Leitura de todas as abas de ano

A sync lê toda aba cujo título casa `/^\d{4}$/`. Aba `2027` nova é lida sozinha,
sem mudar config.

Consequência boa: o conjunto lido é sempre a planilha inteira, então detectar
remoção é `origem='sheets' AND origem_chave NOT IN (chaves lidas)` — sem escopo
por aba.

## Autenticação

Service Account. O usuário cria a conta no Google Cloud, habilita a Sheets API e
compartilha a planilha (leitura) com o e-mail da conta.

Variáveis de ambiente:

- `GOOGLE_SHEETS_CREDENCIAL` — JSON da service account
- `GOOGLE_SHEETS_ID` — id da planilha, tirado da URL

Escopo `spreadsheets.readonly`. O app nunca escreve na planilha.

Sem essas variáveis, a aba Pendências aparece com um aviso de "não configurado"
em vez de quebrar.

## Interface

### Aba nova: Pendências

Ao lado de Despesas no nav, com badge de quantidade em aberto.

- Botão **Sincronizar planilha** + "última sync há X"
- Cards: **total a pagar**, **vence este mês**, **vencido**
  (vencimento < hoje e ainda `pendente`)
- Lista ordenada por vencimento, vencido destacado em `--erro`
- Gráfico de barras "a pagar por mês", na rampa `CINZA_GRAFICO`

### Telas existentes

Dashboard e Despesas passam a filtrar `status='pago'`. Sem isso as contas a pagar
inflariam o "Total registrado" e a série mensal.

`GET /api/despesas` ganha `?status=` (`pago` | `pendente` | `todos`,
default `pago`) — o default preserva o comportamento atual de quem já consome.

## Erros

| Situação | Comportamento |
|----------|---------------|
| Credencial ausente/inválida | Aba mostra "não configurado", com o que fazer |
| Planilha não compartilhada (403) | Mensagem citando o e-mail da service account |
| Aba sem as colunas esperadas | Aba pulada, reportada em `avisos[]` |
| Data ou valor ilegível na linha | Linha pulada, vai pra `avisos[]` com o número da linha |
| `Situação` desconhecida | Linha pulada, vai pra `avisos[]` |
| API do Google fora do ar | 502 com mensagem; nada é escrito |

A sync é atômica: ou aplica o diff inteiro, ou nada.

## Testes

O parser e o diff são lógica pura e concentram o risco — é onde ficam os testes,
sem precisar de rede nem de Google:

- `parsearLinha`: data BR, valor BR, `Pago!`/`Aberto!`, parcela vazia, lixo
- `chaveNatural`: normalização, colisão conhecida
- `calcularDiff`: nova / atualizada / adotada / removida / inalterada
- Espelho parcial: `categoria` e `perfil` sobrevivem a um update

O cliente da Sheets API fica atrás de uma função só (`lerAbas()`), mockada nos
testes de diff.

Regressão obrigatória: `GET /api/despesas` sem `?status` continua devolvendo só
`pago` — é o que impede a pendência de vazar pro dashboard.

## Fora de escopo

- Escrita de volta na planilha (o app nunca altera o Sheets)
- Sync agendada — só botão manual
- Múltiplas planilhas ou múltiplos usuários
- Modelagem de parcelamento de verdade (`parcela` é texto informativo, o app não
  gera as parcelas futuras)
