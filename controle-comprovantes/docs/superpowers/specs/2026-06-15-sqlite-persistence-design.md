# SQLite Persistence Migration Design

**Date:** 2026-06-15  
**Status:** Approved  
**Scope:** Migrate expense data and images from browser localStorage/IndexedDB to SQLite on the Express server

---

## Problem

Data currently lives in the browser (localStorage for expenses/categories, IndexedDB for images). This means:
- Data is lost if the browser cache is cleared
- Data is not accessible from other devices
- No true persistence — the VPS serves the app but doesn't own the data

---

## Architecture

Express server gains a SQLite database (`data/db.sqlite`) and a file upload directory (`uploads/`). All CRUD operations move from client-side storage to REST API calls. Frontend replaces localStorage/IndexedDB operations with fetch calls to the new routes.

```
Browser
  └── fetch /api/despesas/*     → Express → SQLite (data/db.sqlite)
  └── fetch /api/categorias/*   → Express → SQLite
  └── fetch /api/despesas/:id/imagem → Express → uploads/<id>.jpg
```

---

## Database Schema

Two tables in `server/data/db.sqlite`:

```sql
CREATE TABLE IF NOT EXISTS despesas (
  id           TEXT PRIMARY KEY,
  data         TEXT,
  descricao    TEXT,
  beneficiario TEXT,
  tipo_documento   TEXT,
  forma_pagamento  TEXT,
  categoria    TEXT,
  valor        REAL,
  observacao   TEXT,
  confianca    TEXT,
  perfil       TEXT,
  tem_imagem   INTEGER DEFAULT 0,
  tipo_arquivo TEXT,
  criado_em    TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS categorias (
  id   TEXT PRIMARY KEY,
  nome TEXT NOT NULL,
  cor  TEXT NOT NULL
);
```

Images stored as files: `server/uploads/<id>.jpg` — not in the database (avoids blob storage overhead).

---

## API Routes (all behind requireAuth)

| Method | Path | Description |
|---|---|---|
| GET | /api/despesas | List all expenses, ordered by data DESC |
| POST | /api/despesas | Create expense (JSON body) |
| PUT | /api/despesas/:id | Update expense fields |
| DELETE | /api/despesas/:id | Delete expense + its image file |
| GET | /api/despesas/:id/imagem | Stream image file |
| POST | /api/despesas/:id/imagem | Upload image (multipart, multer) |
| GET | /api/categorias | List custom categories |
| POST | /api/categorias | Create category |
| DELETE | /api/categorias/:id | Delete category |
| POST | /api/migrate | One-time import of localStorage dump |

---

## Server Changes (`server/index.js`)

New dependencies:
- `better-sqlite3` — synchronous SQLite driver, zero config
- `multer` — multipart file upload handling

New setup on startup:
```javascript
// Create data/ and uploads/ directories if missing
// Open SQLite db and run CREATE TABLE IF NOT EXISTS
```

All new routes placed before the static file serving block, after existing Groq proxy routes.

---

## Frontend Changes (`controle-comprovantes/src/App.jsx`)

### Replaced functions

| Old (localStorage/IndexedDB) | New (API) |
|---|---|
| `carregarDocs()` | `GET /api/despesas` on mount |
| `salvarDocs(docs)` | removed — each mutation calls API |
| `adicionarDespesa(doc)` | `POST /api/despesas` + `POST /api/despesas/:id/imagem` |
| `excluirDespesa(id)` | `DELETE /api/despesas/:id` |
| `editarDespesa(id, campos)` | `PUT /api/despesas/:id` |
| `obterImagem(id)` | `GET /api/despesas/:id/imagem` |
| `salvarImagem(id, blob)` | `POST /api/despesas/:id/imagem` |
| `excluirImagem(id)` | called automatically on DELETE |
| `carregarCats()` | `GET /api/categorias` on mount |
| `salvarCats(cats)` | replaced by `POST /api/categorias` per new category |
| `criarCategoria(nome)` | `POST /api/categorias` |

### Auth check update

The existing `useEffect` that calls `/api/auth-check` is extended to also load expenses and categories from the API when authenticated.

### Image display

`obterImagem(id)` currently returns a Blob from IndexedDB. New version fetches `/api/despesas/:id/imagem` and creates an object URL. Same interface, different source.

---

## Migration Flow

One-time migration from browser → server:

1. App detects localStorage has data (`comprovantes-docs-v1` key exists and non-empty)
2. Shows banner: "Você tem dados locais. Migrar para o servidor?"
3. User clicks "Migrar" → app reads localStorage + IndexedDB blobs
4. Sends `POST /api/migrate` with `{ despesas: [...], categorias: [...] }`
5. For each despesa with image: sends `POST /api/despesas/:id/imagem`
6. Server inserts all records, skipping duplicate IDs
7. On success: clears localStorage + IndexedDB, shows toast "Migração concluída"

The `/api/migrate` endpoint uses `INSERT OR IGNORE` to be idempotent (safe to call multiple times).

---

## File Structure After Implementation

```
server/
├── index.js          (updated: SQLite init + 9 new routes)
├── data/
│   └── db.sqlite     (created at runtime, gitignored)
└── uploads/          (created at runtime, gitignored)
```

Add to `server/.gitignore`:
```
data/
uploads/
```

---

## Out of Scope

- Full-text search on expenses
- Pagination (all expenses loaded at once, same as current behavior)
- User accounts (single-user personal app)
- Image thumbnails or resizing (images served as-is)
