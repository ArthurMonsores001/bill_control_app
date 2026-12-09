import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { app } from './index.js';
import db from './db.js';
import { randomUUID } from 'crypto';

let server;
let baseUrl;

beforeAll(() => {
  return new Promise((resolve) => {
    server = app.listen(0, () => {
      const port = server.address().port;
      baseUrl = `http://localhost:${port}`;
      resolve();
    });
  });
});

afterAll(() => {
  server.close();
});

describe('GET /api/health', () => {
  it('deve retornar 200 e { ok: true }', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ ok: true });
  });
});

describe('POST /api/login', () => {
  it('deve retornar 401 com senha errada', async () => {
    const res = await fetch(`${baseUrl}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'senha-errada' })
    });
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBeDefined();
  });

  it('deve retornar 200 com senha correta e setar sessão', async () => {
    const res = await fetch(`${baseUrl}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'testpass123' })
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ ok: true });
    // Deve ter cookie de sessão
    const setCookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    expect(setCookie).toBeTruthy();
  });
});

describe('GET /api/despesas', () => {
  let sessionCookie;

  beforeAll(async () => {
    const res = await fetch(`${baseUrl}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'testpass123' })
    });
    sessionCookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  });

  it('deve retornar 401 sem autenticação', async () => {
    const res = await fetch(`${baseUrl}/api/despesas`);
    expect(res.status).toBe(401);
  });

  it('deve retornar array com autenticação', async () => {
    const res = await fetch(`${baseUrl}/api/despesas`, {
      headers: { cookie: sessionCookie }
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toHaveProperty('data');
    expect(Array.isArray(body.data)).toBe(true);
    expect(typeof body.total).toBe('number');
  });
});

describe('POST /api/despesas', () => {
  let sessionCookie;

  beforeAll(async () => {
    const res = await fetch(`${baseUrl}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'testpass123' })
    });
    sessionCookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  });

  it('deve criar uma despesa e retornar ok', async () => {
    const despesa = {
      id: 'test-' + Date.now(),
      data: '2026-07-29',
      descricao: 'Teste automatizado',
      beneficiario: 'Vitest',
      tipo_documento: 'nota_fiscal',
      forma_pagamento: 'pix',
      categoria: 'pontual',
      valor: 99.90,
      observacao: 'Criado por teste',
      confianca: 'alta',
      perfil: 'pessoal',
      tem_imagem: false,
      tipo_arquivo: null
    };

    const res = await fetch(`${baseUrl}/api/despesas`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        cookie: sessionCookie
      },
      body: JSON.stringify(despesa)
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ ok: true });

    // Verificar que foi realmente inserida
    const listRes = await fetch(`${baseUrl}/api/despesas?limit=10000`, {
      headers: { cookie: sessionCookie }
    });
    const list = await listRes.json();
    const criada = list.data.find(d => d.id === despesa.id);
    expect(criada).toBeDefined();
    expect(criada.descricao).toBe('Teste automatizado');
    expect(criada.valor).toBe(99.90);

    // Limpar: remover a despesa criada
    await fetch(`${baseUrl}/api/despesas/${despesa.id}`, {
      method: 'DELETE',
      headers: { cookie: sessionCookie }
    });
  });
});

