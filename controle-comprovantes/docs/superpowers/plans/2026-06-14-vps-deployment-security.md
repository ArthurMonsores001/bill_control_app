# VPS Deployment & Security Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add Express backend proxy with session auth so GROQ_API_KEY never reaches the browser, then ship securely on Hostinger VPS with Nginx HTTPS + UFW firewall.

**Architecture:** Express monolith at `server/index.js` serves the React static build, proxies Groq API calls (injecting the key server-side), and guards all routes with session-cookie auth. Nginx terminates HTTPS with a self-signed cert and reverse-proxies to Node on :3000.

**Tech Stack:** Node.js 18+, Express 4, express-session, Nginx, PM2, UFW

---

## File Map

| File | Action | Purpose |
|---|---|---|
| `server/index.js` | Create | Express app: auth + Groq proxy + static serving |
| `server/package.json` | Create | Server dependencies |
| `server/.env.example` | Create | Template for production secrets |
| `server/.gitignore` | Create | Block `.env` and `node_modules` |
| `nginx/bill-control.conf` | Create | Nginx HTTPS config ready to copy to VPS |
| `controle-comprovantes/src/App.jsx` | Modify | Remove API key, update 4 fetch calls, add LoginScreen |
| `controle-comprovantes/.env.example` | Modify | Remove VITE_GROQ_API_KEY entry |

---

## Task 1: Server scaffold

**Files:**
- Create: `server/package.json`
- Create: `server/.gitignore`
- Create: `server/index.js`

- [ ] **Step 1: Create `server/package.json`**

```json
{
  "name": "bill-control-server",
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "start": "node index.js",
    "dev": "node --watch index.js"
  },
  "dependencies": {
    "dotenv": "^16.4.5",
    "express": "^4.19.2",
    "express-session": "^1.18.0"
  }
}
```

- [ ] **Step 2: Create `server/.gitignore`**

```
.env
node_modules/
```

- [ ] **Step 3: Create `server/.env.example`**

```
# Groq API key — never put in VITE_ prefix, stays server-only
GROQ_API_KEY=gsk_your_key_here

# 64-char random hex: openssl rand -hex 32
SESSION_SECRET=replace_with_64_char_random_hex

# Password to log into the app
LOGIN_PASSWORD=replace_with_strong_password

# Port Express listens on (Nginx proxies to this)
PORT=3000

# Set to "production" on VPS
NODE_ENV=development
```

- [ ] **Step 4: Create skeleton `server/index.js`** (just listen, confirms Node works)

```javascript
import 'dotenv/config';
import express from 'express';

const app = express();
const PORT = process.env.PORT || 3000;

app.get('/api/health', (_req, res) => res.json({ ok: true }));

app.listen(PORT, () => console.log(`[bill-control] running on :${PORT}`));
```

- [ ] **Step 5: Install dependencies and verify it starts**

```bash
cd server
npm install
node index.js
# Expected output: [bill-control] running on :3000
```

Press Ctrl+C to stop.

- [ ] **Step 6: Commit**

```bash
git add server/
git commit -m "feat: add Express server scaffold"
```

---

## Task 2: Session auth routes

**Files:**
- Modify: `server/index.js` — replace skeleton with full auth implementation

- [ ] **Step 1: Replace `server/index.js` with the full auth version**

```javascript
import 'dotenv/config';
import express from 'express';
import session from 'express-session';
import crypto from 'crypto';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();

app.set('trust proxy', 1);

app.use(session({
  secret: process.env.SESSION_SECRET || 'dev-secret-change-me',
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: 8 * 60 * 60 * 1000
  }
}));

function requireAuth(req, res, next) {
  if (req.session?.authenticated) return next();
  res.status(401).json({ error: 'Não autorizado' });
}

const hashStr = (s) => crypto.createHash('sha256').update(s).digest();

app.post('/api/login', express.json(), (req, res) => {
  const provided = String(req.body?.password ?? '');
  const expected = String(process.env.LOGIN_PASSWORD ?? '');
  const match = crypto.timingSafeEqual(hashStr(provided), hashStr(expected));
  if (!match) return res.status(401).json({ error: 'Senha incorreta' });
  req.session.authenticated = true;
  res.json({ ok: true });
});

app.post('/api/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.get('/api/auth-check', requireAuth, (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/health', (_req, res) => res.json({ ok: true }));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`[bill-control] running on :${PORT}`));
```

- [ ] **Step 2: Create `server/.env` for local dev** (do NOT commit this file)

