# Plano de Implementação — Persistência SQLite

> **Para agentes:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) ou superpowers:executing-plans para executar este plano tarefa a tarefa. Steps usam syntax de checkbox (`- [ ]`) para tracking.

**Objetivo:** Migrar persistência de despesas e imagens do localStorage/IndexedDB do browser para SQLite no servidor Express + sistema de upload de arquivos.

**Arquitetura:** `better-sqlite3` no servidor com duas tabelas (despesas, categorias). Imagens salvas como arquivos em `server/uploads/`. Frontend substitui todas as operações locais por chamadas REST. Banner de migração única para importar dados do browser antigo.

**Tech Stack:** Node.js 18+, better-sqlite3, multer, React 18, Vite

---

## Mapa de Arquivos

| Arquivo | Ação | Responsabilidade |
|---|---|---|
| `server/db.js` | Criar | Inicializa banco SQLite e cria tabelas |
| `server/index.js` | Modificar | Adicionar 9 rotas novas (CRUD + imagens + migração) |
| `server/package.json` | Modificar | Adicionar better-sqlite3 e multer |
| `server/.gitignore` | Modificar | Ignorar data/ e uploads/ |
| `controle-comprovantes/src/App.jsx` | Modificar | Substituir localStorage/IndexedDB por chamadas API |

---

## Tarefa 1: Instalar dependências e criar server/db.js

**Arquivos:**
- Modificar: `server/package.json`
- Criar: `server/db.js`
- Modificar: `server/.gitignore`

- [ ] **Passo 1: Adicionar dependências ao `server/package.json`**

Substituir a seção `"dependencies"` por:

```json
"dependencies": {
  "better-sqlite3": "^9.4.3",
  "dotenv": "^16.4.5",
  "express": "^4.19.2",
  "express-session": "^1.18.0",
  "multer": "^1.4.5-lts.1"
}
```

- [ ] **Passo 2: Instalar as dependências**

```bash
cd server && npm install
```

Verificar output: deve mostrar `better-sqlite3` e `multer` instalados sem erros.

- [ ] **Passo 3: Criar `server/db.js`**

