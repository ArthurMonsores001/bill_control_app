# VPS Deployment (Hostinger Ubuntu)

## Opção 1: Docker (recomendado)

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

## Opção 2: Manual (PM2 + Node)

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