```
GROQ_API_KEY=your_actual_groq_key
SESSION_SECRET=devsecret1234567890123456789012
LOGIN_PASSWORD=testpass123
PORT=3000
NODE_ENV=development
```

- [ ] **Step 3: Start server and test auth routes**

```bash
cd server && node index.js
```

In a second terminal:

```bash
# Should return 401
curl -s http://localhost:3000/api/auth-check
# Expected: {"error":"Não autorizado"}

# Should return 200 with cookie
curl -s -c /tmp/cookie.txt -X POST http://localhost:3000/api/login \
  -H "Content-Type: application/json" \
  -d '{"password":"testpass123"}'
# Expected: {"ok":true}

# Should return 200 using the session cookie
curl -s -b /tmp/cookie.txt http://localhost:3000/api/auth-check
# Expected: {"ok":true}

# Wrong password should return 401
curl -s -X POST http://localhost:3000/api/login \
  -H "Content-Type: application/json" \
  -d '{"password":"wrongpass"}'
# Expected: {"error":"Senha incorreta"}
```

- [ ] **Step 4: Commit**

```bash
git add server/index.js server/.env.example
git commit -m "feat: add session auth routes to Express server"
```

---

## Task 3: Groq proxy routes

**Files:**
- Modify: `server/index.js` — add two proxy routes before the `app.listen` call

- [ ] **Step 1: Add Groq chat proxy route to `server/index.js`**

Insert before the `app.listen(...)` line:

```javascript
app.post('/api/groq/chat', requireAuth, express.json({ limit: '50mb' }), async (req, res) => {
  try {
    const upstream = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + process.env.GROQ_API_KEY
      },
      body: JSON.stringify(req.body)
    });
    const data = await upstream.json();
    res.status(upstream.status).json(data);
  } catch {
    res.status(502).json({ error: 'Erro ao conectar com Groq' });
  }
});
```

- [ ] **Step 2: Add Groq audio proxy route to `server/index.js`**

Insert after the chat route, before `app.listen(...)`:

```javascript
app.post('/api/groq/audio', requireAuth, express.raw({ type: '*/*', limit: '50mb' }), async (req, res) => {
  try {
    const upstream = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + process.env.GROQ_API_KEY,
        'Content-Type': req.headers['content-type']
      },
      body: req.body
    });
    const data = await upstream.json();
    res.status(upstream.status).json(data);
  } catch {
    res.status(502).json({ error: 'Erro ao conectar com Groq' });
  }
});
```

- [ ] **Step 3: Test chat proxy with a real request**

Make sure server is running with a valid `GROQ_API_KEY` in `server/.env`, then:

```bash
curl -s -b /tmp/cookie.txt -X POST http://localhost:3000/api/groq/chat \
  -H "Content-Type: application/json" \
  -d '{"model":"meta-llama/llama-4-scout-17b-16e-instruct","messages":[{"role":"user","content":"responda só: ok"}],"max_tokens":5}'
# Expected: JSON with choices[0].message.content containing "ok"
```

- [ ] **Step 4: Commit**

```bash
git add server/index.js
git commit -m "feat: add Groq proxy routes (chat + audio)"
```

---

## Task 4: Static file serving

**Files:**
- Modify: `server/index.js` — add static file serving + SPA fallback after proxy routes

- [ ] **Step 1: Add static serving to `server/index.js`**

Insert before `app.listen(...)`:

```javascript
const DIST = join(__dirname, '../controle-comprovantes/dist');
app.use(express.static(DIST));
app.get('*', (_req, res) => res.sendFile(join(DIST, 'index.html')));
```

- [ ] **Step 2: Build the frontend**

```bash
cd controle-comprovantes && npm run build
```

Expected output ends with `✓ built in Xs` — no errors.

- [ ] **Step 3: Start server and open browser**

```bash
cd server && node index.js
```

Open `http://localhost:3000` in browser. App should load (LoginScreen not yet added, so full app shows — that is expected at this point).

- [ ] **Step 4: Commit**

```bash
git add server/index.js
git commit -m "feat: serve static React build from Express"
```

---

## Task 5: Remove API key from frontend + update fetch calls

**Files:**
- Modify: `controle-comprovantes/src/App.jsx`

There are 4 Groq fetch calls to update and 4 early-return guards to remove. All changes are in the same file.

- [ ] **Step 1: Remove `GROQ_API_KEY` constant (line 20)**

Find and delete this line:
```javascript
const GROQ_API_KEY = import.meta.env.VITE_GROQ_API_KEY || '';
```

- [ ] **Step 2: Update `analisarArquivo` — remove guard + update fetch**

