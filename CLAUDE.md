# bill_control

## Regras

### Segredos — NUNCA acessar

**Nunca ler, abrir, imprimir, copiar ou passar por pipe o `.env`, nem qualquer
credencial.** Vale para toda ferramenta: Read, Bash (`cat`, `grep`, `source`,
`cut`, substituição de variável), Grep, Glob.

Cobre:

- `.env`, `.env.*` (exceto `.env.docker` e `.env.example`, que são modelos sem
  valor real)
- JSON de service account, chave privada, token, `*.pem`, `*.key`
- `LOGIN_PASSWORD`, `SESSION_SECRET`, `GROQ_API_KEY`, `DB_PASSWORD`,
  `GOOGLE_SHEETS_CREDENCIAL`

Isso inclui **usar o valor sem exibir** — nada de
`PASS=$(grep LOGIN_PASSWORD .env ...)` para autenticar em curl, nem ler a
credencial dentro do container para diagnosticar. Não exibir na tela não é o
mesmo que não acessar.

**No lugar disso:** peça ao usuário rodar o comando, ou escreva um script que
ele executa. Para depurar integração, peça a saída dele em vez de buscar o
segredo. Se um teste exigir credencial, pare e explique o que falta.

Editar o `.env` às cegas (append de uma chave nova, sem ler o arquivo) também
não — proponha a linha e deixe o usuário colar.

## Stack

- Front: React 18 + Vite + Tailwind v4 + shadcn/ui (estilo base-nova, base-ui)
- Back: Express + Postgres (`server/db.js` tem fallback SQLite via sql.js)
- Deploy: docker compose (nginx → app → db)

## Comandos

| Comando | O que faz |
|---|---|
| `npm run dev` | docker (db+app) + vite com HMR na :5173 |
| `npm start` | build completo, nginx na :80 |
| `npm --prefix controle-comprovantes test` | vitest do front |
| `npm --prefix server test` | vitest do servidor |

`npm run dev` na **raiz**. Dentro de `controle-comprovantes/` o `dev` é só vite,
sem docker.

## Armadilhas conhecidas

- **Sessão morre em todo restart.** `express-session` sem store = MemoryStore.
  Todo `docker compose up --build` desloga. Pendente: `connect-pg-simple`.
- **Tokens do shadcn colidem com os antigos.** `--muted` e `--accent` no shadcn
  são cor de fundo; no tema legado eram cor de texto. O texto secundário do app
  usa `--texto-fraco`. Não reaproveite `--muted` para texto.
- **`html.dark`, não `.dark`.** O `shadcn/tailwind.css` traz o próprio bloco
  `.dark` e ele sai depois no bundle; com a mesma especificidade ele venceria.
- **Wrapper de banco liga por nome.** `pgPrepare` guarda os nomes dos
  placeholders na ordem do SQL. `Object.values` ligaria por posição e
  desalinharia (`UPDATE ... WHERE id=@id` com `id` na primeira chave).
- **Statement de transação preparado dentro do callback.** Criado antes do
  `db.transaction()`, ele pega o pool e não o client transacional — a escrita
  roda fora da transação.
- **`GET /api/despesas` filtra `status='pago'` por padrão.** Sem isso as contas
  a pagar entram no dashboard e inflam o total.
