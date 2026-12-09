# Plano: backend na Vercel + Supabase

Objetivo: tirar o app da VPS. Front e API na Vercel (mesmo domínio), banco e
imagens no Supabase. O front e o PWA estão sendo feitos em paralelo por outro
agente.

## Regras para quem executar

- **Branch:** `feat/vercel-pwa`. Não trocar de branch: outro agente trabalha
  na mesma pasta.
- **Seus arquivos:** `server/**`, `api/**`, `vercel.json`, `package.json` da
  raiz, `docs/**`. **Não tocar em `controle-comprovantes/**`.**
- Commitar só os próprios arquivos (`git add server api vercel.json ...`),
  nunca `git add -A` ou `git add .`.
- Seguir o `CLAUDE.md` da raiz: nunca ler `.env` nem credenciais. Quando
  precisar de um valor, pedir ao usuário.
- Sem travessão (—) nem en dash (–) em código, comentários ou commits.
- Cada passo termina com `npm --prefix server test` passando.

## Contrato com o front (não mudar)

O front chama só caminhos relativos `/api/...`. Manter iguais:

- Rotas, métodos e formato das respostas de `server/index.js`.
- `401` quando a sessão não é válida (o front recarrega a página no 401).
- `GET /api/despesas/:id/imagem` precisa servir algo que funcione em
  `<img src>`. Pode ser um redirect 302 para URL assinada.
- `POST /api/despesas/:id/imagem` continua recebendo `multipart/form-data`,
  campo `imagem`.

O front vai garantir que nenhuma requisição passe de ~1 MB (imagens
comprimidas para JPEG de até 1600 px antes de enviar).

## Passos

### 1. Entrada serverless

- `server/index.js` já faz `export { app }`. Criar `api/index.js` que importa e
  reexporta o `app` como handler padrão.
- Remover do caminho serverless: `app.listen`, `backup()`, `setInterval`,
  `express.static` e o `app.get('*')`. Deixar sob uma flag (ex.: só quando
  `process.env.VERCEL` não existe) para a VPS continuar funcionando até o
  corte.
- `vercel.json` na raiz:
  - build do front: `npm --prefix controle-comprovantes install && npm --prefix controle-comprovantes run build`
  - `outputDirectory`: `controle-comprovantes/dist`
  - rewrite `/api/(.*)` para a função `api/index.js`
  - rewrite de tudo que não for `/api` e não for arquivo para `/index.html` (SPA)
  - `maxDuration` da função no máximo permitido pelo plano (a IA demora)

### 2. Sessão sem memória

- Trocar `express-session` por `cookie-session`: `{ authenticated: true }`
  fica num cookie assinado com `SESSION_SECRET`.
- Cookie: `httpOnly`, `secure` em produção, `sameSite: 'lax'` (o PWA abre
  por link e `strict` pode derrubar a sessão), `maxAge` de 30 dias.
- Logout: `req.session = null`.
- Sem `SESSION_SECRET` em produção, o servidor deve recusar subir. Remover o
  fallback `'dev-secret-change-me'` quando `NODE_ENV=production`.

### 3. Rate limit persistente

`express-rate-limit` em memória não funciona em serverless (cada instância
conta do zero), e o login fica sem proteção contra força bruta.

- Tabela `rate_limit (chave text primary key, contador int, expira_em timestamptz)`.
- Store próprio para `express-rate-limit` usando essa tabela, ou um
  middleware simples com `INSERT ... ON CONFLICT DO UPDATE` atômico.
- Prioridade: `limiterLogin` e `limiterGroq`. O geral pode ficar mais folgado.
- Teste: 11 logins errados seguidos devolvem 429.

### 4. Imagens no Supabase Storage

- Bucket **privado** `comprovantes`.
- `POST /imagem`: trocar `multer({ dest })` por `multer.memoryStorage()` e
  subir o buffer para `comprovantes/<id>.jpg` com a service role key (só no
  servidor).
- `GET /imagem`: gerar URL assinada curta (ex.: 60 s) e responder 302.
- `DELETE /api/despesas/:id`: apagar o objeto também.
- Validar que `:id` é um id válido antes de montar o caminho no bucket.
- Script de migração (rodado pelo usuário) para subir `server/uploads/*.jpg`.

### 5. Banco no Supabase

- `DATABASE_URL` aponta para o **pooler** do Supabase (modo transaction,
  porta 6543).
- Armadilha conhecida: o statement de transação precisa ser preparado dentro
  do callback de `db.transaction()` (ver `CLAUDE.md`). Testar transações
  contra o pooler antes de migrar os dados.
- Fallback SQLite: desligar quando `process.env.VERCEL` existe (disco é
  efêmero, os dados sumiriam em silêncio). Sem `DATABASE_URL`, erro claro.
- **RLS ligado em todas as tabelas, sem policies.** Só o backend acessa,
  com a senha do banco. Isso fecha a API REST pública do Supabase (chave
  `anon`) para os dados financeiros.
- Migração de dados: `pg_dump` da VPS e `psql` no Supabase, rodado pelo
  usuário.

### 6. Sync automático do Sheets

- Rota `POST /api/cron/sync-planilhas` chamando `sincronizarTodasPlanilhas()`.
- Protegida por `Authorization: Bearer <CRON_SECRET>` (a Vercel manda isso
  sozinha no cron). Comparar com `timingSafeEqual`, igual ao
  `requireImportToken`.
- `crons` no `vercel.json`, 1 vez por dia.

### 7. Variáveis de ambiente na Vercel

O usuário cola no painel. Nenhuma com prefixo `VITE_`:

`DATABASE_URL`, `SESSION_SECRET`, `LOGIN_PASSWORD`, `GROQ_API_KEY`,
`GOOGLE_SHEETS_CREDENCIAL`, `NFCE_IMPORT_TOKEN`, `CRON_SECRET`,
`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `NODE_ENV=production`.

Atualizar `server/.env.example` com os nomes novos (sem valores).

## Checklist de segurança antes do deploy

- [ ] RLS ligado em todas as tabelas
- [ ] Bucket de imagens privado
- [ ] Service role key e senha do banco só no servidor
- [ ] Todas as rotas de dados com `requireAuth`
- [ ] Rate limit de login funcionando entre instâncias
- [ ] Cron e importação de NFC-e protegidos por token
- [ ] Sem fallback de `SESSION_SECRET` em produção

## Riscos

- **Timeout da IA:** documento grande pode passar do `maxDuration` do plano.
  Medir com um PDF real.
- **Cold start:** a primeira requisição depois de um tempo parado é mais lenta.
- **Limites dos planos gratuitos** (Vercel e Supabase): conferir na
  documentação atual antes de decidir.
