# Deploy

## Opção 1: Vercel + Supabase (recomendado)

Front e API na Vercel, no mesmo domínio. Banco e imagens no Supabase. HTTPS
vem pronto, então o app instala no celular como PWA.

### 1. Supabase

1. Crie um projeto.
2. **Banco:** em *Connect*, copie a string do **pooler em modo transaction**
   (porta 6543). Ela vira `DATABASE_URL`.
3. **TLS:** em *Database Settings*, ligue *Enforce SSL* e baixe o certificado.
   O conteúdo do `.crt` vira `DATABASE_SSL_CA`. Não coloque `sslmode` na URL.
4. **Imagens:** em *Storage*, crie o bucket `comprovantes` como **privado**.
5. Em *Project Settings > API*, copie a URL do projeto (`SUPABASE_URL`) e a
   `service_role` key (`SUPABASE_SERVICE_ROLE_KEY`). Essa chave ignora RLS:
   só no painel da Vercel, nunca no front nem no repositório.

As tabelas são criadas pelo app na primeira requisição, já com RLS ligado.

### 2. Vercel

1. Importe o repositório. O `vercel.json` já define build, rotas e cron.
2. Em *Environment Variables*, cadastre:
   `DATABASE_URL`, `DATABASE_SSL_CA`, `SESSION_SECRET` (`openssl rand -hex 32`),
   `LOGIN_PASSWORD`, `GROQ_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`,
   `CRON_SECRET` (`openssl rand -hex 32`), `GOOGLE_SHEETS_CREDENCIAL`,
   `NFCE_IMPORT_TOKEN`, `NODE_ENV=production`.
3. Faça o deploy e abra a URL. Faça login uma vez para o app criar as tabelas.

### 3. Migrar os dados da VPS

Na VPS, exporte só os dados (as tabelas já existem no Supabase):

```bash
docker compose exec -T db pg_dump -U billcontrol --data-only \
  --table=despesas --table=categorias --table=planilhas billcontrol > dados.sql
psql "<URL do Session pooler, porta 5432>" -f dados.sql
```

Use o **Session pooler** (porta 5432) para importar, não a `DATABASE_URL` do
app (porta 6543). O dump do `pg_dump` zera o `search_path` da conexão; no
Transaction pooler essa conexão volta para o pool e o app passa a falhar com
`no schema has been selected to create in`. Se acontecer, encerre as conexões
do pooler no SQL Editor:

```sql
select pg_terminate_backend(pid) from pg_stat_activity
where usename = 'postgres' and application_name = 'Supavisor';
```

Imagens dos comprovantes (rode onde estiver a pasta `uploads`):

```bash
cd server
SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node migrar-imagens.js ./uploads
```

### Limites conhecidos

- A função tem `maxDuration` de 60 s. Documento muito grande pode estourar o
  tempo da IA.
- O corpo da requisição na Vercel vai até ~4,5 MB. O front já comprime imagens
  antes de enviar.
- O cron roda 1 vez por dia (09:00 UTC).
- Sair do app apaga o cookie no navegador, mas um cookie copiado antes continua
  válido até expirar (30 dias). Para derrubar todas as sessões, troque o
  `SESSION_SECRET`.

---

## Opção 2: VPS com Docker

```bash
cd /opt
git clone https://github.com/ArthurMonsores001/bill_control_app.git bill_control
cd bill_control

# Configurar variáveis
cp server/.env.example .env
nano .env  # preencher GROQ_API_KEY, SESSION_SECRET, LOGIN_PASSWORD, DB_PASSWORD
# Obrigatório definir DB_PASSWORD. Sem ele o banco sobe com a senha padrão "changeme".

# Gerar certificados SSL (dev) ou usar Let's Encrypt
bash nginx/gen-ssl.sh

# Iniciar
docker compose up -d --build
```

Atualizar: `git pull && docker compose up -d --build`

---

## Opção 3: VPS manual (PM2 + Node)

### Prerequisites

- Ubuntu 22.04 VPS na Hostinger
- Acesso SSH como root (ou usuário sudo)
- Node.js 20 instalado: `curl -fsSL https://deb.nodesource.com/setup_20.x | bash - && apt install -y nodejs`
- Nginx instalado: `apt install -y nginx`
- PM2 instalado: `npm install -g pm2`

### 1. Clonar e instalar

```bash
cd /opt
git clone https://github.com/ArthurMonsores001/bill_control_app.git bill_control
cd bill_control

# Instalar dependências do servidor
cd server && npm install && cd ..

# Build do frontend
cd controle-comprovantes && npm install && npm run build && cd ..
```

### 2. Criar segredos de produção

```bash
cd /opt/bill_control/server
cp .env.example .env
chmod 600 .env

# Gerar SESSION_SECRET
openssl rand -hex 32
# Copie o output e cole como valor de SESSION_SECRET no .env

nano .env
# Preencher: GROQ_API_KEY, SESSION_SECRET, LOGIN_PASSWORD, NODE_ENV=production
```

### 3. Gerar certificado SSL self-signed

```bash
openssl req -x509 -nodes -days 365 -newkey rsa:2048 \
  -keyout /etc/ssl/private/app.key \
  -out /etc/ssl/certs/app.crt \
  -subj "/C=BR/ST=State/L=City/O=Personal/CN=localhost"

chmod 600 /etc/ssl/private/app.key
```

### 4. Configurar Nginx

```bash
cp /opt/bill_control/nginx/bill-control.conf /etc/nginx/sites-available/bill-control
ln -s /etc/nginx/sites-available/bill-control /etc/nginx/sites-enabled/bill-control
rm -f /etc/nginx/sites-enabled/default

nginx -t
# Expected: syntax is ok / test is successful

systemctl restart nginx
```

### 5. Iniciar app com PM2

```bash
cd /opt/bill_control/server
pm2 start index.js --name bill-control
pm2 startup
# Copie e execute o comando que aparecer
pm2 save
```

### 6. Firewall

```bash
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable
ufw status
```

### 7. Verificar

Abra `https://SEU_IP_VPS` no browser.
O browser mostrará aviso SSL (certificado self-signed). Clique em Avançado e depois em Prosseguir.
A tela de login aparece. Digite sua senha. O app carrega.

### Atualizando o app

```bash
cd /opt/bill_control
git pull
cd controle-comprovantes && npm run build && cd ..
pm2 restart bill-control
```