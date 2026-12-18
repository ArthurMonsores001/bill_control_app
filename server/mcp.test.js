import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { randomUUID } from 'crypto';
import { app } from './index.js';
import db from './db.js';
import { hojeSaoPaulo, somarDias, diasEntre, faixaDe } from './datas.js';

describe('datas', () => {
  it('faixaDe', () => {
    expect(faixaDe(-3)).toBe('atrasada');
    expect(faixaDe(0)).toBe('hoje');
    expect(faixaDe(1)).toBe('amanha');
    expect(faixaDe(2)).toBe('em_breve');
  });

  it('virada de dia segue Brasilia, nao UTC', () => {
    // 23:30 em Brasilia (UTC-3) ja e 02:30Z do dia seguinte
    expect(hojeSaoPaulo(new Date('2026-12-19T02:30:00Z'))).toBe('2026-12-18');
    expect(hojeSaoPaulo(new Date('2026-12-19T03:00:00Z'))).toBe('2026-12-19');
  });

  it('somarDias e diasEntre atravessam mes e ano', () => {
    expect(somarDias('2026-12-31', 2)).toBe('2027-01-02');
    expect(diasEntre('2026-12-17', '2026-12-18')).toBe(-1);
  });
});

let server;
let baseUrl;
const ids = [];

beforeAll(() => new Promise((resolve) => {
  server = app.listen(0, () => {
    baseUrl = `http://localhost:${server.address().port}`;
    resolve();
  });
}));

afterAll(() => server.close());

afterEach(async () => {
  for (const id of ids.splice(0)) {
    await db.prepare('DELETE FROM avisos_mcp WHERE despesa_id = ?').run(id);
    await db.prepare('DELETE FROM despesas WHERE id = ?').run(id);
  }
  delete process.env.MCP_DEV_SEM_AUTH;
});

async function chamar(method, params, headers = {}) {
  const res = await fetch(`${baseUrl}/api/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
  });
  const texto = await res.text();
  const json = texto.startsWith('{') ? texto : texto.split('\n').find((l) => l.startsWith('data:'))?.slice(5);
  return { status: res.status, headers: res.headers, corpo: json ? JSON.parse(json) : null };
}

const ferramenta = async (name, args) => {
  process.env.MCP_DEV_SEM_AUTH = '1';
  const r = await chamar('tools/call', { name, arguments: args });
  return r.corpo.result.structuredContent;
};

async function criarConta(dias, extra = {}) {
  const id = randomUUID();
  ids.push(id);
  await db.prepare(
    `INSERT INTO despesas (id, data, descricao, beneficiario, valor, status, parcela)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, somarDias(hojeSaoPaulo(), dias), 'Teste MCP', 'Fornecedor X', extra.valor ?? 100, extra.status ?? 'pendente', '1/2');
  return id;
}

describe('POST /api/mcp', () => {
  it('sem token responde 401 com WWW-Authenticate', async () => {
    const r = await chamar('tools/list', {});
    expect(r.status).toBe(401);
    expect(r.headers.get('www-authenticate')).toMatch(/resource_metadata=/);
  });

  it('token invalido responde 401', async () => {
    const r = await chamar('tools/list', {}, { Authorization: 'Bearer lixo' });
    expect(r.status).toBe(401);
  });

  it('GET responde 405', async () => {
    const res = await fetch(`${baseUrl}/api/mcp`);
    expect(res.status).toBe(405);
  });

  it('lista as 3 ferramentas', async () => {
    process.env.MCP_DEV_SEM_AUTH = '1';
    const r = await chamar('tools/list', {});
    expect(r.corpo.result.tools.map((t) => t.name).sort())
      .toEqual(['listar_alertas', 'listar_contas_a_vencer', 'marcar_como_avisada']);
  });

  it('listar_alertas traz so pendentes, com faixa, e marcar_como_avisada filtra', async () => {
    const atrasada = await criarConta(-3, { valor: 50 });
    const hoje = await criarConta(0, { valor: 25 });
    const longe = await criarConta(20);
    const paga = await criarConta(0, { status: 'pago' });

    let r = await ferramenta('listar_alertas', { dias_a_frente: 2 });
    const meus = r.contas.filter((c) => ids.includes(c.id));
    expect(meus.map((c) => c.id).sort()).toEqual([atrasada, hoje].sort());
    expect(meus.find((c) => c.id === atrasada)).toMatchObject({ faixa: 'atrasada', dias: -3, valor: 50 });
    expect(meus.find((c) => c.id === hoje).faixa).toBe('hoje');
    expect(meus.some((c) => c.id === longe || c.id === paga)).toBe(false);

    expect(await ferramenta('marcar_como_avisada', { ids: [hoje, hoje], faixa: 'hoje' })).toEqual({ marcadas: 1 });
    expect(await ferramenta('marcar_como_avisada', { ids: [hoje], faixa: 'hoje' })).toEqual({ marcadas: 0 });

    r = await ferramenta('listar_alertas', { dias_a_frente: 2 });
    expect(r.contas.some((c) => c.id === hoje)).toBe(false);
    r = await ferramenta('listar_alertas', { dias_a_frente: 2, incluir_ja_avisadas: true });
    expect(r.contas.find((c) => c.id === hoje).ja_avisada).toBe(true);
  });

  it('listar_contas_a_vencer respeita o periodo', async () => {
    const dentro = await criarConta(10);
    const fora = await criarConta(40);
    const r = await ferramenta('listar_contas_a_vencer', { limite: 200 });
    expect(r.contas.some((c) => c.id === dentro)).toBe(true);
    expect(r.contas.some((c) => c.id === fora)).toBe(false);
  });
});

describe('GET metadata do recurso', () => {
  it('devolve resource e authorization_servers', async () => {
    const res = await fetch(`${baseUrl}/.well-known/oauth-protected-resource/api/mcp`);
    expect(res.status).toBe(200);
    const corpo = await res.json();
    expect(corpo.resource).toMatch(/\/api\/mcp$/);
    expect(corpo.authorization_servers).toHaveLength(1);
  });
});
