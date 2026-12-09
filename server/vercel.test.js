import { describe, it, expect, beforeAll, afterAll, vi, afterEach } from 'vitest';
import { randomUUID } from 'crypto';
import { app } from './index.js';
import db from './db.js';

// Cobre o que mudou para rodar na Vercel: sessao em cookie, imagens, cron.

let server, baseUrl;
const cookieDe = (res) => res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
const login = () => fetch(`${baseUrl}/api/login`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ password: 'testpass123' })
});

beforeAll(async () => {
  await new Promise((r) => { server = app.listen(0, () => { baseUrl = `http://localhost:${server.address().port}`; r(); }); });
});
afterAll(() => server.close());

describe('sessao em cookie assinado', () => {
  it('login devolve cookie httpOnly, lax e de 30 dias', async () => {
    const brutos = (await login()).headers.getSetCookie().join('\n').toLowerCase();
    expect(brutos).toContain('sessao=');
    expect(brutos).toContain('sessao.sig=');
    expect(brutos).toContain('httponly');
    expect(brutos).toContain('samesite=lax');
    const expira = brutos.match(/expires=([^;]+)/)[1];
    const dias = (new Date(expira) - Date.now()) / 86_400_000;
    expect(dias).toBeGreaterThan(29);
  });

  it('cookie adulterado nao autentica', async () => {
    const cookie = cookieDe(await login());
    // troca o conteudo mas mantem a assinatura antiga
    const forjado = cookie.replace(/sessao=[^;]+/, 'sessao=' + Buffer.from('{"authenticated":true,"x":1}').toString('base64'));
    const res = await fetch(`${baseUrl}/api/auth-check`, { headers: { cookie: forjado } });
    expect(res.status).toBe(401);
  });

  it('cookie sem assinatura nao autentica', async () => {
    const cookie = cookieDe(await login()).split('; ').filter((c) => c.startsWith('sessao=')).join('');
    const res = await fetch(`${baseUrl}/api/auth-check`, { headers: { cookie } });
    expect(res.status).toBe(401);
  });

  it('logout limpa a sessao no navegador', async () => {
    const cookie = cookieDe(await login());
    const res = await fetch(`${baseUrl}/api/logout`, { method: 'POST', headers: { cookie } });
    expect(res.status).toBe(200);
    const novo = cookieDe(res);
    const check = await fetch(`${baseUrl}/api/auth-check`, { headers: { cookie: novo } });
    expect(check.status).toBe(401);
  });
});

describe('imagens (disco)', () => {
  let cookie;
  const id = 'img-' + randomUUID();
  beforeAll(async () => {
    cookie = cookieDe(await login());
    await db.prepare('INSERT INTO despesas (id, data, valor) VALUES (?, ?, ?)').run(id, '2026-12-01', 10);
  });
  afterAll(async () => {
    await fetch(`${baseUrl}/api/despesas/${id}`, { method: 'DELETE', headers: { cookie } });
  });

  it('id invalido da 400', async () => {
    const res = await fetch(`${baseUrl}/api/despesas/a.b/imagem`, { headers: { cookie } });
    expect(res.status).toBe(400);
  });

  it('sobe, serve e apaga junto com a despesa', async () => {
    const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);
    const form = new FormData();
    form.append('imagem', new Blob([jpg], { type: 'image/jpeg' }), 'x.jpg');
    const up = await fetch(`${baseUrl}/api/despesas/${id}/imagem`, { method: 'POST', headers: { cookie }, body: form });
    expect(up.status).toBe(200);

    const get = await fetch(`${baseUrl}/api/despesas/${id}/imagem`, { headers: { cookie } });
    expect(get.status).toBe(200);
    expect(Buffer.from(await get.arrayBuffer())).toEqual(jpg);

    await fetch(`${baseUrl}/api/despesas/${id}`, { method: 'DELETE', headers: { cookie } });
    const depois = await fetch(`${baseUrl}/api/despesas/${id}/imagem`, { headers: { cookie } });
    expect(depois.status).toBe(404);
  });

  it('recusa arquivo que nao e imagem', async () => {
    const form = new FormData();
    form.append('imagem', new Blob(['<script>'], { type: 'text/html' }), 'x.html');
    const res = await fetch(`${baseUrl}/api/despesas/${id}/imagem`, { method: 'POST', headers: { cookie }, body: form });
    expect(res.status).toBe(400);
  });

  it('exige login', async () => {
    const res = await fetch(`${baseUrl}/api/despesas/${id}/imagem`);
    expect(res.status).toBe(401);
  });
});

describe('cron do sync', () => {
  it('sem o segredo da 401', async () => {
    const res = await fetch(`${baseUrl}/api/cron/sync-planilhas`);
    expect(res.status).toBe(401);
  });

  it('segredo errado da 401', async () => {
    const res = await fetch(`${baseUrl}/api/cron/sync-planilhas`, { headers: { authorization: 'Bearer errado' } });
    expect(res.status).toBe(401);
  });

  it('com o segredo roda', async () => {
    const res = await fetch(`${baseUrl}/api/cron/sync-planilhas`, { headers: { authorization: 'Bearer testcron123' } });
    expect(res.status).toBe(200);
    expect((await res.json()).ok).toBe(true);
  });
});

describe('imagens no Supabase Storage', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    process.env.SUPABASE_URL = '';
    process.env.SUPABASE_SERVICE_ROLE_KEY = '';
  });

  const comStorage = () => {
    process.env.SUPABASE_URL = 'https://proj.supabase.co/';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'chave-teste';
  };

  it('sobe no bucket privado com a service key', async () => {
    comStorage();
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const { salvarImagem } = await import('./imagens.js');
    await salvarImagem('abc-1', Buffer.from('x'));
    const [url, opcoes] = fetchMock.mock.calls[0];
    expect(url).toBe('https://proj.supabase.co/storage/v1/object/comprovantes/abc-1.jpg');
    expect(opcoes.method).toBe('POST');
    expect(opcoes.headers.Authorization).toBe('Bearer chave-teste');
    expect(opcoes.headers['Content-Type']).toBe('image/jpeg');
  });

  it('devolve URL assinada curta', async () => {
    comStorage();
    const fetchMock = vi.fn(async () => Response.json({ signedURL: '/object/sign/comprovantes/abc-1.jpg?token=t' }));
    vi.stubGlobal('fetch', fetchMock);
    const { localizarImagem } = await import('./imagens.js');
    const r = await localizarImagem('abc-1');
    expect(r.url).toBe('https://proj.supabase.co/storage/v1/object/sign/comprovantes/abc-1.jpg?token=t');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).expiresIn).toBe(60);
  });

  it('objeto inexistente vira null', async () => {
    comStorage();
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 400 })));
    const { localizarImagem } = await import('./imagens.js');
    expect(await localizarImagem('abc-1')).toBeNull();
  });

  it('nunca monta caminho com id invalido', async () => {
    comStorage();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { salvarImagem, localizarImagem, apagarImagens } = await import('./imagens.js');
    await expect(salvarImagem('../x', Buffer.from('x'))).rejects.toThrow();
    expect(await localizarImagem('a/b')).toBeNull();
    await apagarImagens(['..', 'a/b']);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