Find this block (around line 322):
```javascript
async function analisarArquivo(file) {
  if (!GROQ_API_KEY) {
    throw new Error('VITE_GROQ_API_KEY não configurada no arquivo .env.');
  }
```
Replace with:
```javascript
async function analisarArquivo(file) {
```

Find this fetch call inside `analisarArquivo`:
```javascript
    resp = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + GROQ_API_KEY
      },
```
Replace with:
```javascript
    resp = await fetch('/api/groq/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
```

- [ ] **Step 3: Update `analisarPlanilha` — remove guard + update fetch**

Find:
```javascript
async function analisarPlanilha(file) {
  if (!GROQ_API_KEY) {
    throw new Error('VITE_GROQ_API_KEY não configurada no arquivo .env.');
  }
```
Replace with:
```javascript
async function analisarPlanilha(file) {
```

Find inside `analisarPlanilha`:
```javascript
    resp = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + GROQ_API_KEY
      },
```
Replace with:
```javascript
    resp = await fetch('/api/groq/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
```

- [ ] **Step 4: Update `analisarTexto` — remove guard + update fetch**

Find:
```javascript
async function analisarTexto(texto) {
  if (!GROQ_API_KEY) {
    throw new Error('VITE_GROQ_API_KEY não configurada no arquivo .env.');
  }
```
Replace with:
```javascript
async function analisarTexto(texto) {
```

Find inside `analisarTexto`:
```javascript
    resp = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + GROQ_API_KEY
      },
```
Replace with:
```javascript
    resp = await fetch('/api/groq/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
```

- [ ] **Step 5: Update `transcreverAudio` — remove guard + update fetch**

Find:
```javascript
async function transcreverAudio(blob) {
  if (!GROQ_API_KEY) {
    throw new Error('VITE_GROQ_API_KEY não configurada no arquivo .env.');
  }
```
Replace with:
```javascript
async function transcreverAudio(blob) {
```

Find inside `transcreverAudio`:
```javascript
    resp = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + GROQ_API_KEY },
      body: form
```
Replace with:
```javascript
    resp = await fetch('/api/groq/audio', {
      method: 'POST',
      body: form
```

- [ ] **Step 6: Build and verify no reference to GROQ_API_KEY remains**

```bash
cd controle-comprovantes && npm run build
```

Expected: builds successfully. Then verify:

```bash
grep -r "GROQ_API_KEY" controle-comprovantes/src/
# Expected: no output (zero matches)

grep -r "api.groq.com" controle-comprovantes/src/
# Expected: no output (zero matches)
```

- [ ] **Step 7: Commit**

```bash
git add controle-comprovantes/src/App.jsx
git commit -m "feat: move Groq calls to backend proxy, remove API key from frontend"
```

---

## Task 6: Add LoginScreen + auth state to App

**Files:**
- Modify: `controle-comprovantes/src/App.jsx`

- [ ] **Step 1: Add `LoginScreen` component**

Find this comment near line 665:
```javascript
/* ============================ componentes pequenos ============================ */
```

Insert the `LoginScreen` component immediately before it:

```javascript
/* ============================ login ============================ */

function LoginScreen({ onLogin }) {
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setErro('');
    setCarregando(true);
    try {
      const resp = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: senha })
      });
      if (resp.ok) {
        onLogin();
      } else {
        setErro('Senha incorreta.');
      }
    } catch {
      setErro('Erro de conexão. Tente novamente.');
    } finally {
      setCarregando(false);
    }
  }

  return (
    <div style={{
      minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: '#F9FAFB', fontFamily: 'system-ui, sans-serif'
    }}>
      <div style={{
        background: '#fff', border: '1px solid #E5E7EB', borderRadius: '12px',
        padding: '40px', width: '100%', maxWidth: '360px', boxShadow: '0 1px 4px #0001'
      }}>
        <h2 style={{ margin: '0 0 8px', fontSize: '18px', fontWeight: 700, color: '#16181D' }}>
          Controle de Comprovantes
        </h2>
        <p style={{ margin: '0 0 24px', fontSize: '13.5px', color: '#6B7280' }}>
          Digite a senha para continuar.
        </p>
        <form onSubmit={handleSubmit}>
          <input
            type="password"
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
            placeholder="Senha"
            autoFocus
            style={{
              width: '100%', padding: '10px 12px', border: '1px solid #D1D5DB',
              borderRadius: '8px', fontSize: '14px', boxSizing: 'border-box',
              outline: 'none', marginBottom: '12px'
            }}
          />
          {erro && (
            <p style={{ margin: '0 0 12px', fontSize: '13px', color: '#B42318' }}>{erro}</p>
          )}
          <button
            type="submit"
            disabled={carregando || !senha}
            style={{
              width: '100%', padding: '10px', background: '#16181D', color: '#fff',
              border: 'none', borderRadius: '8px', fontSize: '14px', fontWeight: 600,
              cursor: carregando || !senha ? 'not-allowed' : 'pointer',
              opacity: carregando || !senha ? 0.6 : 1
            }}
          >
            {carregando ? 'Entrando…' : 'Entrar'}
          </button>
        </form>
      </div>
    </div>
  );
}

```

