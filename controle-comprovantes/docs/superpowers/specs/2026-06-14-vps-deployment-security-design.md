# VPS Deployment & Security Hardening

**Date:** 2026-06-14  
**Status:** Approved  
**Scope:** Prepare controle-comprovantes for production on Hostinger VPS (IP-only, personal use)

---

## Problem

Current app is a pure frontend SPA. Two blockers for secure VPS deployment:

1. `VITE_GROQ_API_KEY` bakes into the JS bundle — anyone who opens DevTools sees the key
2. No authentication — anyone with the VPS IP can access the app

---

## Architecture

Express monolith: single Node.js process serves static React build, proxies Groq API calls, and handles session auth. PM2 manages the process. Nginx handles HTTPS termination and HTTP→HTTPS redirect.

```
Browser (HTTPS:443)
    │
    ▼
Nginx (reverse proxy + SSL termination)
    │
    ▼
Node.js / Express :3000
    ├── POST /api/login         → validates password, sets session cookie
    ├── GET  /api/logout        → destroys session
    ├── POST /api/groq/chat     → proxy → api.groq.com (chat completions)
    ├── POST /api/groq/audio    → proxy → api.groq.com (audio transcriptions)
    └── GET  /*                 → serve React static build
```

---

## Components

### `server/` (new directory)

**`server/index.js`**  
Express app:
- `express-session` with secure, httpOnly, sameSite=strict cookie
- Auth middleware: rejects non-session requests to all routes except `/api/login` and static assets
- Login route checks password from env using `crypto.timingSafeEqual` (prevents timing attacks)
- Two Groq proxy routes — forward body + auth header, stream response back
- Static file serving from `../controle-comprovantes/dist`

**`server/package.json`**  
Dependencies: `express`, `express-session`, `node-fetch` (or native fetch Node 18+), `dotenv`

**`server/.env`** (never committed)
```
GROQ_API_KEY=gsk_...
SESSION_SECRET=<64-char random hex>
LOGIN_PASSWORD=<strong password>
PORT=3000
```

### Frontend changes (`controle-comprovantes/src/App.jsx`)

- Remove `VITE_GROQ_API_KEY` usage
- Replace all direct `fetch('https://api.groq.com/...')` calls with relative URLs:
  - `fetch('/api/groq/chat', ...)` 
  - `fetch('/api/groq/audio', ...)`
- Remove Authorization header from frontend (server adds it)
- Add `LoginScreen` component: single password input, `POST /api/login`, shown when server returns 401
- On 401 from any API call → redirect to login

### `.env.example` update
```
# Server-side only (never VITE_ prefix)
GROQ_API_KEY=your_groq_key_here
SESSION_SECRET=generate_with_openssl_rand_hex_32
LOGIN_PASSWORD=your_chosen_password
PORT=3000
```

---

## Security Measures

| Layer | Measure |
|---|---|
| API key | Server env only — never in JS bundle |
| Auth | Session cookie: httpOnly, secure, sameSite=strict, 8h maxAge |
| Password check | `crypto.timingSafeEqual` — no timing leaks |
| HTTPS | Self-signed cert (OpenSSL) — encrypts all traffic |
| Firewall | UFW: allow 22, 80, 443 — deny everything else |
| Headers | Nginx adds: X-Frame-Options, X-Content-Type-Options, Referrer-Policy |
| Process | PM2 with `--no-daemon`, `pm2 startup` for reboot survival |
| Secrets | `.env` file: chmod 600, owned by deploy user only |
| Git | `.gitignore` blocks `.env`, `dist/`, `node_modules/` |

---

## File Structure After Implementation

```
bill_control/
├── controle-comprovantes/
│   ├── src/
│   │   └── App.jsx              (groq calls → /api/groq/..., LoginScreen added)
│   ├── dist/                    (vite build output, served by Express)
│   └── .env.example             (updated — no VITE_GROQ_API_KEY)
└── server/
    ├── index.js
    ├── package.json
    ├── .env                     (gitignored)
    └── .env.example
```

---

## Deployment Steps (VPS)

1. SSH into VPS, clone repo
2. `cd server && npm install`
3. `cd controle-comprovantes && npm install && npm run build`
4. Create `server/.env` with real values
5. `openssl req -x509 -nodes -days 365 -newkey rsa:2048 -keyout /etc/ssl/private/app.key -out /etc/ssl/certs/app.crt`
6. Install + configure Nginx (config provided in plan)
7. `npm install -g pm2 && pm2 start server/index.js --name bill-control`
8. `pm2 startup && pm2 save`
9. `ufw allow 22 && ufw allow 80 && ufw allow 443 && ufw enable`

---

## Out of Scope

- Domain / Let's Encrypt (no domain available)
- Multi-user accounts (personal use)
- Database migration (data stays in browser localStorage/IndexedDB)
- Docker (overkill for single-user personal VPS)
