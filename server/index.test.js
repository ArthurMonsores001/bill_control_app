import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { app } from './index.js';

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
    const setCookie = res.headers.get('set-cookie');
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
    sessionCookie = res.headers.get('set-cookie');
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
    sessionCookie = res.headers.get('set-cookie');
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

describe('GET /api/categorias', () => {
  let sessionCookie;

  beforeAll(async () => {
    const res = await fetch(`${baseUrl}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'testpass123' })
    });
    sessionCookie = res.headers.get('set-cookie');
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