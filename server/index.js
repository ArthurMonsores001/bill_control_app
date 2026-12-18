import 'dotenv/config';
import express from 'express';
import cookieSession from 'cookie-session';
import crypto from 'crypto';
import rateLimit from 'express-rate-limit';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import db, { backup, isPostgres } from './db.js';
import multer from 'multer';
import { randomUUID } from 'crypto';
import { PgStore, limparRateLimitVencido } from './rateLimitStore.js';
import { salvarImagem, localizarImagem, apagarImagens, idValido } from './imagens.js';
import { lerAbas, configurado, limparId, atualizarCelula, gravarLinha } from './sheets.js';
import {
  parsearPlanilha, calcularDiff, acharDuplicatasInternas, PADROES,
  acharCabecalho, acharPosicaoInsercao, chaveDoRegistro, dataParaBr, parsearData
} from './sheetsSync.js';
import { julgarSuspeitas } from './sheetsIA.js';
import { McpServer } from '@modelcontextprotocol/server';
import { NodeStreamableHTTPServerTransport } from '@modelcontextprotocol/node';
import { registrarFerramentas } from './mcp.js';
import { requireMcpAuth, metadataRecurso, METADATA_PATH } from './mcpAuth.js';
import { statusIntegracoes, registrarAcessoMcp } from './integracoes.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();

// Em memoria e passado para salvarImagem: gravar em disco quebraria na Vercel.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, /^image\//.test(file.mimetype))
});

app.set('trust proxy', 1);

const producao = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
if (producao && !process.env.SESSION_SECRET) {
  throw new Error('SESSION_SECRET e obrigatorio em producao');
}

// Sessao num cookie assinado (sem store no servidor): sobrevive a restart e
// funciona em serverless. O cookie so guarda { authenticated: true }.
// sameSite 'lax': o app instalado abre por link e 'strict' perderia a sessao.
app.use(cookieSession({
  name: 'sessao',
  keys: [process.env.SESSION_SECRET || 'dev-secret-change-me'],
  httpOnly: true,
  secure: producao,
  sameSite: 'lax',
  maxAge: 30 * 24 * 60 * 60 * 1000
}));

// ==================== rate limiting ====================

// Com Postgres o contador fica no banco (vale entre instancias serverless).
const criarLimiter = (prefixo, max, error) => rateLimit({
  windowMs: 15 * 60 * 1000,
  max,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error },
  ...(isPostgres ? { store: new PgStore(prefixo) } : {})
});

const limiterGeral = criarLimiter('geral', 200, 'Muitas requisições. Tente novamente mais tarde.');
const limiterLogin = criarLimiter('login', 10, 'Muitas tentativas de login. Tente novamente mais tarde.');
const limiterGroq = criarLimiter('groq', 30, 'Muitas análises em pouco tempo. Aguarde alguns minutos.');

app.use('/api', limiterGeral);

function requireAuth(req, res, next) {
  if (req.session?.authenticated) return next();
  res.status(401).json({ error: 'Não autorizado' });
}

const hashStr = (s) => crypto.createHash('sha256').update(s).digest();

/**
 * Token dedicado pra rotina de importacao automatica (ver /api/despesas/importar-nfce).
 * Nao usa sessao/LOGIN_PASSWORD de proposito: um chamador automatizado ganha
 * so o poder de inserir despesa, nunca de apagar ou logar no app inteiro.
 * Sem NFCE_IMPORT_TOKEN configurado, a rota fica trancada (nao abre sem senha).
 */
const exigirToken = (variavel) => (req, res, next) => {
  const esperado = String(process.env[variavel] ?? '');
  const recebido = String(req.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '');
  if (!esperado || !crypto.timingSafeEqual(hashStr(recebido), hashStr(esperado))) {
    return res.status(401).json({ error: 'Não autorizado' });
  }
  next();
};

const requireImportToken = exigirToken('NFCE_IMPORT_TOKEN');
// A Vercel manda `Authorization: Bearer <CRON_SECRET>` nas chamadas do cron.
const requireCronSecret = exigirToken('CRON_SECRET');

app.post('/api/login', limiterLogin, express.json(), (req, res) => {
  const provided = String(req.body?.password ?? '');
  const expected = String(process.env.LOGIN_PASSWORD ?? '');
  const match = crypto.timingSafeEqual(hashStr(provided), hashStr(expected));
  if (!match) return res.status(401).json({ error: 'Senha incorreta' });
  req.session.authenticated = true;
  res.json({ ok: true });
});