```javascript
import Database from 'better-sqlite3';
import { mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

mkdirSync(join(__dirname, 'data'), { recursive: true });
mkdirSync(join(__dirname, 'uploads'), { recursive: true });

const db = new Database(join(__dirname, 'data/db.sqlite'));

db.exec(`
  CREATE TABLE IF NOT EXISTS despesas (
    id               TEXT PRIMARY KEY,
    data             TEXT,
    descricao        TEXT,
    beneficiario     TEXT,
    tipo_documento   TEXT,
    forma_pagamento  TEXT,
    categoria        TEXT,
    valor            REAL,
    observacao       TEXT,
    confianca        TEXT,
    perfil           TEXT,
    tem_imagem       INTEGER DEFAULT 0,
    tipo_arquivo     TEXT,
    criado_em        TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS categorias (
    id   TEXT PRIMARY KEY,
    nome TEXT NOT NULL,
    cor  TEXT NOT NULL
  );
`);

export default db;
```

- [ ] **Passo 4: Adicionar data/ e uploads/ ao `server/.gitignore`**

O arquivo atual contém `.env` e `node_modules/`. Adicionar duas linhas:

```
.env
node_modules/
data/
uploads/
```

- [ ] **Passo 5: Verificar que o módulo carrega sem erro**

```bash
cd server && node --input-type=module <<< "import db from './db.js'; console.log('OK', db.name);"
```

Saída esperada: `OK` seguido do caminho do arquivo sqlite.

- [ ] **Passo 6: Commit**

```bash
git add server/package.json server/package-lock.json server/db.js server/.gitignore
git commit -m "feat: adicionar SQLite (better-sqlite3) e multer ao servidor"
```

---

## Tarefa 2: Rotas CRUD de despesas

**Arquivos:**
- Modificar: `server/index.js`

- [ ] **Passo 1: Adicionar imports ao topo de `server/index.js`**

Após os imports existentes, adicionar:

```javascript
import db from './db.js';
import multer from 'multer';
import { existsSync, unlinkSync, renameSync } from 'fs';
import { join } from 'path';
```

Atenção: `dirname` e `join` já podem estar importados de `'path'`. Verificar e consolidar:

```javascript
import { dirname, join } from 'path';
```

- [ ] **Passo 2: Adicionar configuração do multer**

Logo após os imports, antes do `const app = express()`:

```javascript
const UPLOADS = join(dirname(fileURLToPath(import.meta.url)), 'uploads');
const upload = multer({ dest: UPLOADS, limits: { fileSize: 10 * 1024 * 1024 } });
```

- [ ] **Passo 3: Adicionar as 4 rotas CRUD de despesas**

Inserir ANTES da linha `const DIST = join(...)` (que serve os arquivos estáticos):

```javascript
// ==================== despesas ====================

app.get('/api/despesas', requireAuth, (_req, res) => {
  const rows = db.prepare('SELECT * FROM despesas ORDER BY data DESC, criado_em DESC').all();
  res.json(rows.map(r => ({ ...r, tem_imagem: r.tem_imagem === 1 })));
});

app.post('/api/despesas', requireAuth, express.json({ limit: '1mb' }), (req, res) => {
  const d = req.body;
  db.prepare(`
    INSERT INTO despesas (id, data, descricao, beneficiario, tipo_documento,
      forma_pagamento, categoria, valor, observacao, confianca, perfil, tem_imagem, tipo_arquivo)
    VALUES (@id, @data, @descricao, @beneficiario, @tipo_documento,
      @forma_pagamento, @categoria, @valor, @observacao, @confianca, @perfil, @tem_imagem, @tipo_arquivo)
  `).run({
    id: d.id, data: d.data || null, descricao: d.descricao || null,
    beneficiario: d.beneficiario || null, tipo_documento: d.tipo_documento || null,
    forma_pagamento: d.forma_pagamento || null, categoria: d.categoria || null,
    valor: typeof d.valor === 'number' ? d.valor : null,
    observacao: d.observacao || null, confianca: d.confianca || 'media',
    perfil: d.perfil || null, tem_imagem: d.tem_imagem ? 1 : 0,
    tipo_arquivo: d.tipo_arquivo || null
  });
  res.json({ ok: true });
});

app.put('/api/despesas/:id', requireAuth, express.json({ limit: '1mb' }), (req, res) => {
  const d = req.body;
  db.prepare(`
    UPDATE despesas SET
      data=@data, descricao=@descricao, beneficiario=@beneficiario,
      tipo_documento=@tipo_documento, forma_pagamento=@forma_pagamento,
      categoria=@categoria, valor=@valor, observacao=@observacao,
      confianca=@confianca, perfil=@perfil, tem_imagem=@tem_imagem, tipo_arquivo=@tipo_arquivo
    WHERE id=@id
  `).run({
    id: req.params.id,
    data: d.data || null, descricao: d.descricao || null,
    beneficiario: d.beneficiario || null, tipo_documento: d.tipo_documento || null,
    forma_pagamento: d.forma_pagamento || null, categoria: d.categoria || null,
    valor: typeof d.valor === 'number' ? d.valor : null,
    observacao: d.observacao || null, confianca: d.confianca || 'media',
    perfil: d.perfil || null, tem_imagem: d.tem_imagem ? 1 : 0,
    tipo_arquivo: d.tipo_arquivo || null
  });
  res.json({ ok: true });
});

app.delete('/api/despesas/:id', requireAuth, (req, res) => {
  const { id } = req.params;
  db.prepare('DELETE FROM despesas WHERE id=?').run(id);
  try { unlinkSync(join(UPLOADS, id + '.jpg')); } catch {}
  res.json({ ok: true });
});
```

- [ ] **Passo 4: Verificar sintaxe**

```bash
cd server && node --check index.js && echo "SINTAXE OK"
```

Saída esperada: `SINTAXE OK`

- [ ] **Passo 5: Commit**

```bash
git add server/index.js
git commit -m "feat: rotas CRUD de despesas no servidor"
```

---

## Tarefa 3: Rotas de imagem

**Arquivos:**
- Modificar: `server/index.js`

- [ ] **Passo 1: Adicionar as 2 rotas de imagem**

Inserir logo após o bloco `app.delete('/api/despesas/:id', ...)` e antes de `// ==================== despesas ====================` no passo anterior (adicionar depois do DELETE):

```javascript
// ==================== imagens ====================

app.get('/api/despesas/:id/imagem', requireAuth, (req, res) => {
  const imgPath = join(UPLOADS, req.params.id + '.jpg');
  if (!existsSync(imgPath)) return res.status(404).json({ error: 'Imagem não encontrada' });
  res.sendFile(imgPath);
});

app.post('/api/despesas/:id/imagem', requireAuth, upload.single('imagem'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Nenhum arquivo enviado' });
  const dest = join(UPLOADS, req.params.id + '.jpg');
  renameSync(req.file.path, dest);
  db.prepare('UPDATE despesas SET tem_imagem=1 WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});
```

- [ ] **Passo 2: Verificar sintaxe**

```bash
cd server && node --check index.js && echo "SINTAXE OK"
```

- [ ] **Passo 3: Commit**

```bash
git add server/index.js
git commit -m "feat: rotas de upload e download de imagens"
```

---

## Tarefa 4: Rotas de categorias

**Arquivos:**
- Modificar: `server/index.js`

- [ ] **Passo 1: Adicionar as 3 rotas de categorias**

Inserir após o bloco de imagens:

```javascript
// ==================== categorias ====================

app.get('/api/categorias', requireAuth, (_req, res) => {
  res.json(db.prepare('SELECT * FROM categorias ORDER BY rowid ASC').all());
});

app.post('/api/categorias', requireAuth, express.json(), (req, res) => {
  const { id, nome, cor } = req.body;
  db.prepare('INSERT OR IGNORE INTO categorias (id, nome, cor) VALUES (?, ?, ?)').run(id, nome, cor);
  res.json({ ok: true });
});

app.delete('/api/categorias/:id', requireAuth, (req, res) => {
  db.prepare('DELETE FROM categorias WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});
```

- [ ] **Passo 2: Verificar sintaxe e commit**

```bash
cd server && node --check index.js && echo "SINTAXE OK"
git add server/index.js
git commit -m "feat: rotas CRUD de categorias"
```

---

## Tarefa 5: Rota de migração

**Arquivos:**
- Modificar: `server/index.js`

- [ ] **Passo 1: Adicionar rota POST /api/migrate**

Inserir após o bloco de categorias:

```javascript
// ==================== migração ====================

app.post('/api/migrate', requireAuth, express.json({ limit: '50mb' }), (req, res) => {
  const { despesas = [], categorias = [] } = req.body;

  const insD = db.prepare(`
    INSERT OR IGNORE INTO despesas (id, data, descricao, beneficiario, tipo_documento,
      forma_pagamento, categoria, valor, observacao, confianca, perfil, tem_imagem, tipo_arquivo)
    VALUES (@id, @data, @descricao, @beneficiario, @tipo_documento,
      @forma_pagamento, @categoria, @valor, @observacao, @confianca, @perfil, @tem_imagem, @tipo_arquivo)
  `);
  const insC = db.prepare('INSERT OR IGNORE INTO categorias (id, nome, cor) VALUES (?, ?, ?)');

  db.transaction(() => {
    for (const d of despesas) {
      insD.run({
        id: d.id, data: d.data || null, descricao: d.descricao || null,
        beneficiario: d.beneficiario || null, tipo_documento: d.tipo_documento || null,
        forma_pagamento: d.forma_pagamento || null, categoria: d.categoria || null,
        valor: typeof d.valor === 'number' ? d.valor : null,
        observacao: d.observacao || null, confianca: d.confianca || 'media',
        perfil: d.perfil || null, tem_imagem: d.tem_imagem ? 1 : 0,
        tipo_arquivo: d.tipo_arquivo || null
      });
    }
    for (const c of categorias) insC.run(c.id, c.nome, c.cor);
  })();

  res.json({ ok: true, despesas: despesas.length, categorias: categorias.length });
});
```

- [ ] **Passo 2: Verificar sintaxe e commit**

```bash
cd server && node --check index.js && echo "SINTAXE OK"
git add server/index.js
git commit -m "feat: rota de migração do localStorage para SQLite"
```

---

## Tarefa 6: Frontend — carregar dados via API

**Arquivos:**
- Modificar: `controle-comprovantes/src/App.jsx`

- [ ] **Passo 1: Substituir o useEffect de carregamento inicial**

Encontrar o useEffect que começa em (aprox. linha 1880):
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

Substituir por:

```javascript
  useEffect(() => {
    fetch('/api/auth-check')
      .then(async (r) => {
        if (r.ok) {
          setAutenticado(true);
          const [despesas, categorias] = await Promise.all([
            fetch('/api/despesas').then(r => r.json()).catch(() => []),
            fetch('/api/categorias').then(r => r.json()).catch(() => [])
          ]);
          setDocs(Array.isArray(despesas) ? despesas : []);
          setCats(Array.isArray(categorias) ? categorias : []);
        } else {
          setAutenticado(false);
        }
      })
      .catch(() => setAutenticado(false))
      .finally(() => setCarregando(false));
  }, []);
```

- [ ] **Passo 2: Build para verificar**

```bash
cd controle-comprovantes && npm run build
```

Saída esperada: `✓ built in Xs` sem erros.

- [ ] **Passo 3: Commit**

```bash
git add controle-comprovantes/src/App.jsx
git commit -m "feat: carregar despesas e categorias via API no mount"
```

---

## Tarefa 7: Frontend — mutations assíncronas

**Arquivos:**
- Modificar: `controle-comprovantes/src/App.jsx`

- [ ] **Passo 1: Substituir `adicionarDespesa`**

Encontrar (aprox. linha 1927):
```javascript
  const adicionarDespesa = (docIn) => {
    const { imagemBlob, ...doc } = docIn;
    if (imagemBlob) {
      doc.tem_imagem = true;
      salvarImagem(doc.id, imagemBlob).catch(() => {});
    }
    setDocs((prev) => {
      const novos = [doc, ...prev];
      salvarDocs(novos);
      return novos;
    });
  };
```

Substituir por:

```javascript
  const adicionarDespesa = async (docIn) => {
    const { imagemBlob, ...doc } = docIn;
    if (imagemBlob) doc.tem_imagem = true;
    try {
      await fetch('/api/despesas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(doc)
      });
      if (imagemBlob) {
        const form = new FormData();
        form.append('imagem', imagemBlob, 'imagem.jpg');
        await fetch(`/api/despesas/${doc.id}/imagem`, { method: 'POST', body: form });
      }
      setDocs((prev) => [doc, ...prev]);
    } catch {
      setToast('Erro ao salvar despesa');
    }
  };
```

- [ ] **Passo 2: Substituir `editarDespesa`**

Encontrar:
```javascript
  const editarDespesa = (id, dadosIn) => {
    const { imagemBlob, ...dados } = dadosIn;
    if (imagemBlob) {
      dados.tem_imagem = true;
      salvarImagem(id, imagemBlob).catch(() => {});
    }
    setDocs((prev) => {
      const novos = prev.map((d) => d.id === id ? { ...d, ...dados } : d);
      salvarDocs(novos);
      return novos;
    });
    setToast('Despesa atualizada');
  };
```

Substituir por:

```javascript
  const editarDespesa = async (id, dadosIn) => {
    const { imagemBlob, ...dados } = dadosIn;
    if (imagemBlob) dados.tem_imagem = true;
    try {
      await fetch(`/api/despesas/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(dados)
      });
      if (imagemBlob) {
        const form = new FormData();
        form.append('imagem', imagemBlob, 'imagem.jpg');
        await fetch(`/api/despesas/${id}/imagem`, { method: 'POST', body: form });
      }
      setDocs((prev) => prev.map((d) => d.id === id ? { ...d, ...dados } : d));
      setToast('Despesa atualizada');
    } catch {
      setToast('Erro ao atualizar despesa');
    }
  };
