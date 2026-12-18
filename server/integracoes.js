import db, { isPostgres } from './db.js';
import { configurado as sheetsConfigurado } from './sheets.js';
import { usaStorage } from './imagens.js';
import { MCP_URL } from './mcpAuth.js';

// Status das integracoes para a tela "Integracoes". Estados: ok | atencao | erro |
// inativo (nao configurado de proposito, nao conta como problema). Nunca devolve
// valor de variavel de ambiente, so o NOME de quem esta faltando.

const HORAS_SEM_SYNC = 36; // o cron roda 1x/dia: 36h tolera um atraso sem alarmar
const CACHE_MS = 60_000;   // a tela e o badge consultam ao abrir; nao martelar Groq/Supabase
const ORDEM = { erro: 3, atencao: 2, ok: 1, inativo: 0 };
const pior = (estados) => estados.reduce((a, b) => (ORDEM[b] > ORDEM[a] ? b : a), 'inativo');

async function status(url, headers) {
  try {
    const r = await fetch(url, { headers, signal: AbortSignal.timeout(4000) });
    return r.status;
  } catch {
    return 0;
  }
}

async function planilhas() {
  const linhas = (await db.prepare('SELECT id, nome, sincronizado_em FROM planilhas ORDER BY nome').all()) || [];
  const credencial = sheetsConfigurado();
  const itens = linhas.map(({ id, nome, sincronizado_em }) => {
    if (!credencial) return { id, nome, sincronizado_em, estado: 'erro', detalhe: 'Credencial do Google não configurada' };
    if (!sincronizado_em) return { id, nome, sincronizado_em, estado: 'atencao', detalhe: 'Aguardando a primeira sincronização' };
    const horas = (Date.now() - Date.parse(sincronizado_em)) / 36e5;
    if (horas > HORAS_SEM_SYNC) {
      const dias = Math.floor(horas / 24);
      return { id, nome, sincronizado_em, estado: 'atencao', detalhe: `Sem sincronizar há ${dias >= 1 ? dias + ' dia(s)' : Math.floor(horas) + ' h'}` };
    }
    return { id, nome, sincronizado_em, estado: 'ok', detalhe: 'Sincronizada' };
  });
  return {
    estado: itens.length ? pior(itens.map((i) => i.estado)) : 'inativo',
    detalhe: itens.length ? `${itens.length} planilha(s) ligada(s)` : 'Nenhuma planilha ligada',
    itens
  };
}

async function mcp() {
  const falta = ['MCP_USUARIO_ID', 'SUPABASE_URL'].filter((v) => !process.env[v]);
  const ultimo = (await db.prepare("SELECT valor FROM integracoes_status WHERE chave = 'mcp_ultimo_acesso'").get())?.valor ?? null;
  let estado = 'ok';
  let detalhe = 'Login do Supabase respondendo';
  if (falta.length) {
    estado = 'erro';
    detalhe = `Falta configurar: ${falta.join(', ')}`;
  } else {
    // Sem o JWKS o conector nao consegue validar nenhum token: e o que faz ele "cair".
    const s = await status(`${process.env.SUPABASE_URL.replace(/\/+$/, '')}/auth/v1/.well-known/jwks.json`);
    if (s !== 200) {
      estado = 'erro';
      detalhe = s ? `Login do Supabase respondeu ${s}` : 'Login do Supabase não respondeu';
    }
  }
  return { estado, detalhe, url: MCP_URL, ultimo_acesso: ultimo };
}

async function servicos() {
  const lista = [];

  try {
    await db.prepare('SELECT 1').get();
    lista.push({ id: 'banco', nome: 'Banco de dados', estado: 'ok', detalhe: isPostgres ? 'PostgreSQL' : 'SQLite local' });
  } catch {
    lista.push({ id: 'banco', nome: 'Banco de dados', estado: 'erro', detalhe: 'Não respondeu' });
  }

  if (!process.env.GROQ_API_KEY) {
    lista.push({ id: 'groq', nome: 'IA (Groq)', estado: 'atencao', detalhe: 'Sem chave: análise por IA indisponível' });
  } else {
    const s = await status('https://api.groq.com/openai/v1/models', { Authorization: 'Bearer ' + process.env.GROQ_API_KEY });
    const recusada = s === 401 || s === 403;
    lista.push({
      id: 'groq', nome: 'IA (Groq)',
      estado: s === 200 ? 'ok' : recusada ? 'erro' : 'atencao',
      detalhe: s === 200 ? 'Respondendo' : recusada ? 'Chave recusada pela Groq' : s ? `Groq respondeu ${s}` : 'Groq não respondeu'
    });
  }

  if (usaStorage()) lista.push({ id: 'imagens', nome: 'Imagens dos comprovantes', estado: 'ok', detalhe: 'Supabase Storage' });
  else if (process.env.VERCEL) lista.push({ id: 'imagens', nome: 'Imagens dos comprovantes', estado: 'erro', detalhe: 'Sem Storage na Vercel: imagens não persistem' });
  else lista.push({ id: 'imagens', nome: 'Imagens dos comprovantes', estado: 'inativo', detalhe: 'Disco local' });

  return lista;
}

let cache = { em: 0, valor: null };

export async function statusIntegracoes({ forcar = false } = {}) {
  if (!forcar && cache.valor && Date.now() - cache.em < CACHE_MS) return cache.valor;
  const [p, m, s] = await Promise.all([planilhas(), mcp(), servicos()]);
  const valor = {
    verificado_em: new Date().toISOString(),
    problemas: [p, m, ...s].filter((x) => x.estado === 'erro' || x.estado === 'atencao').length,
    planilhas: p,
    mcp: m,
    servicos: s
  };
  cache = { em: Date.now(), valor };
  return valor;
}

export async function registrarAcessoMcp() {
  await db.prepare(
    `INSERT INTO integracoes_status (chave, valor) VALUES ('mcp_ultimo_acesso', ?)
     ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor`
  ).run(new Date().toISOString());
}