- [ ] **Step 2: Add auth state to `App` function**

Find the start of the App function (line 1815):
```javascript
export default function App() {
  const [aba, setAba] = useState('dashboard');
```

Replace with:
```javascript
export default function App() {
  const [autenticado, setAutenticado] = useState(null);
  const [aba, setAba] = useState('dashboard');
```

- [ ] **Step 3: Add auth-check effect to App**

Find this useEffect (line 1822):
```javascript
  useEffect(() => {
    const d = carregarDocs();
    setDocs(Array.isArray(d) ? d : []);
    const c = carregarCats();
    setCats(Array.isArray(c) ? c : []);
    setCarregando(false);
  }, []);
```

Replace with:
```javascript
  useEffect(() => {
    fetch('/api/auth-check')
      .then((r) => {
        if (r.ok) {
          setAutenticado(true);
          const d = carregarDocs();
          setDocs(Array.isArray(d) ? d : []);
          const c = carregarCats();
          setCats(Array.isArray(c) ? c : []);
        } else {
          setAutenticado(false);
        }
      })
      .catch(() => setAutenticado(false))
      .finally(() => setCarregando(false));
  }, []);
```

- [ ] **Step 4: Add auth gate at the top of the App return**

Find the start of App's return (search for `return (` inside the App function, around line 1900+). It will look like:

```javascript
  return (
    <div>
      <style>{`