```

- [ ] **Passo 3: Substituir `excluirDespesa`**

Encontrar:
```javascript
  const excluirDespesa = (id) => {
    excluirImagem(id).catch(() => {});
    setDocs((prev) => {
      const novos = prev.filter((d) => d.id !== id);
      salvarDocs(novos);
      return novos;
    });
    setToast('Despesa excluída');
  };
```

Substituir por:

```javascript
  const excluirDespesa = async (id) => {
    try {
      await fetch(`/api/despesas/${id}`, { method: 'DELETE' });
      setDocs((prev) => prev.filter((d) => d.id !== id));
      setToast('Despesa excluída');
    } catch {
      setToast('Erro ao excluir despesa');
    }
  };
```

- [ ] **Passo 4: Substituir `criarCategoria`**

Encontrar:
```javascript
  const criarCategoria = (nome) => {
    const existente = cats.find((c) => c.nome.toLowerCase() === nome.toLowerCase());
    if (existente) return existente.id;
    const id = 'cat-' + novoId();
    setCats((prev) => {
      const novos = [...prev, { id, nome, cor: PALETA_CATS[prev.length % PALETA_CATS.length] }];
      salvarCats(novos);
      return novos;
    });
    return id;
  };
```

Substituir por:

```javascript
  const criarCategoria = async (nome) => {
    const existente = cats.find((c) => c.nome.toLowerCase() === nome.toLowerCase());
    if (existente) return existente.id;
    const id = 'cat-' + novoId();
    const cor = PALETA_CATS[cats.length % PALETA_CATS.length];
    try {
      await fetch('/api/categorias', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, nome, cor })
      });
      setCats((prev) => [...prev, { id, nome, cor }]);
    } catch {
      setToast('Erro ao criar categoria');
    }
    return id;
  };
