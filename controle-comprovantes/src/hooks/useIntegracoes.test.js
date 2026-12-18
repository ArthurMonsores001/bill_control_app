import { describe, it, expect, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

vi.mock('../services/api.js', () => ({ buscarIntegracoes: vi.fn() }));
import { buscarIntegracoes } from '../services/api.js';
import { useIntegracoes } from './useIntegracoes.js';

const base = {
  planilhas: { estado: 'ok' },
  mcp: { estado: 'ok' },
  servicos: [{ nome: 'Banco de dados', estado: 'ok' }, { nome: 'IA (Groq)', estado: 'inativo' }]
};

describe('useIntegracoes', () => {
  it('nao busca enquanto nao esta autenticado', () => {
    buscarIntegracoes.mockClear();
    renderHook(() => useIntegracoes(false));
    expect(buscarIntegracoes).not.toHaveBeenCalled();
  });

  it('lista como problema so erro e atencao, com o nome do item', async () => {
    buscarIntegracoes.mockResolvedValue({ ...base, mcp: { estado: 'erro' }, planilhas: { estado: 'atencao' } });
    const { result } = renderHook(() => useIntegracoes(true));
    await waitFor(() => expect(result.current.dados).not.toBeNull());
    expect(result.current.problemas).toEqual([
      { nome: 'Planilhas Google', estado: 'atencao' },
      { nome: 'Conector do Claude', estado: 'erro' }
    ]);
  });

  it('tudo ok ou inativo nao gera problema', async () => {
    buscarIntegracoes.mockResolvedValue(base);
    const { result } = renderHook(() => useIntegracoes(true));
    await waitFor(() => expect(result.current.dados).not.toBeNull());
    expect(result.current.problemas).toEqual([]);
  });

  it('falha de rede marca falhou sem derrubar', async () => {
    buscarIntegracoes.mockRejectedValue(new Error('rede'));
    const { result } = renderHook(() => useIntegracoes(true));
    await waitFor(() => expect(result.current.falhou).toBe(true));
    expect(result.current.dados).toBeNull();
  });
});