app.post('/api/logout', (req, res) => {
  req.session = null;
  res.json({ ok: true });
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

    // default 'pago' preserva o comportamento de quem ja consumia a rota: sem
    // isso as contas a pagar entrariam no dashboard e inflariam o total.
    const status = req.query.status || 'pago';
    const filtro = status === 'todos' ? '' : ' WHERE status = ?';
    const args = status === 'todos' ? [] : [status];

    const countRow = await db.prepare(`SELECT COUNT(*) AS total FROM despesas${filtro}`).get(...args);
    const total = countRow ? Number(countRow.total) : 0;

    const rows = await db.prepare(
      `SELECT * FROM despesas${filtro} ORDER BY data DESC, criado_em DESC LIMIT ? OFFSET ?`
    ).all(...args, limit, offset);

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
        forma_pagamento, categoria, valor, observacao, confianca, perfil, tem_imagem, tipo_arquivo, atualizado_em)
      VALUES (@id, @data, @descricao, @beneficiario, @tipo_documento,
        @forma_pagamento, @categoria, @valor, @observacao, @confianca, @perfil, @tem_imagem, @tipo_arquivo, @atualizado_em)
    `).run({
      id: d.id, data: d.data || null, descricao: d.descricao || null,
      beneficiario: d.beneficiario || null, tipo_documento: d.tipo_documento || null,
      forma_pagamento: d.forma_pagamento || null, categoria: d.categoria || null,
      valor: d.valor != null ? Number(d.valor) : null,
      observacao: d.observacao || null, confianca: d.confianca || 'media',
      perfil: d.perfil || null, tem_imagem: d.tem_imagem ? 1 : 0,
      tipo_arquivo: d.tipo_arquivo || null,
      atualizado_em: new Date().toISOString()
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
        confianca=@confianca, perfil=@perfil, tem_imagem=@tem_imagem, tipo_arquivo=@tipo_arquivo,
        atualizado_em=@atualizado_em
      WHERE id=@id
    `).run({
      id: req.params.id,
      data: d.data || null, descricao: d.descricao || null,
      beneficiario: d.beneficiario || null, tipo_documento: d.tipo_documento || null,
      forma_pagamento: d.forma_pagamento || null, categoria: d.categoria || null,
      valor: d.valor != null ? Number(d.valor) : null,
      observacao: d.observacao || null, confianca: d.confianca || 'media',
      perfil: d.perfil || null, tem_imagem: d.tem_imagem ? 1 : 0,
      tipo_arquivo: d.tipo_arquivo || null,
      atualizado_em: new Date().toISOString()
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
    await apagarImagens([id]);
    res.json({ ok: true });
  } catch (e) {
    console.error('DELETE /api/despesas error:', e);
    res.status(500).json({ error: 'Erro ao excluir despesa' });
  }
});

/**
 * Importa notas ja extraidas de e-mail (ex.: NFC-e do posto). Quem le o e-mail
 * e monta esse payload e uma rotina externa (Claude agendado), nao este
 * servidor — aqui so entra o dado ja pronto. `chave` (44 digitos da NFC-e) e o
 * identificador de deduplicacao: reenviar a mesma nota nao duplica.
 */
app.post('/api/despesas/importar-nfce', requireImportToken, express.json({ limit: '2mb' }), async (req, res) => {
  try {
    const itens = Array.isArray(req.body?.itens) ? req.body.itens : [];
    const padroes = req.body?.padroes || {};
    let importadas = 0, duplicadas = 0;
    const erros = [];

    for (const item of itens) {
      const chave = String(item?.chave || '').trim();
      const valor = Number(item?.valor);
      if (!/^\d{44}$/.test(chave)) { erros.push({ chave, erro: 'chave de acesso invalida (esperado 44 digitos)' }); continue; }
      if (!item?.data || !Number.isFinite(valor)) { erros.push({ chave, erro: 'data ou valor invalido' }); continue; }

      const existente = await db.prepare(
        "SELECT id FROM despesas WHERE origem='nfce' AND origem_chave=?"
      ).get(chave);
      if (existente) { duplicadas++; continue; }

      const produtos = Array.isArray(item.produtos) ? item.produtos : [];
      const descProdutos = produtos
        .map((p) => `${p.descricao} (${p.quantidade}${p.unidade || 'L'})`)
        .join('; ');
      const beneficiario = item.beneficiario || 'Posto Cidade das Rosas';
      const descricao = `${beneficiario} - NFC-e ${chave}${descProdutos ? ' - ' + descProdutos : ''}`;

      await db.prepare(`
        INSERT INTO despesas (id, data, descricao, beneficiario, tipo_documento, categoria, valor,
          status, origem, origem_chave, perfil, forma_pagamento, confianca, tem_imagem, atualizado_em)
        VALUES (@id, @data, @descricao, @beneficiario, 'nota_fiscal', @categoria, @valor,
          'pago', 'nfce', @origem_chave, @perfil, @forma_pagamento, 'alta', 0, @atualizado_em)
      `).run({
        id: randomUUID(), data: item.data, descricao, beneficiario,
        categoria: item.categoria || padroes.categoria || 'pontual',
        valor,
        origem_chave: chave,
        perfil: item.perfil || padroes.perfil || null,
        forma_pagamento: item.forma_pagamento || padroes.forma_pagamento || null,
        atualizado_em: new Date().toISOString()
      });
      importadas++;
    }

    res.json({ ok: true, importadas, duplicadas, erros });
  } catch (e) {
    console.error('POST /api/despesas/importar-nfce error:', e);
    res.status(500).json({ error: 'Erro ao importar notas' });
  }
});

