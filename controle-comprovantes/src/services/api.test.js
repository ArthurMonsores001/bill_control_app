import { describe, it, expect, vi, afterEach } from 'vitest';
import { buscarDados } from './api.js';

// Regressão: GET /api/despesas responde { data, total, ... }. Tratar isso como
// array cru fazia o Array.isArray falhar e zerar a lista a cada reload.
function mockApi({ despesas, categorias }) {
  vi.stubGlobal('fetch', vi.fn((url) => Promise.resolve({
    json: () => Promise.resolve(String(url).includes('/api/despesas') ? despesas : categorias)
  })));
}

afterEach(() => vi.unstubAllGlobals());

describe('buscarDados', () => {
  it('extrai as despesas de dentro do envelope paginado', async () => {
    const linhas = [{ id: 'a', valor: 10 }, { id: 'b', valor: 20 }];
    mockApi({ despesas: { data: linhas, total: 2, page: 1 }, categorias: [] });

    const { docs } = await buscarDados();
    expect(docs).toEqual(linhas);
  });

  it('pede limite alto para não truncar no default de 50 do servidor', async () => {
    mockApi({ despesas: { data: [], total: 0 }, categorias: [] });
    await buscarDados();

    const urlDespesas = fetch.mock.calls.map(([u]) => String(u)).find((u) => u.includes('/api/despesas'));
    expect(Number(new URL(urlDespesas, 'http://x').searchParams.get('limit'))).toBeGreaterThan(50);
  });

  it('devolve categorias, que vêm como array cru', async () => {
    const cats = [{ id: 'c1', nome: 'Mercado', cor: '#000' }];
    mockApi({ despesas: { data: [] }, categorias: cats });

    const { cats: recebidas } = await buscarDados();
    expect(recebidas).toEqual(cats);
  });

  it('devolve listas vazias sem quebrar quando a resposta é inesperada', async () => {
    mockApi({ despesas: null, categorias: { erro: 'boom' } });

    const { docs, cats } = await buscarDados();
    expect(docs).toEqual([]);
    expect(cats).toEqual([]);
  });
});
