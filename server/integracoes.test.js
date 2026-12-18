import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'crypto';
import { app } from './index.js';
import db from './db.js';
import { registrarAcessoMcp } from './integracoes.js';

let server;
let baseUrl;
let cookie;
const planilhasCriadas = [];

beforeAll(async () => {
  // determinístico e sem rede: sem Groq, sem Supabase, credencial do Google "presente"
  process.env.GROQ_API_KEY = '';
  process.env.SUPABASE_URL = '';
  process.env.MCP_USUARIO_ID = 'u1';
  process.env.GOOGLE_SHEETS_CREDENCIAL = '{}';
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://localhost:${server.address().port}`;
      resolve();
    });
  });
  const login = await fetch(`${baseUrl}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'testpass123' })
  });
  cookie = login.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
});

afterAll(async () => {
  for (const id of planilhasCriadas) await db.prepare('DELETE FROM planilhas WHERE id = ?').run(id);
  await db.prepare("DELETE FROM integracoes_status WHERE chave = 'mcp_ultimo_acesso'").run();
  server.close();
});

const buscar = async () => (await fetch(`${baseUrl}/api/integracoes?forcar=1`, { headers: { cookie } })).json();

async function criarPlanilha(sincronizadoEm) {
  const id = randomUUID();
  planilhasCriadas.push(id);
  await db.prepare('INSERT INTO planilhas (id, nome, sheet_id, sincronizado_em) VALUES (?, ?, ?, ?)')
    .run(id, 'Teste integracoes', id, sincronizadoEm);
  return id;
}

describe('GET /api/integracoes', () => {
  it('exige login', async () => {
    const res = await fetch(`${baseUrl}/api/integracoes`);
    expect(res.status).toBe(401);
  });

  it('devolve planilhas, mcp e servicos, e conta os problemas', async () => {
    const r = await buscar();
    expect(r.planilhas).toBeDefined();
    expect(r.servicos.find((s) => s.id === 'banco').estado).toBe('ok');
    expect(r.servicos.find((s) => s.id === 'groq').estado).toBe('atencao');
    // sem SUPABASE_URL o conector nao valida token: tem que aparecer como erro
    expect(r.mcp.estado).toBe('erro');
    expect(r.mcp.detalhe).toContain('SUPABASE_URL');
    expect(r.mcp.url).toMatch(/\/api\/mcp$/);
    expect(r.problemas).toBeGreaterThanOrEqual(2);
  });

  it('nao vaza valor de variavel de ambiente', async () => {
    process.env.GROQ_API_KEY = '';
    const texto = JSON.stringify(await buscar());
    expect(texto).not.toContain('testpass123');
    expect(texto).not.toContain('segredo-de-teste');
  });

  it('mostra o ultimo acesso do MCP depois de uma chamada', async () => {
    await db.prepare("DELETE FROM integracoes_status WHERE chave = 'mcp_ultimo_acesso'").run();
    expect((await buscar()).mcp.ultimo_acesso).toBeNull();
    await registrarAcessoMcp();
    expect((await buscar()).mcp.ultimo_acesso).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('planilha sem sincronizar ha dias vira atencao; recente fica ok', async () => {
    const velha = await criarPlanilha(new Date(Date.now() - 3 * 86400000).toISOString());
    let r = await buscar();
    const item = r.planilhas.itens.find((i) => i.id === velha);
    expect(item.estado).toBe('atencao');
    expect(item.detalhe).toMatch(/3 dia/);
    expect(r.planilhas.estado).toBe('atencao');

    await db.prepare('UPDATE planilhas SET sincronizado_em = ? WHERE id = ?').run(new Date().toISOString(), velha);
    r = await buscar();
    expect(r.planilhas.itens.find((i) => i.id === velha).estado).toBe('ok');
  });

  it('planilha nunca sincronizada pede atencao', async () => {
    const nova = await criarPlanilha(null);
    const r = await buscar();
    expect(r.planilhas.itens.find((i) => i.id === nova).detalhe).toMatch(/primeira sincroniza/);
  });
});
