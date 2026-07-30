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

app.get('/api/despesas', requireAuth, (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.max(1, Math.min(10000, parseInt(req.query.limit, 10) || 50));
  const offset = (page - 1) * limit;

  const countRow = db.prepare('SELECT COUNT(*) AS total FROM despesas').get();
  const total = countRow ? countRow.total : 0;

  const rows = db.prepare(
    'SELECT * FROM despesas ORDER BY data DESC, criado_em DESC LIMIT ? OFFSET ?'
  ).all(limit, offset);

  res.json({
    data: rows.map(r => ({ ...r, tem_imagem: r.tem_imagem === 1 })),
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit)
  });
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
    valor: d.valor != null ? Number(d.valor) : null,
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
    valor: d.valor != null ? Number(d.valor) : null,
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
        valor: d.valor != null ? Number(d.valor) : null,
        observacao: d.observacao || null, confianca: d.confianca || 'media',
        perfil: d.perfil || null, tem_imagem: d.tem_imagem ? 1 : 0,
        tipo_arquivo: d.tipo_arquivo || null
      });
    }
    for (const c of categorias) insC.run(c.id, c.nome, c.cor);
  })();

  res.json({ ok: true, despesas: despesas.length, categorias: categorias.length });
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