// ==================== imagens ====================

app.get('/api/despesas/:id/imagem', requireAuth, async (req, res) => {
  if (!idValido(req.params.id)) return res.status(400).json({ error: 'Id inválido' });
  try {
    const img = await localizarImagem(req.params.id);
    if (!img) return res.status(404).json({ error: 'Imagem não encontrada' });
    if (img.url) {
      res.set('Cache-Control', 'no-store');
      return res.redirect(302, img.url);
    }
    res.sendFile(img.arquivo);
  } catch (e) {
    console.error('GET imagem:', e);
    res.status(502).json({ error: 'Erro ao buscar imagem' });
  }
});

app.post('/api/despesas/:id/imagem', requireAuth, upload.single('imagem'), async (req, res) => {
  if (!idValido(req.params.id)) return res.status(400).json({ error: 'Id inválido' });
  if (!req.file) return res.status(400).json({ error: 'Nenhuma imagem enviada' });
  try {
    await salvarImagem(req.params.id, req.file.buffer);
    await db.prepare('UPDATE despesas SET tem_imagem=1 WHERE id=?').run(req.params.id);
    res.json({ ok: true });
  } catch (e) {
    console.error('POST imagem:', e);
    res.status(502).json({ error: 'Erro ao salvar imagem' });
  }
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

// ==================== google sheets ====================

const resumoDiff = (d) => ({
  novas: d.novas.length,
  atualizadas: d.atualizadas.length,
  adotadas: d.adotadas.length,
  removidas: d.removidas.length,
  inalteradas: d.inalteradas.length
});

async function acharPlanilha(id) {
  const p = await db.prepare('SELECT * FROM planilhas WHERE id=?').get(id);
  if (!p) throw Object.assign(new Error('Planilha nao cadastrada'), { status: 404 });
  return p;
}

/** Le UMA planilha e compara com o banco. Nao escreve nada. */
async function montarDiff(planilha) {
  const abas = await lerAbas(planilha.sheet_id);
  const { registros, avisos } = parsearPlanilha(abas, planilha.id);
  const existentes = await db.prepare(
    `SELECT id, data, beneficiario, valor, status, parcela, descricao,
            origem, origem_chave, origem_planilha FROM despesas`
  ).all();
  return {
    diff: calcularDiff(registros, existentes || [], planilha.id),
    avisos,
    abas: abas.map((a) => a.titulo)
  };
}

function erroSheets(e, res) {
  if (e?.status) return res.status(e.status).json({ error: e.message });
  console.error('sheets error:', e);
  return res.status(502).json({ error: 'Falha ao ler a planilha' });
}

app.get('/api/planilhas', requireAuth, async (_req, res) => {
  try {
    const linhas = await db.prepare('SELECT * FROM planilhas ORDER BY nome').all();
    res.json({ configurado: configurado(), planilhas: linhas || [] });
  } catch (e) {
    console.error('listar planilhas:', e);
    res.status(500).json({ error: 'Erro ao listar planilhas' });
  }
});

app.post('/api/planilhas', requireAuth, express.json(), async (req, res) => {
  const nome = String(req.body?.nome || '').trim();
  const sheetId = limparId(req.body?.sheet_id);
  if (!nome || !sheetId) return res.status(400).json({ error: 'Informe nome e ID da planilha' });

  try {
    await db.prepare(`
      INSERT INTO planilhas (id, nome, sheet_id, perfil, categoria)
      VALUES (@id, @nome, @sheet_id, @perfil, @categoria)
    `).run({
      id: randomUUID(), nome, sheet_id: sheetId,
      perfil: req.body?.perfil || 'empresa',
      categoria: req.body?.categoria || 'pontual'
    });
    res.json({ ok: true });
  } catch (e) {
    // sheet_id e UNIQUE: mesma planilha duas vezes viraria duas fontes
    // disputando as mesmas linhas
    if (String(e.message).match(/unique|duplicate/i)) {
      return res.status(409).json({ error: 'Essa planilha já está cadastrada' });
    }
    console.error('criar planilha:', e);
    res.status(500).json({ error: 'Erro ao cadastrar planilha' });
  }
});

app.put('/api/planilhas/:id', requireAuth, express.json(), async (req, res) => {
  const atual = await db.prepare('SELECT sheet_id FROM planilhas WHERE id=?').get(req.params.id);
  if (!atual) return res.status(404).json({ error: 'Planilha não encontrada' });

  // sheet_id so troca se vier no corpo; senao mantem o de hoje
  const sheetId = req.body?.sheet_id === undefined ? atual.sheet_id : limparId(req.body.sheet_id);
  if (!sheetId) return res.status(400).json({ error: 'ID da planilha não pode ficar vazio' });

  try {
    await db.prepare(
      'UPDATE planilhas SET nome=@nome, sheet_id=@sheet_id, perfil=@perfil, categoria=@categoria WHERE id=@id'
    ).run({
      id: req.params.id,
      nome: String(req.body?.nome || '').trim(),
      sheet_id: sheetId,
      perfil: req.body?.perfil || 'empresa',
      categoria: req.body?.categoria || 'pontual'
    });
    res.json({ ok: true });
  } catch (e) {
    // mesmo motivo do POST: sheet_id e UNIQUE
    if (String(e.message).match(/unique|duplicate/i)) {
      return res.status(409).json({ error: 'Essa planilha já está cadastrada' });
    }
    console.error('editar planilha:', e);
    res.status(500).json({ error: 'Erro ao editar planilha' });
  }
});

/**
 * Descadastra a fonte. As despesas dela viram `manual` em vez de sumirem:
 * apagar dado financeiro por causa de uma mudanca de configuracao seria
 * destrutivo demais para uma acao que parece administrativa.
 */
app.delete('/api/planilhas/:id', requireAuth, async (req, res) => {
  try {
    await db.transaction(async () => {
      await db.prepare(
        "UPDATE despesas SET origem='manual', origem_chave=NULL, origem_planilha=NULL WHERE origem_planilha=?"
      ).run(req.params.id);
      await db.prepare('DELETE FROM planilhas WHERE id=?').run(req.params.id);
    });
    res.json({ ok: true });
  } catch (e) {
    console.error('remover planilha:', e);
    res.status(500).json({ error: 'Erro ao remover planilha' });
  }
});

/**
 * Apaga as despesas importadas desta planilha, mas mantem a planilha ligada
 * (diferente do DELETE acima, que descadastra a fonte). Existe pra limpar
 * dado que entrou errado antes de resincronizar — ex.: chave de dedup mudou.
 */
app.delete('/api/planilhas/:id/despesas', requireAuth, async (req, res) => {
  try {
    const alvo = await db.prepare('SELECT id FROM despesas WHERE origem_planilha=?').all(req.params.id);
    await db.prepare('DELETE FROM despesas WHERE origem_planilha=?').run(req.params.id);
    await apagarImagens((alvo || []).map((d) => d.id));
    res.json({ ok: true, removidas: (alvo || []).length });
  } catch (e) {
    console.error('excluir despesas da planilha:', e);
    res.status(500).json({ error: 'Erro ao excluir despesas da planilha' });
  }
});

// Texto gravado na coluna de situacao. Mesmo formato que parsearSituacao le.
const SITUACAO_NA_PLANILHA = { pago: 'Pago!', pendente: 'Aberto!' };

/**
 * Marca uma conta como paga/aberta NA PLANILHA e depois no banco. Reabre a
 * planilha e acha a linha pela chave em vez de guardar o numero dela: linha
 * inserida ou apagada desde a ultima sync deslocaria a escrita para a conta errada.
 * Se a escrita na planilha falha, o banco nao muda (nao ficam divergentes).
 */
app.put('/api/sheets/despesas/:id/situacao', requireAuth, express.json(), async (req, res) => {
  const status = req.body?.status;
  if (!(status in SITUACAO_NA_PLANILHA)) {
    return res.status(400).json({ error: 'status deve ser "pago" ou "pendente"' });
  }
  try {
    const d = await db.prepare('SELECT id, origem, origem_chave, origem_planilha FROM despesas WHERE id=?').get(req.params.id);
    if (!d) return res.status(404).json({ error: 'Despesa não encontrada' });
    if (d.origem !== 'sheets' || !d.origem_planilha) {
      return res.status(422).json({ error: 'Esta conta não veio de uma planilha' });
    }

    const planilha = await acharPlanilha(d.origem_planilha);
    const abas = await lerAbas(planilha.sheet_id);
    const { registros } = parsearPlanilha(abas, planilha.id);
    const reg = registros.find((r) => r.origem_chave === d.origem_chave);
    if (!reg) return res.status(409).json({ error: 'Linha não encontrada na planilha. Sincronize e tente de novo.' });
    if (reg.colSituacao === null) {
      return res.status(422).json({ error: 'Esta planilha não tem coluna de situação' });
    }

    await atualizarCelula(planilha.sheet_id, reg.aba, reg.colSituacao, reg.linha, SITUACAO_NA_PLANILHA[status]);
    await db.prepare('UPDATE despesas SET status=@status, atualizado_em=@atualizado_em WHERE id=@id')
      .run({ id: d.id, status, atualizado_em: new Date().toISOString() });
    res.json({ ok: true, status });
  } catch (e) {
    erroSheets(e, res);
  }
});

const MESES_PT = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

// Texto que a planilha nao deve reinterpretar: com USER_ENTERED "1/3" viraria
// data e "=algo" viraria formula. O apostrofe inicial forca texto e nao e gravado.
const comoTexto = (s) => (s ? `'${s}` : s);

/**
 * Cria uma conta DIRETO NA PLANILHA, na posicao certa pela data de vencimento,
 * e registra no banco na hora (sem esperar sync). A chave e a mesma que o
 * parser calcula ao ler a linha de volta, entao a proxima sync enxerga como
 * "inalterada" em vez de duplicar.
 */
app.post('/api/sheets/:id/adicionar', requireAuth, express.json(), async (req, res) => {
  const b = req.body || {};
  const data = String(b.data || '');
  const beneficiario = String(b.beneficiario || '').trim();
  const valor = Number(b.valor);
  const status = b.status ?? 'pendente';
  const parcela = String(b.parcela || '').trim() || null;
  const descricao = String(b.descricao || '').trim();

  if (parsearData(dataParaBr(data)) !== data) return res.status(400).json({ error: 'Vencimento inválido' });
  if (!beneficiario) return res.status(400).json({ error: 'Informe a loja' });
  if (!Number.isFinite(valor) || valor <= 0) return res.status(400).json({ error: 'Informe um valor maior que zero' });
  if (!(status in SITUACAO_NA_PLANILHA)) return res.status(400).json({ error: 'status deve ser "pago" ou "pendente"' });

  try {
    const planilha = await acharPlanilha(req.params.id);
    const abas = await lerAbas(planilha.sheet_id);
    const aba = abas.map((a) => ({ ...a, cab: acharCabecalho(a.linhas?.length ? a.linhas : [[]]) })).find((a) => !a.cab.erro);
    if (!aba) return res.status(422).json({ error: 'Nenhuma aba da planilha tem as colunas Vencimento e Valor' });
    const { indices, indiceCabecalho } = aba.cab;
    if (!('loja' in indices) || !('situacao' in indices)) {
      return res.status(422).json({ error: 'A planilha precisa das colunas Loja e Situação para adicionar contas' });
    }

    const origem_chave = chaveDoRegistro({
      planilha: planilha.id, data, beneficiario, parcela, descricao: descricao || beneficiario
    });
    const { registros } = parsearPlanilha(abas, planilha.id);
    const jaNoBanco = await db.prepare('SELECT id FROM despesas WHERE origem=\'sheets\' AND origem_chave=?').get(origem_chave);
    if (jaNoBanco || registros.some((r) => r.origem_chave === origem_chave)) {
      return res.status(409).json({ error: 'Essa conta já está na planilha (mesmo vencimento, loja e parcela)' });
    }

    const { linha, inserir } = acharPosicaoInsercao(aba.linhas, indiceCabecalho, indices, data);
    const celulas = {
      [indices.vencimento]: data, // ISO: a planilha reconhece como data em qualquer locale
      [indices.loja]: comoTexto(beneficiario),
      [indices.valor]: valor,
      [indices.situacao]: SITUACAO_NA_PLANILHA[status]
    };
    if ('quantitativo' in indices && parcela) celulas[indices.quantitativo] = comoTexto(parcela);
    if ('observacao' in indices && descricao) celulas[indices.observacao] = comoTexto(descricao);
    // linha vazia pre-existente ja traz a formula do Mes; linha inserida nao
    if (inserir && 'mes' in indices) celulas[indices.mes] = MESES_PT[Number(data.slice(5, 7)) - 1];

    await gravarLinha(planilha.sheet_id, aba.titulo, linha, celulas, inserir);

    const id = randomUUID();
    await db.prepare(`
      INSERT INTO despesas (id, data, descricao, beneficiario, valor, status, parcela,
        origem, origem_chave, origem_planilha, categoria, perfil, forma_pagamento, confianca, tipo_documento, tem_imagem, atualizado_em)
      VALUES (@id, @data, @descricao, @beneficiario, @valor, @status, @parcela,
        'sheets', @origem_chave, @origem_planilha, @categoria, @perfil, @forma_pagamento, 'alta', 'boleto', 0, @atualizado_em)
    `).run({
      id, data, descricao: descricao || beneficiario, beneficiario, valor, status, parcela,
      origem_chave, origem_planilha: planilha.id,
      categoria: b.categoria || planilha.categoria || PADROES.categoria,
      perfil: b.perfil || planilha.perfil || PADROES.perfil,
      forma_pagamento: PADROES.forma_pagamento,
      atualizado_em: new Date().toISOString()
    });

    res.json({ ok: true, id, aba: aba.titulo, linha });
  } catch (e) {
    erroSheets(e, res);
  }
});

app.get('/api/sheets/config', requireAuth, (_req, res) => {
  res.json({ configurado: configurado() });
});

app.post('/api/sheets/:id/preview', requireAuth, async (req, res) => {
  try {
    const planilha = await acharPlanilha(req.params.id);
    const { diff, avisos, abas } = await montarDiff(planilha);
    res.json({
      resumo: resumoDiff(diff),
      avisos,
      abas,
      // so o que o usuario precisa conferir antes de confirmar
      removidas: diff.removidas.map((d) => ({ id: d.id, data: d.data, beneficiario: d.beneficiario, valor: d.valor })),
      suspeitas: diff.suspeitas,
      // a UI usa para atribuir perfil/categoria antes de aplicar
      novas: diff.novas.map((d) => ({
        origem_chave: d.origem_chave, data: d.data, beneficiario: d.beneficiario,
        valor: d.valor, descricao: d.descricao, parcela: d.parcela, status: d.status
      }))
    });
  } catch (e) {
    erroSheets(e, res);
  }
});

/**
 * Manda para a IA so os pares que a heuristica marcou como ambiguos. Rota
 * separada de proposito: preview roda a cada clique e nao deve gastar token.
 */
app.post('/api/sheets/:id/analisar', requireAuth, limiterGroq, async (req, res) => {
  try {
    const { diff } = await montarDiff(await acharPlanilha(req.params.id));
    const ambiguas = diff.suspeitas.filter((s) => s.confianca === 'baixa');
    res.json({ suspeitas: await julgarSuspeitas(ambiguas), total: diff.suspeitas.length });
  } catch (e) {
    erroSheets(e, res);
  }
});

/**
 * Escreve o diff no banco: novas entram, atualizadas/adotadas sao espelhadas.
 * Remocao e opcional (`comRemocoes`) porque o cron automatico nunca apaga
 * despesa sozinho — sumiu da planilha e ninguem confirmou, fica como esta ate
 * alguem sincronizar na tela e decidir.
 */
async function aplicarDiff(planilha, diff, { comRemocoes, padroes = {}, porLinha = {} } = {}) {
  await db.transaction(async () => {
    const inserir = db.prepare(`
      INSERT INTO despesas (id, data, descricao, beneficiario, valor, status, parcela,
        origem, origem_chave, origem_planilha, categoria, perfil, forma_pagamento, confianca, tipo_documento, tem_imagem, atualizado_em)
      VALUES (@id, @data, @descricao, @beneficiario, @valor, @status, @parcela,
        'sheets', @origem_chave, @origem_planilha, @categoria, @perfil, @forma_pagamento, 'alta', 'boleto', 0, @atualizado_em)
    `);
    // so campos espelhados: categoria/perfil/forma/imagem sao do app
    const espelhar = db.prepare(`
      UPDATE despesas SET data=@data, descricao=@descricao, beneficiario=@beneficiario,
        valor=@valor, status=@status, parcela=@parcela, origem='sheets',
        origem_chave=@origem_chave, origem_planilha=@origem_planilha, atualizado_em=@atualizado_em
      WHERE id=@id
    `);
    const remover = db.prepare('DELETE FROM despesas WHERE id=?');

    // Perfil e categoria sao campos do app: escolhidos aqui, no INSERT, e a
    // partir dai a sync nunca mais encosta neles. `padroes` vale para o lote,
    // `porLinha` sobrescreve caso a caso (chaveado por origem_chave).
    // planilha traz o proprio padrao; quem chamou pode sobrescrever no lote
    // Alimenta a tela de Integracoes ("ultima sincronizacao"). Na transacao: se
    // o diff falhar e der rollback, a data nao avanca.
    await db.prepare('UPDATE planilhas SET sincronizado_em = ? WHERE id = ?').run(new Date().toISOString(), planilha.id);

    for (const r of diff.novas) {
      const dela = porLinha[r.origem_chave] || {};
      await inserir.run({
        id: randomUUID(), data: r.data, descricao: r.descricao, beneficiario: r.beneficiario,
        valor: r.valor, status: r.status, parcela: r.parcela,
        origem_chave: r.origem_chave, origem_planilha: planilha.id,
        // precedencia: excecao da linha > escolha do lote > padrao da planilha
        categoria: dela.categoria || padroes.categoria || planilha.categoria || PADROES.categoria,
        perfil: dela.perfil || padroes.perfil || planilha.perfil || PADROES.perfil,
        forma_pagamento: PADROES.forma_pagamento,
        atualizado_em: new Date().toISOString()
      });
    }
    for (const r of [...diff.atualizadas, ...diff.adotadas]) {
      await espelhar.run({
        id: r.id, data: r.data, descricao: r.descricao, beneficiario: r.beneficiario,
        valor: r.valor, status: r.status, parcela: r.parcela,
        origem_chave: r.origem_chave, origem_planilha: planilha.id,
        atualizado_em: new Date().toISOString()
      });
    }
    if (comRemocoes) {
      for (const r of diff.removidas) await remover.run(r.id);
    }
  });
  // so depois do COMMIT: rollback nao traria a imagem de volta
  if (comRemocoes) await apagarImagens(diff.removidas.map((r) => r.id));
}

app.post('/api/sheets/:id/sync', requireAuth, express.json(), async (req, res) => {
  try {
    const planilha = await acharPlanilha(req.params.id);
    const { diff, avisos, abas } = await montarDiff(planilha);

    if (diff.removidas.length && !req.body?.confirmarRemocao) {
      return res.status(409).json({
        error: 'Ha linhas a remover. Confirme para aplicar.',
        resumo: resumoDiff(diff),
        removidas: diff.removidas.map((d) => ({ id: d.id, data: d.data, beneficiario: d.beneficiario, valor: d.valor }))
      });
    }

    await aplicarDiff(planilha, diff, { comRemocoes: true, padroes: req.body?.padroes, porLinha: req.body?.porLinha });

    res.json({ ok: true, resumo: resumoDiff(diff), avisos, abas, sincronizadoEm: new Date().toISOString() });
  } catch (e) {
    erroSheets(e, res);
  }
});

/**
 * Sync automatico (cron). Roda para todas as planilhas ligadas, sem pedir
 * confirmacao — por isso nunca aplica remocao (ver `aplicarDiff`) nem toca em
 * `suspeitas` (quase-duplicata exige julgamento, humano ou IA, nunca decidido
 * sozinho). Falha em uma planilha nao derruba as outras.
 */
async function sincronizarTodasPlanilhas() {
  const planilhas = await db.prepare('SELECT * FROM planilhas').all();
  const resultados = [];
  for (const planilha of planilhas || []) {
    try {
      const { diff } = await montarDiff(planilha);
      await aplicarDiff(planilha, diff, { comRemocoes: false });
      resultados.push({ planilha: planilha.nome, ...resumoDiff(diff) });
    } catch (e) {
      console.error(`[sync automatico] falha em "${planilha.nome}":`, e.message);
      resultados.push({ planilha: planilha.nome, erro: e.message });
    }
  }
  return resultados;
}

/** Varredura de duplicatas no que ja esta no banco (independente da planilha). */
app.get('/api/duplicatas', requireAuth, async (_req, res) => {
  try {
    const todas = await db.prepare(
      'SELECT id, data, beneficiario, valor, descricao, parcela, origem, status, tem_imagem FROM despesas'
    ).all();
    res.json({ pares: acharDuplicatasInternas(todas || []) });
  } catch (e) {
    console.error('duplicatas:', e);
    res.status(500).json({ error: 'Falha ao varrer duplicatas' });
  }
});

/**
 * Exclusao em lote a partir da varredura. Recebe ids explicitos — nunca decide
 * sozinho qual lado do par apagar.
 */
app.delete('/api/duplicatas', requireAuth, express.json(), async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((i) => typeof i === 'string') : [];
  if (!ids.length) return res.status(400).json({ error: 'Nenhum id informado' });

  try {
    await db.transaction(async () => {
      const remover = db.prepare('DELETE FROM despesas WHERE id=?');
      for (const id of ids) await remover.run(id);
    });
    // so depois do COMMIT: rollback nao traria a imagem de volta
    await apagarImagens(ids);
    res.json({ ok: true, removidas: ids.length });
  } catch (e) {
    console.error('excluir duplicatas:', e);
    res.status(500).json({ error: 'Falha ao excluir' });
  }
});

/** Sync diario das planilhas, chamado pelo cron da Vercel (no lugar do setInterval). */
app.get('/api/cron/sync-planilhas', requireCronSecret, async (_req, res) => {
  try {
    if (isPostgres) await limparRateLimitVencido();
    const resultados = configurado() ? await sincronizarTodasPlanilhas() : [];
    res.json({ ok: true, resultados });
  } catch (e) {
    console.error('[cron] erro:', e);
    res.status(500).json({ error: 'Falha no sync automatico' });
  }
});

// ==================== MCP (conector do Claude) ====================
// Stateless: um McpServer novo por requisicao, sem sessao (serverless). A auth
// e OAuth do Supabase; so o dono (MCP_USUARIO_ID) passa. Ver mcpAuth.js.
app.get(METADATA_PATH, metadataRecurso);

// Tela "Integracoes": estado de planilhas, conector do Claude e servicos externos.
app.get('/api/integracoes', requireAuth, async (req, res) => {
  try {
    res.json(await statusIntegracoes({ forcar: req.query.forcar === '1' }));
  } catch (e) {
    console.error('integracoes:', e.message);
    res.status(500).json({ error: 'Falha ao verificar integrações' });
  }
});

app.post('/api/mcp', requireMcpAuth, express.json({ limit: '1mb' }), async (req, res) => {
  const server = new McpServer({ name: 'bill-control', version: '1.0.0' });
  registrarFerramentas(server);
  const transport = new NodeStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on('close', () => { transport.close(); server.close(); });
  registrarAcessoMcp().catch(() => {}); // so alimenta a tela de Integracoes
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (e) {
    console.error('[mcp] erro:', e.message); // sem corpo da requisicao nem token
    if (!res.headersSent) {
      res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Erro interno' }, id: null });
    }
  }
});

app.all('/api/mcp', (_req, res) => res.status(405).set('Allow', 'POST').end());

// Na Vercel quem serve o front e a CDN; a funcao so recebe /api.
if (!process.env.VERCEL) {
  const DIST = join(__dirname, '../controle-comprovantes/dist');
  app.use(express.static(DIST));
  app.get('*', (_req, res) => res.sendFile(join(DIST, 'index.html')));
}

if (process.env.NODE_ENV !== 'test' && !process.env.VERCEL) {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => {
    console.log(`[bill-control] running on :${PORT}`);
    backup();
  });

  // Sync automatico das planilhas ligadas. SYNC_AUTO_INTERVALO_MIN=0 desliga.
  const intervaloMin = Number(process.env.SYNC_AUTO_INTERVALO_MIN ?? 1440);
  if (configurado() && intervaloMin > 0) {
    const rodar = () => sincronizarTodasPlanilhas().then(
      (r) => console.log('[sync automatico]', JSON.stringify(r)),
      (e) => console.error('[sync automatico] erro geral:', e.message)
    );
    setTimeout(rodar, 30_000); // deixa o servidor terminar de subir antes da primeira
    setInterval(rodar, intervaloMin * 60_000);
  }
}

export { app };