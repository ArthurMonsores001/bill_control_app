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
const { lerAbas, gravarLinha, colunaLetra } = await import('./sheets.js');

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
  cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  await db.prepare('INSERT INTO planilhas (id, nome, sheet_id) VALUES (@id, @nome, @sheet_id)')
    .run({ id: planilhaId, nome: 'Teste adicionar', sheet_id: 'sheet-' + planilhaId });
});

afterAll(async () => {
  await db.prepare('DELETE FROM despesas WHERE origem_planilha=?').run(planilhaId);
  await db.prepare('DELETE FROM planilhas WHERE id=?').run(planilhaId);
  server.close();
});

const requisicao = (rota, corpo = {}, id = planilhaId) => fetch(`${baseUrl}/api/sheets/${id}/${rota}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify(corpo)
});

const colunas = (b) => requisicao('colunas', b).then((r) => r.json());
const post = async (corpo) => requisicao('adicionar', { versao: (await colunas()).versao, ...corpo });
const simular = (completas) => lerAbas.mockResolvedValue([{
  titulo: 'Página1', completas, linhas: completas.map((l) => l.slice(0, 8))
}]);

describe('POST /api/sheets/:id/adicionar', () => {
  it('grava na posicao cronologica e registra no banco', async () => {
    const completas = [...ABA.slice(0, 3), ['=TEXT(B4;"mmmm")']];
    lerAbas.mockResolvedValue([{ titulo: 'Página1', linhas: ABA, completas }]);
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
      { beneficiario: ' ', status: 'pendente' },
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
describe('cadastro conforme o cabeçalho', () => {
  it.each([
    [['Vencimento', 'Loja'], { data: '2027-03-01' }],
    [['Valor', 'Loja'], { valor: 12 }],
    [['Data', 'Valor'], { data: '2027-03-01', valor: '' }],
    [['Data', 'Valor'], { data: '', valor: 10 }]
  ])('grava só na planilha sem inventar campo em %j', async (cab, dados) => {
    simular([cab]);
    const info = await colunas();
    if (info.confirmar) await colunas({ confirmar: info.versao });
    const antes = await db.prepare('SELECT count(*) AS n FROM despesas').get();
    expect(await (await post(dados)).json()).toMatchObject({ soPlanilha: true });
    expect(Object.keys(gravarLinha.mock.calls.at(-1)[3])).toHaveLength(1);
    expect(await db.prepare('SELECT count(*) AS n FROM despesas').get()).toEqual(antes);
  });

  it('sugere a segunda linha, confirma uma vez e rejeita mudança antes de gravar', async () => {
    const linhas = [['Título'], ['Loja', 'Detalhe', 'Mês', 'Total'], ['', '', '', '=ARRAYFORMULA(A3:A)']];
    simular(linhas);
    const info = await colunas();
    expect(info).toMatchObject({ confirmar: true, linha: 2 });
    expect(info.colunas.map((c) => c.nome)).toEqual(['Loja', 'Detalhe']);
    expect((await post({ beneficiario: 'X' })).status).toBe(409);
    await colunas({ confirmar: info.versao });
    expect((await colunas()).confirmar).toBe(false);
    simular([['Título'], ['Detalhe', 'Loja']]);
    expect((await colunas()).confirmar).toBe(true);
    const antes = gravarLinha.mock.calls.length;
    expect((await post({ beneficiario: 'X', versao: info.versao })).status).toBe(409);
    expect(gravarLinha.mock.calls.length).toBe(antes);
  });

  it('considera a última célula após Z e protege texto de fórmulas', async () => {
    const cab = ['Data', 'Valor'];
    cab[26] = 'Nota';
    const fim = [];
    fim[30] = 'ocupada';
    simular([cab, [], fim]);
    await colunas({ confirmar: (await colunas()).versao });
    const r = await post({ extra26: '=1+1' });
    expect(await r.json()).toMatchObject({ linha: 4, soPlanilha: true });
    expect(gravarLinha.mock.calls.at(-1)[3]).toEqual({ 26: "'=1+1" });
    expect([25, 26, 701, 702].map(colunaLetra)).toEqual(['Z', 'AA', 'ZZ', 'AAA']);
  });

  it('Loja em I só vai para a planilha e não diferencia chaves', async () => {
    simular([['Data', 'Valor', '', '', '', '', '', '', 'Loja']]);
    await colunas({ confirmar: (await colunas()).versao });
    const dados = { data: '2028-02-01', valor: 2.5, beneficiario: 'Exemplo' };
    const r = await (await post(dados)).json();
    expect(gravarLinha.mock.calls.at(-1)[3][8]).toBe("'Exemplo");
    expect(await db.prepare('SELECT * FROM despesas WHERE id=?').get(r.id))
      .toMatchObject({ beneficiario: '', status: 'pago', valor: 2.5, origem_chave: planilhaId + '|2028-02-01||' });
    expect((await post({ ...dados, beneficiario: 'Outra' })).status).toBe(409);
  });

  it('Situação em I bloqueia apenas contas que entrariam no app', async () => {
    simular([['Data', 'Valor', '', '', '', '', '', '', 'Situação']]);
    await colunas({ confirmar: (await colunas()).versao });
    expect((await post({ data: '2027-01-01', valor: 25 })).status).toBe(422);
    expect(await (await post({ valor: 25 })).json()).toMatchObject({ soPlanilha: true });
  });

  it('uma linha completada entra uma única vez e a próxima leitura é inalterada', async () => {
    const id = randomUUID();
    await db.prepare('INSERT INTO planilhas (id, nome, sheet_id) VALUES (?, ?, ?)').run(id, 'Simulada', id);
    try {
      const cab = ['Data', 'Valor', 'Loja'];
      simular([cab]);
      const { versao } = await (await requisicao('colunas', {}, id)).json();
      const r = await requisicao('adicionar', { versao, valor: 124, beneficiario: '' }, id);
      expect(await r.json()).toMatchObject({ soPlanilha: true });
      simular([cab, ['01/04/2029', '124,00']]);
      const sync = async () => (await requisicao('sync', {}, id)).json();
      expect((await sync()).resumo).toMatchObject({ novas: 1 });
      expect((await sync()).resumo).toMatchObject({ novas: 0, inalteradas: 1 });
    } finally {
      await db.prepare('DELETE FROM despesas WHERE origem_planilha=?').run(id);
      await db.prepare('DELETE FROM planilhas WHERE id=?').run(id);
    }
  });
});

it.each([
  ['Data', 'Valor'],
  ['Valor', 'Data']
])('%s até H e %s em I não criam despesa', async (primeira, ultima) => {
  simular([[primeira, '', '', '', '', '', '', '', ultima]]);
  await colunas({ confirmar: (await colunas()).versao });
  const r = await post({ data: '2030-10-01', valor: 52 });
  expect(await r.json()).toMatchObject({ soPlanilha: true });
  expect(Object.keys(gravarLinha.mock.calls.at(-1)[3])).toEqual(['0', '8']);
});

it('não grava com cabeçalho automático trocado ou versão ausente', async () => {
  simular([CAB]);
  const { versao } = await colunas({ confirmar: (await colunas()).versao });
  const antes = gravarLinha.mock.calls.length;
  expect((await requisicao('adicionar', { valor: 15 })).status).toBe(409);
  simular([['Valor', 'Vencimento']]);
  expect((await requisicao('adicionar', { valor: 15, versao })).status).toBe(409);
  expect(gravarLinha.mock.calls.length).toBe(antes);
});

it('protege a leitura de colunas sem sessão', async () => {
  const r = await fetch(`${baseUrl}/api/sheets/${planilhaId}/colunas`, { method: 'POST' });
  expect(r.status).toBe(401);
});

describe('fórmulas e escolha de aba', () => {
  it('mantém Valor com soma no total e Vencimento com fórmula isolada', async () => {
    simular([CAB, ['', '=TODAY()', 'Teste', 10], ['', '', '', '=SUM(D2:D2)', '', 'Totalizador']]);
    const info = await colunas();
    expect(info.colunas.map((c) => c.campo)).toEqual(expect.arrayContaining(['valor', 'data']));
  });

  it('omite fórmulas repetidas e matriciais, sem omitir colunas mistas', async () => {
    simular([['Data', 'Valor', 'Taxa', 'Saldo', 'Nota'],
      ['', '', '=B2*2', '=ARRAYFORMULA(B2:B)', '=A2'],
      ['', '', '=B3*2', '', '=A3'], ['', '', '', '', 'digitada']]);
    expect((await colunas()).colunas.map((c) => c.nome)).toEqual(['Data', 'Valor', 'Nota']);
  });

  it('prefere mais campos conhecidos e desempata pela ordem das abas', async () => {
    const abas = [['Data', 'Valor', 'Outro'], CAB, CAB].map((cab, n) => ({
      titulo: 'Aba ' + n, completas: [cab], linhas: [cab]
    }));
    lerAbas.mockResolvedValue(abas);
    expect((await colunas()).aba).toBe('Aba 1');
  });

  it('ignora fórmula arrastada e caixa desmarcada sem pular dados após H', async () => {
    const fim = [];
    fim[26] = 'preservar';
    const modelo = Array.from({ length: 300 }, (_, n) => ['=TEXT(B' + (n + 4) + ';"mmmm")', '', '', '', '', '', '', '', false]);
    simular([CAB, ['janeiro', '01/01/2028'], fim, ...modelo]);
    await colunas({ confirmar: (await colunas()).versao });
    expect((await post({ beneficiario: 'Exemplo' })).status).toBe(200);
    expect(gravarLinha.mock.calls.at(-1).slice(2)).toEqual([4, { 2: "'Exemplo", 5: 'Aberto!' }, false]);
    expect((await post({ data: '2028-03-01' })).status).toBe(200);
    expect(gravarLinha.mock.calls.at(-1).slice(2)).toEqual([3, { 0: 'março', 1: '2028-03-01', 5: 'Aberto!' }, true]);
  });

  it('aceita cabeçalho numérico formatado sem confundir com troca de coluna', async () => {
    lerAbas.mockResolvedValue([{ titulo: 'Aba', completas: [['Data', 'Valor', 45292]], linhas: [['Data', 'Valor', '01/01/2024']] }]);
    expect((await colunas()).colunas[2].nome).toBe('01/01/2024');
  });
});