```

Replace `return (` with:

```javascript
  if (autenticado === null) return null;
  if (autenticado === false) return <LoginScreen onLogin={() => setAutenticado(true)} />;

  return (
```

- [ ] **Step 5: Build and verify**

```bash
cd controle-comprovantes && npm run build
```

Expected: builds with no errors.

Start server:
```bash
cd server && node index.js
```

Open `http://localhost:3000`. Expected: LoginScreen appears. Enter wrong password → "Senha incorreta." message. Enter `testpass123` (from dev `.env`) → app loads normally.

- [ ] **Step 6: Commit**

```bash
git add controle-comprovantes/src/App.jsx
git commit -m "feat: add LoginScreen and session auth gate to frontend"
```

---

## Task 7: Update .env.example and .gitignore

**Files:**
- Modify: `controle-comprovantes/.env.example`
- Modify: `controle-comprovantes/.gitignore`

- [ ] **Step 1: Update `controle-comprovantes/.env.example`**

Replace the entire file content with:

```
# This file is a template only — do not put real values here.
# All secrets now live in server/.env (server-side only).
# No VITE_ API keys needed anymore.
```

- [ ] **Step 2: Verify `controle-comprovantes/.gitignore` blocks dist**

Open `controle-comprovantes/.gitignore`. Confirm it contains `dist`. If not, add:
```
dist/
```

- [ ] **Step 3: Commit**

```bash
git add controle-comprovantes/.env.example controle-comprovantes/.gitignore
git commit -m "chore: remove VITE_GROQ_API_KEY from env example, verify dist ignored"
```

---

## Task 8: Nginx config file

**Files:**
- Create: `nginx/bill-control.conf`

- [ ] **Step 1: Create `nginx/` directory and config**

```bash
mkdir nginx
```

Create `nginx/bill-control.conf`:

```nginx
# Copy to: /etc/nginx/sites-available/bill-control
# Enable:  ln -s /etc/nginx/sites-available/bill-control /etc/nginx/sites-enabled/

server {
    listen 80;
    server_name _;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    server_name _;

    ssl_certificate     /etc/ssl/certs/app.crt;
    ssl_certificate_key /etc/ssl/private/app.key;
    ssl_protocols       TLSv1.2 TLSv1.3;
    ssl_ciphers         HIGH:!aNULL:!MD5;

    add_header X-Frame-Options SAMEORIGIN;
    add_header X-Content-Type-Options nosniff;
    add_header Referrer-Policy no-referrer-when-downgrade;

    # AI requests can be slow — raise timeouts
    proxy_read_timeout    120s;
    proxy_connect_timeout  10s;

    location / {
        proxy_pass         http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header   Upgrade $http_upgrade;
        proxy_set_header   Connection 'upgrade';
        proxy_set_header   Host $host;
        proxy_set_header   X-Real-IP $remote_addr;
        proxy_cache_bypass $http_upgrade;
    }
}
```

- [ ] **Step 2: Commit**

```bash
git add nginx/
git commit -m "chore: add Nginx HTTPS config for VPS deployment"
```

---

## Task 9: VPS deployment runbook

**Files:**
- Create: `DEPLOY.md`

- [ ] **Step 1: Create `DEPLOY.md` at repo root**

```markdown
# VPS Deployment (Hostinger Ubuntu)

## Prerequisites

- Ubuntu 22.04 VPS on Hostinger
- SSH access as root (or sudo user)
- Node.js 18+ installed: `curl -fsSL https://deb.nodesource.com/setup_20.x | bash - && apt install -y nodejs`
- Nginx installed: `apt install -y nginx`
- PM2 installed: `npm install -g pm2`

## 1. Clone and install

```bash
cd /opt
git clone https://github.com/YOUR_USER/bill_control.git
cd bill_control

# Install server deps
cd server && npm install && cd ..

# Build frontend
cd controle-comprovantes && npm install && npm run build && cd ..
```

## 2. Create production secrets

```bash
cd /opt/bill_control/server
cp .env.example .env
chmod 600 .env

# Generate SESSION_SECRET
openssl rand -hex 32
# Paste the output as SESSION_SECRET value in .env

nano .env
# Fill in: GROQ_API_KEY, SESSION_SECRET, LOGIN_PASSWORD, NODE_ENV=production
```

## 3. Generate self-signed SSL cert

```bash
openssl req -x509 -nodes -days 365 -newkey rsa:2048 \
  -keyout /etc/ssl/private/app.key \
  -out /etc/ssl/certs/app.crt \
  -subj "/C=BR/ST=State/L=City/O=Personal/CN=localhost"

chmod 600 /etc/ssl/private/app.key
```

## 4. Configure Nginx

```bash
cp /opt/bill_control/nginx/bill-control.conf /etc/nginx/sites-available/bill-control
ln -s /etc/nginx/sites-available/bill-control /etc/nginx/sites-enabled/bill-control
rm -f /etc/nginx/sites-enabled/default

nginx -t
# Expected: syntax is ok / test is successful

systemctl restart nginx
```

## 5. Start app with PM2

```bash
cd /opt/bill_control/server
pm2 start index.js --name bill-control
pm2 startup
# Copy and run the command it outputs
pm2 save
```

## 6. Firewall

```bash
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable
ufw status
```

## 7. Verify

Open `https://YOUR_VPS_IP` in browser.
Browser shows SSL warning (self-signed) — click Advanced → Proceed.
LoginScreen appears. Enter your password. App loads.

## Updating the app

```bash
cd /opt/bill_control
git pull
cd controle-comprovantes && npm run build && cd ..
pm2 restart bill-control
```
```

- [ ] **Step 2: Commit**

```bash
git add DEPLOY.md
git commit -m "docs: add VPS deployment runbook"
```

---

## Task 10: Final smoke test (local end-to-end)

- [ ] **Step 1: Full local build**

```bash
cd controle-comprovantes && npm run build
```

- [ ] **Step 2: Start server in production-like mode**

```bash
cd server && NODE_ENV=production node index.js
```

- [ ] **Step 3: Verify 401 without session**

```bash
curl -s http://localhost:3000/api/auth-check
# Expected: {"error":"Não autorizado"}

curl -s http://localhost:3000/api/groq/chat \
  -X POST -H "Content-Type: application/json" -d '{}'
# Expected: {"error":"Não autorizado"}
```

- [ ] **Step 4: Login and verify session works**

```bash
curl -s -c /tmp/ck.txt -X POST http://localhost:3000/api/login \
  -H "Content-Type: application/json" \
  -d '{"password":"YOUR_PASSWORD_FROM_ENV"}'
# Expected: {"ok":true}

curl -s -b /tmp/ck.txt http://localhost:3000/api/auth-check
# Expected: {"ok":true}
```

- [ ] **Step 5: Confirm no API key in JS bundle**

```bash
grep -r "gsk_" controle-comprovantes/dist/
# Expected: no output

grep -r "GROQ_API_KEY" controle-comprovantes/dist/
# Expected: no output
```

- [ ] **Step 6: Final commit**

```bash
git add -A
git status
# Verify no .env files are staged before committing
git commit -m "feat: VPS deployment security hardening complete"
```