```

- [ ] **Passo 5: Build para verificar**

```bash
cd controle-comprovantes && npm run build
```

Saída esperada: `✓ built in Xs` sem erros.

- [ ] **Passo 6: Commit**

```bash
git add controle-comprovantes/src/App.jsx
git commit -m "feat: mutations de despesas e categorias via API"
```

---

## Tarefa 8: Frontend — VisorComprovante via API

**Arquivos:**
- Modificar: `controle-comprovantes/src/App.jsx`

- [ ] **Passo 1: Simplificar o componente `VisorComprovante`**

Encontrar (aprox. linha 1612):
```javascript
function VisorComprovante({ docId, titulo, onFechar }) {
  const [url, setUrl] = useState('');
  const [erro, setErro] = useState('');

  useEffect(() => {
    let u = '';
    let ativo = true;
    obterImagem(docId).then((blob) => {
      if (!ativo) return;
      if (!blob) { setErro('Comprovante não encontrado neste navegador.'); return; }
      u = URL.createObjectURL(blob);
      setUrl(u);
    }).catch(() => { if (ativo) setErro('Erro ao carregar o comprovante.'); });
    return () => { ativo = false; if (u) URL.revokeObjectURL(u); };
  }, [docId]);
```

Substituir pelo bloco acima (apenas o início da função + useEffect) por:

```javascript
function VisorComprovante({ docId, titulo, onFechar }) {
  const url = `/api/despesas/${docId}/imagem`;
  const [erro, setErro] = useState('');
```

E no JSX do `VisorComprovante`, encontrar onde `url` é usado. Deve haver algo como:
```jsx
{url ? <img src={url} ... /> : <span className="visor-erro">{erro}</span>}
```

Manter o `<img src={url} ...>` mas adicionar `onError={() => setErro('Imagem não encontrada')}`:
```jsx
{!erro
  ? <img src={url} alt={titulo || 'Comprovante'} onError={() => setErro('Imagem não disponível')} ... />
  : <span className="visor-erro">{erro}</span>
}
```

- [ ] **Passo 2: Verificar a área do JSX do VisorComprovante**

Ler o arquivo em torno da linha 1634 para ver o JSX exato e garantir que a mudança está correta:

```bash
# No terminal, verificar se o build passa
cd controle-comprovantes && npm run build
```

Saída esperada: `✓ built in Xs` sem erros.

- [ ] **Passo 3: Commit**

```bash
git add controle-comprovantes/src/App.jsx
git commit -m "feat: VisorComprovante busca imagem via API"
```

---

## Tarefa 9: Frontend — banner de migração

**Arquivos:**
- Modificar: `controle-comprovantes/src/App.jsx`

- [ ] **Passo 1: Adicionar estado de migração ao App**

Na função App, logo após o estado `autenticado`:
```javascript
  const [autenticado, setAutenticado] = useState(null);
  const [migrando, setMigrando] = useState(false);
```

Verificar se `temDadosLocais` precisa ser detectado. Adicionar também:
```javascript
  const [temDadosLocais, setTemDadosLocais] = useState(false);
```

- [ ] **Passo 2: Detectar dados locais no useEffect**

No useEffect de auth-check, após `setDocs(...)` e `setCats(...)`, adicionar:

```javascript
          const dadosLocais = localStorage.getItem('comprovantes-docs-v1');
          if (dadosLocais) {
            try {
              const parsed = JSON.parse(dadosLocais);
              if (Array.isArray(parsed) && parsed.length > 0) setTemDadosLocais(true);
            } catch {}
          }
```

- [ ] **Passo 3: Adicionar função de migração ao App**

Após as funções `adicionarDespesa`, `editarDespesa`, `excluirDespesa`:

```javascript
  const executarMigracao = async () => {
    setMigrando(true);
    try {
      const rawDocs = localStorage.getItem('comprovantes-docs-v1');
      const rawCats = localStorage.getItem('comprovantes-cats-v1');
      const despesas = rawDocs ? JSON.parse(rawDocs) : [];
      const categorias = rawCats ? JSON.parse(rawCats) : [];

      await fetch('/api/migrate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ despesas, categorias })
      });

      // Migrar imagens do IndexedDB
      for (const d of despesas) {
        if (!d.tem_imagem) continue;
        try {
          const blob = await obterImagem(d.id);
          if (!blob) continue;
          const form = new FormData();
          form.append('imagem', blob, 'imagem.jpg');
          await fetch(`/api/despesas/${d.id}/imagem`, { method: 'POST', body: form });
        } catch {}
      }

      // Limpar dados locais
      localStorage.removeItem('comprovantes-docs-v1');
      localStorage.removeItem('comprovantes-cats-v1');
      setTemDadosLocais(false);

      // Recarregar dados do servidor
      const [novasDespesas, novasCats] = await Promise.all([
        fetch('/api/despesas').then(r => r.json()).catch(() => []),
        fetch('/api/categorias').then(r => r.json()).catch(() => [])
      ]);
      setDocs(Array.isArray(novasDespesas) ? novasDespesas : []);
      setCats(Array.isArray(novasCats) ? novasCats : []);
      setToast('Migração concluída com sucesso!');
    } catch {
      setToast('Erro na migração. Tente novamente.');
    } finally {
      setMigrando(false);
    }
  };
```

- [ ] **Passo 4: Adicionar banner de migração no JSX**

No return do App, após o gate de autenticação e antes do `<div>` principal, encontrar o return principal que começa com algo como:
```jsx
  return (
    <div>
      <style>{`
```

Adicionar o banner DENTRO do `<div>` principal, logo após a tag `<header>...</header>` de abertura:

```jsx
      {temDadosLocais && (
        <div style={{
          background: '#FEF3C7', borderBottom: '1px solid #F59E0B',
          padding: '10px 20px', display: 'flex', alignItems: 'center',
          justifyContent: 'center', gap: '12px', fontSize: '13.5px'
        }}>
          <span>Você tem dados salvos neste navegador. Migrar para o servidor?</span>
          <button
            onClick={executarMigracao}
            disabled={migrando}
            style={{
              background: '#D97706', color: '#fff', border: 'none',
              borderRadius: '6px', padding: '5px 14px', fontWeight: 600,
              cursor: migrando ? 'not-allowed' : 'pointer', opacity: migrando ? 0.7 : 1
            }}
          >
            {migrando ? 'Migrando…' : 'Migrar agora'}
          </button>
          <button
            onClick={() => setTemDadosLocais(false)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#92400E', fontSize: '16px' }}
          >
            ×
          </button>
        </div>
      )}
```

- [ ] **Passo 5: Build para verificar**

```bash
cd controle-comprovantes && npm run build
```

Saída esperada: `✓ built in Xs` sem erros.

- [ ] **Passo 6: Commit**

```bash
git add controle-comprovantes/src/App.jsx
git commit -m "feat: banner de migração do localStorage para o servidor"
```

---

## Tarefa 10: Deploy no VPS

- [ ] **Passo 1: Push para o GitHub**

Na máquina local:
```bash
git push
```

- [ ] **Passo 2: Atualizar servidor no VPS**

No SSH do VPS:
```bash
cd /opt/bill_control_app
git pull
cd server && npm install && cd ..
cd controle-comprovantes && npm run build && cd ..
pm2 restart bill-control
```

- [ ] **Passo 3: Verificar app no browser**

Abrir `https://bill.arthurmonsores.tech`. Fazer login. Verificar:
- App carrega sem erros
- Banner de migração aparece (se houver dados no browser local)
- Clicar "Migrar agora" → toast "Migração concluída"
- Adicionar despesa de teste → aparece na lista
- Recarregar página → despesa ainda aparece (dados no servidor)

- [ ] **Passo 4: Verificar imagens**

Clicar em uma despesa com comprovante. Imagem deve carregar via `/api/despesas/:id/imagem`.

- [ ] **Passo 5: Verificar persistência no servidor**

```bash
cd /opt/bill_control_app/server
ls data/    # deve ter db.sqlite
ls uploads/ # deve ter arquivos .jpg das imagens migradas
```
