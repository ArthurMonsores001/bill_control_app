import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'crypto';

// Sem rede: o cliente do Google e substituido, so a rota e o banco sao reais.
vi.mock('./sheets.js', async (orig) => ({
  ...(await orig()),
  lerAbas: vi.fn(),
  gravarLinha: vi.fn(async () => {})
}));

const { app } = await import('./index.js');
const { default: db } = await import('./db.js');
const { lerAbas, gravarLinha } = await import('./sheets.js');

const CAB = ['Mes', 'Vencimento', 'Loja', 'Valor', 'Quantitativo', 'Situação', 'Observação'];
const ABA = [
  CAB,
  ['outubro', '31/10/2026', 'Joacas', 'R$ 2,00', '', 'Aberto!', ''],
  ['dezembro', '06/12/2026', 'Rio diesel', 'R$ 4,00', '', 'Aberto!', ''],
  ['#VALUE!']
];

let server, baseUrl, cookie;
const planilhaId = 'pl-' + randomUUID();

beforeAll(async () => {
  await new Promise((r) => { server = app.listen(0, () => { baseUrl = `http://localhost:${server.address().port}`; r(); }); });
  const res = await fetch(`${baseUrl}/api/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'testpass123' })
  });
  cookie = res.headers.get('set-cookie');
  await db.prepare('INSERT INTO planilhas (id, nome, sheet_id) VALUES (@id, @nome, @sheet_id)')
    .run({ id: planilhaId, nome: 'Teste adicionar', sheet_id: 'sheet-' + planilhaId });
});

afterAll(async () => {
  await db.prepare('DELETE FROM despesas WHERE origem_planilha=?').run(planilhaId);
  await db.prepare('DELETE FROM planilhas WHERE id=?').run(planilhaId);
  server.close();
});

const post = (corpo) => fetch(`${baseUrl}/api/sheets/${planilhaId}/adicionar`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify(corpo)
});

describe('POST /api/sheets/:id/adicionar', () => {
  it('grava na posicao cronologica e registra no banco', async () => {
    lerAbas.mockResolvedValue([{ titulo: 'Página1', linhas: ABA }]);
    const res = await post({ data: '2026-11-04', beneficiario: 'Loja X', valor: 100, parcela: '1/3', descricao: 'Boleto' });
    expect(res.status).toBe(200);
    expect((await res.json())).toMatchObject({ ok: true, aba: 'Página1', linha: 3 });

    const [, aba, linha, celulas, inserir] = gravarLinha.mock.calls.at(-1);
    expect(aba).toBe('Página1');
    expect(linha).toBe(3);
    expect(inserir).toBe(true);
    expect(celulas).toEqual({
      0: 'novembro', 1: '2026-11-04', 2: "'Loja X", 3: 100, 4: "'1/3", 5: 'Aberto!', 6: "'Boleto"
    });

    const linhaDb = await db.prepare('SELECT * FROM despesas WHERE origem_planilha=?').get(planilhaId);
    expect(linhaDb).toMatchObject({ beneficiario: 'Loja X', valor: 100, status: 'pendente', origem: 'sheets', parcela: '1/3' });
  });

  it('409 se a conta ja existe (mesmo vencimento, loja, parcela)', async () => {
    const antes = gravarLinha.mock.calls.length;
    const res = await post({ data: '2026-11-04', beneficiario: 'Loja X', valor: 999, parcela: '1/3' });
    expect(res.status).toBe(409);
    expect(gravarLinha.mock.calls.length).toBe(antes);
  });

  it('data maior que todas usa a linha livre, sem inserir', async () => {
    const res = await post({ data: '2027-01-10', beneficiario: 'Loja Y', valor: 5, status: 'pago' });
    expect(res.status).toBe(200);
    const [, , linha, celulas, inserir] = gravarLinha.mock.calls.at(-1);
    expect([linha, inserir]).toEqual([4, false]);
    expect(celulas[5]).toBe('Pago!');
    expect(celulas[0]).toBeUndefined();
  });

  it('400 com dados invalidos, sem tocar na planilha', async () => {
    const antes = gravarLinha.mock.calls.length;
    for (const corpo of [
      { data: '2026-02-31', beneficiario: 'A', valor: 1 },
      { data: '2026-11-04', beneficiario: ' ', valor: 1 },
      { data: '2026-11-04', beneficiario: 'A', valor: 0 },
      { data: '2026-11-04', beneficiario: 'A', valor: 1, status: 'talvez' }
    ]) expect((await post(corpo)).status).toBe(400);
    expect(gravarLinha.mock.calls.length).toBe(antes);
  });

  it('401 sem sessao', async () => {
    const res = await fetch(`${baseUrl}/api/sheets/${planilhaId}/adicionar`, { method: 'POST' });
    expect(res.status).toBe(401);
  });
});