describe('POST /api/despesas/importar-nfce', () => {
  let sessionCookie; // so pra limpar via DELETE /api/despesas/:id no afterAll
  const chave = '4'.repeat(44);
  const authImportacao = { Authorization: 'Bearer testtoken123' };

  beforeAll(async () => {
    const res = await fetch(`${baseUrl}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'testpass123' })
    });
    sessionCookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  });

  afterAll(async () => {
    const listRes = await fetch(`${baseUrl}/api/despesas?limit=10000`, { headers: { cookie: sessionCookie } });
    const list = await listRes.json();
    const criada = list.data.find((d) => d.origem_chave === chave);
    if (criada) {
      await fetch(`${baseUrl}/api/despesas/${criada.id}`, { method: 'DELETE', headers: { cookie: sessionCookie } });
    }
  });

  it('deve retornar 401 sem o token', async () => {
    const res = await fetch(`${baseUrl}/api/despesas/importar-nfce`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itens: [] })
    });
    expect(res.status).toBe(401);
  });

  it('importa uma nota valida e ignora repost da mesma chave', async () => {
    const payload = {
      itens: [{
        chave, data: '2026-08-14', valor: 650.32, beneficiario: 'Posto Exemplo',
        produtos: [{ descricao: 'ORIGINAL DIESEL S10', quantidade: 120.5, unidade: 'L' }]
      }]
    };

    const primeira = await fetch(`${baseUrl}/api/despesas/importar-nfce`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authImportacao },
      body: JSON.stringify(payload)
    });
    expect(primeira.status).toBe(200);
    const corpo1 = await primeira.json();
    expect(corpo1).toMatchObject({ ok: true, importadas: 1, duplicadas: 0 });

    const listRes = await fetch(`${baseUrl}/api/despesas?limit=10000`, { headers: { cookie: sessionCookie } });
    const list = await listRes.json();
    const criada = list.data.find((d) => d.origem_chave === chave);
    expect(criada).toBeDefined();
    expect(criada.origem).toBe('nfce');
    expect(criada.status).toBe('pago');
    expect(criada.descricao).toContain('DIESEL S10');

    // reenviar a mesma nota nao duplica
    const segunda = await fetch(`${baseUrl}/api/despesas/importar-nfce`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authImportacao },
      body: JSON.stringify(payload)
    });
    const corpo2 = await segunda.json();
    expect(corpo2).toMatchObject({ ok: true, importadas: 0, duplicadas: 1 });
  });

  it('reporta erro para chave invalida sem quebrar o lote', async () => {
    const res = await fetch(`${baseUrl}/api/despesas/importar-nfce`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authImportacao },
      body: JSON.stringify({ itens: [{ chave: '123', data: '2026-08-14', valor: 10 }] })
    });
    const corpo = await res.json();
    expect(corpo.importadas).toBe(0);
    expect(corpo.erros).toHaveLength(1);
  });
});

describe('DELETE /api/planilhas/:id/despesas', () => {
  let sessionCookie;
  const planilhaId = 'planilha-teste-' + randomUUID();

  beforeAll(async () => {
    const res = await fetch(`${baseUrl}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'testpass123' })
    });
    sessionCookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');

    // seed direto no banco: essas colunas nao sao setaveis via POST /api/despesas
    await db.prepare(`
      INSERT INTO despesas (id, data, descricao, valor, status, origem, origem_planilha)
      VALUES (@id, @data, @descricao, @valor, 'pago', 'sheets', @origem_planilha)
    `).run({ id: randomUUID(), data: '2026-08-14', descricao: 'Nota da planilha teste', valor: 100, origem_planilha: planilhaId });
    await db.prepare(`
      INSERT INTO despesas (id, data, descricao, valor, status, origem, origem_planilha)
      VALUES (@id, @data, @descricao, @valor, 'pago', 'manual', NULL)
    `).run({ id: randomUUID(), data: '2026-08-14', descricao: 'Despesa manual, nao deve ser tocada', valor: 50 });
  });

  it('apaga so as despesas dessa planilha, mantendo as outras', async () => {
    const res = await fetch(`${baseUrl}/api/planilhas/${planilhaId}/despesas`, {
      method: 'DELETE',
      headers: { cookie: sessionCookie }
    });
    expect(res.status).toBe(200);
    const corpo = await res.json();
    expect(corpo).toMatchObject({ ok: true, removidas: 1 });

    const listRes = await fetch(`${baseUrl}/api/despesas?limit=10000`, { headers: { cookie: sessionCookie } });
    const list = await listRes.json();
    expect(list.data.find((d) => d.origem_planilha === planilhaId)).toBeUndefined();
    expect(list.data.find((d) => d.descricao === 'Despesa manual, nao deve ser tocada')).toBeDefined();

    // limpar a manual de controle
    const manual = list.data.find((d) => d.descricao === 'Despesa manual, nao deve ser tocada');
    await fetch(`${baseUrl}/api/despesas/${manual.id}`, { method: 'DELETE', headers: { cookie: sessionCookie } });
  });

  it('retorna 401 sem sessao', async () => {
    const res = await fetch(`${baseUrl}/api/planilhas/${planilhaId}/despesas`, { method: 'DELETE' });
    expect(res.status).toBe(401);
  });
});

describe('PUT /api/planilhas/:id', () => {
  let sessionCookie;
  const idA = 'planilha-teste-' + randomUUID();
  const idB = 'planilha-teste-' + randomUUID();

  beforeAll(async () => {
    const res = await fetch(`${baseUrl}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'testpass123' })
    });
    sessionCookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');

    await db.prepare(`
      INSERT INTO planilhas (id, nome, sheet_id, perfil, categoria)
      VALUES (@id, 'Posto Teste A', @sheet_id, 'empresa', 'pontual')
    `).run({ id: idA, sheet_id: 'sheet-original-' + idA });
    await db.prepare(`
      INSERT INTO planilhas (id, nome, sheet_id, perfil, categoria)
      VALUES (@id, 'Posto Teste B', @sheet_id, 'empresa', 'pontual')
    `).run({ id: idB, sheet_id: 'sheet-original-' + idB });
  });

  afterAll(async () => {
    await db.prepare('DELETE FROM planilhas WHERE id IN (@a, @b)').run({ a: idA, b: idB });
  });

  it('troca o sheet_id mantendo o id interno da planilha', async () => {
    const res = await fetch(`${baseUrl}/api/planilhas/${idA}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', cookie: sessionCookie },
      body: JSON.stringify({ nome: 'Posto Teste A', perfil: 'empresa', categoria: 'pontual', sheet_id: 'sheet-novo-a' })
    });
    expect(res.status).toBe(200);

    const linha = await db.prepare('SELECT sheet_id FROM planilhas WHERE id=?').get(idA);
    expect(linha.sheet_id).toBe('sheet-novo-a');
  });

  it('retorna 409 se o sheet_id novo ja pertence a outra planilha', async () => {
    const res = await fetch(`${baseUrl}/api/planilhas/${idA}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', cookie: sessionCookie },
      body: JSON.stringify({ nome: 'Posto Teste A', perfil: 'empresa', categoria: 'pontual', sheet_id: 'sheet-original-' + idB })
    });
    expect(res.status).toBe(409);
  });

  it('retorna 401 sem sessao', async () => {
    const res = await fetch(`${baseUrl}/api/planilhas/${idA}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sheet_id: 'sheet-x' })
    });
    expect(res.status).toBe(401);
  });
});

describe('GET /api/categorias', () => {
  let sessionCookie;

  beforeAll(async () => {
    const res = await fetch(`${baseUrl}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'testpass123' })
    });
    sessionCookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  });

  it('deve retornar array', async () => {
    const res = await fetch(`${baseUrl}/api/categorias`, {
      headers: { cookie: sessionCookie }
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body)).toBe(true);
  });
});