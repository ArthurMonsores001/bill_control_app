import 'dotenv/config';
import express from 'express';
import session from 'express-session';
import crypto from 'crypto';
import rateLimit from 'express-rate-limit';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import db, { backup } from './db.js';
import multer from 'multer';
import { existsSync, unlinkSync, renameSync } from 'fs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();

const UPLOADS = join(__dirname, 'uploads');
const upload = multer({ dest: UPLOADS, limits: { fileSize: 10 * 1024 * 1024 } });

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

// ==================== rate limiting ====================

const limiterGeral = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Muitas requisições. Tente novamente mais tarde.' }
});

const limiterLogin = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Muitas tentativas de login. Tente novamente mais tarde.' }
});

const limiterGroq = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Muitas análises em pouco tempo. Aguarde alguns minutos.' }
});

const limiterAuthCheck = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 2000,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Muitas requisições. Tente novamente mais tarde.' }
});

app.use('/api', limiterGeral);

function requireAuth(req, res, next) {
  if (req.session?.authenticated) return next();
  res.status(401).json({ error: 'Não autorizado' });
}

const hashStr = (s) => crypto.createHash('sha256').update(s).digest();

app.post('/api/login', limiterLogin, express.json(), (req, res) => {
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

app.post('/api/groq/chat', limiterGroq, requireAuth, express.json({ limit: '50mb' }), async (req, res) => {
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

app.post('/api/groq/audio', limiterGroq, requireAuth, express.raw({ type: '*/*', limit: '50mb' }), async (req, res) => {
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

// ==================== despesas ====================

app.get('/api/despesas', requireAuth, async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.max(1, Math.min(10000, parseInt(req.query.limit, 10) || 50));
    const offset = (page - 1) * limit;

    const countRow = await db.prepare('SELECT COUNT(*) AS total FROM despesas').get();
    const total = countRow ? Number(countRow.total) : 0;

    const rows = await db.prepare(
      'SELECT * FROM despesas ORDER BY data DESC, criado_em DESC LIMIT ? OFFSET ?'
    ).all(limit, offset);

    const data = (rows || []).map(r => ({ ...r, tem_imagem: r.tem_imagem === 1 || r.tem_imagem === true }));
    res.json({ data, total, page, limit, totalPages: Math.ceil(total / limit) || 1 });
  } catch (e) {
    console.error('GET /api/despesas error:', e);
    res.status(500).json({ error: 'Erro ao listar despesas' });
  }
});

app.post('/api/despesas', requireAuth, express.json({ limit: '1mb' }), async (req, res) => {
  try {
    const d = req.body;
    await db.prepare(`
      INSERT INTO despesas (id, data, descricao, beneficiario, tipo_documento,
        forma_pagamento, categoria, valor, observacao, confianca, perfil, tem_imagem, tipo_arquivo)
      VALUES (@id, @data, @descricao, @beneficiario, @tipo_documento,
        @forma_pagamento, @categoria, @valor, @observacao, @confianca, @perfil, @tem_imagem, @tipo_arquivo)
    `).run({
      id: d.id, data: d.data || null, descricao: d.descricao || null,
      beneficiario: d.beneficiario || null, tipo_documento: d.tipo_documento || null,
      forma_pagamento: d.forma_pagamento || null, categoria: d.categoria || null,
      valor: d.valor != null ? Number(d.valor) : null,
      observacao: d.observacao || null, confianca: d.confianca || 'media',
      perfil: d.perfil || null, tem_imagem: d.tem_imagem ? 1 : 0,
      tipo_arquivo: d.tipo_arquivo || null
    });
    res.json({ ok: true });
  } catch (e) {
    console.error('POST /api/despesas error:', e);
    res.status(500).json({ error: 'Erro ao criar despesa' });
  }
});

app.put('/api/despesas/:id', requireAuth, express.json({ limit: '1mb' }), async (req, res) => {
  try {
    const d = req.body;
    await db.prepare(`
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
      valor: d.valor != null ? Number(d.valor) : null,
      observacao: d.observacao || null, confianca: d.confianca || 'media',
      perfil: d.perfil || null, tem_imagem: d.tem_imagem ? 1 : 0,
      tipo_arquivo: d.tipo_arquivo || null
    });
    res.json({ ok: true });
  } catch (e) {
    console.error('PUT /api/despesas error:', e);
    res.status(500).json({ error: 'Erro ao atualizar despesa' });
  }
});

app.delete('/api/despesas/:id', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    await db.prepare('DELETE FROM despesas WHERE id=?').run(id);
    try { unlinkSync(join(UPLOADS, id + '.jpg')); } catch {}
    res.json({ ok: true });
  } catch (e) {
    console.error('DELETE /api/despesas error:', e);
    res.status(500).json({ error: 'Erro ao excluir despesa' });
  }
});

// ==================== imagens ====================

app.get('/api/despesas/:id/imagem', requireAuth, (req, res) => {
  const imgPath = join(UPLOADS, req.params.id + '.jpg');
  if (!existsSync(imgPath)) return res.status(404).json({ error: 'Imagem não encontrada' });
  res.sendFile(imgPath);
});

app.post('/api/despesas/:id/imagem', requireAuth, upload.single('imagem'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Nenhum arquivo enviado' });
  const dest = join(UPLOADS, req.params.id + '.jpg');
  renameSync(req.file.path, dest);
  await db.prepare('UPDATE despesas SET tem_imagem=1 WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

// ==================== categorias ====================

app.get('/api/categorias', requireAuth, async (_req, res) => {
  try {
    // PostgreSQL não tem rowid — usa id como fallback
    const rows = await db.prepare('SELECT * FROM categorias ORDER BY id ASC').all();
    res.json(rows || []);
  } catch (e) {
    console.error('GET /api/categorias error:', e);
    res.status(500).json({ error: 'Erro ao listar categorias' });
  }
});

app.post('/api/categorias', requireAuth, express.json(), async (req, res) => {
  try {
    const { id, nome, cor } = req.body;
    // PostgreSQL: ON CONFLICT, SQLite: OR IGNORE
    const sql = process.env.DATABASE_URL?.startsWith('postgres')
      ? 'INSERT INTO categorias (id, nome, cor) VALUES (?, ?, ?) ON CONFLICT (id) DO NOTHING'
      : 'INSERT OR IGNORE INTO categorias (id, nome, cor) VALUES (?, ?, ?)';
    await db.prepare(sql).run(id, nome, cor);
    res.json({ ok: true });
  } catch (e) {
    console.error('POST /api/categorias error:', e);
    res.status(500).json({ error: 'Erro ao criar categoria' });
  }
});

app.delete('/api/categorias/:id', requireAuth, async (req, res) => {
  try {
    await db.prepare('DELETE FROM categorias WHERE id=?').run(req.params.id);
    res.json({ ok: true });
  } catch (e) {
    console.error('DELETE /api/categorias error:', e);
    res.status(500).json({ error: 'Erro ao excluir categoria' });
  }
});

// ==================== migração ====================

app.post('/api/migrate', requireAuth, express.json({ limit: '50mb' }), async (req, res) => {
  try {
    const { despesas = [], categorias = [] } = req.body;

    const pgMode = (process.env.DATABASE_URL || '').startsWith('postgres');
    const insSql = pgMode
      ? `INSERT INTO despesas (id, data, descricao, beneficiario, tipo_documento,
           forma_pagamento, categoria, valor, observacao, confianca, perfil, tem_imagem, tipo_arquivo)
         VALUES (@id, @data, @descricao, @beneficiario, @tipo_documento,
           @forma_pagamento, @categoria, @valor, @observacao, @confianca, @perfil, @tem_imagem, @tipo_arquivo)
         ON CONFLICT (id) DO NOTHING`
      : `INSERT OR IGNORE INTO despesas (id, data, descricao, beneficiario, tipo_documento,
           forma_pagamento, categoria, valor, observacao, confianca, perfil, tem_imagem, tipo_arquivo)
         VALUES (@id, @data, @descricao, @beneficiario, @tipo_documento,
           @forma_pagamento, @categoria, @valor, @observacao, @confianca, @perfil, @tem_imagem, @tipo_arquivo)`;

    const catSql = pgMode
      ? 'INSERT INTO categorias (id, nome, cor) VALUES (?, ?, ?) ON CONFLICT (id) DO NOTHING'
      : 'INSERT OR IGNORE INTO categorias (id, nome, cor) VALUES (?, ?, ?)';

    const insD = db.prepare(insSql);
    const insC = db.prepare(catSql);

    await db.transaction(async () => {
      for (const d of despesas) {
        await insD.run({
          id: d.id, data: d.data || null, descricao: d.descricao || null,
          beneficiario: d.beneficiario || null, tipo_documento: d.tipo_documento || null,
          forma_pagamento: d.forma_pagamento || null, categoria: d.categoria || null,
          valor: d.valor != null ? Number(d.valor) : null,
          observacao: d.observacao || null, confianca: d.confianca || 'media',
          perfil: d.perfil || null, tem_imagem: d.tem_imagem ? 1 : 0,
          tipo_arquivo: d.tipo_arquivo || null
        });
      }
      for (const c of categorias) await insC.run(c.id, c.nome, c.cor);
    });

    res.json({ ok: true, despesas: despesas.length, categorias: categorias.length });
  } catch (e) {
    console.error('POST /api/migrate error:', e);
    res.status(500).json({ error: 'Erro na migração' });
  }
});

const DIST = join(__dirname, '../controle-comprovantes/dist');
app.use(express.static(DIST));
app.get('*', (_req, res) => res.sendFile(join(DIST, 'index.html')));

if (process.env.NODE_ENV !== 'test') {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => {
    console.log(`[bill-control] running on :${PORT}`);
    backup();
  });
}

export { app };