import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import AbaChat from './AbaChat.jsx';
import { analisarTexto } from '../services/analise.js';
import { sheetsAdicionar, sheetsColunas } from '../services/api.js';

vi.mock('./FormRevisao.jsx', () => ({ default: () => null }));
vi.mock('../services/analise.js', () => ({ analisarTexto: vi.fn() }));
vi.mock('../services/api.js', () => ({ sheetsAdicionar: vi.fn(), sheetsColunas: vi.fn() }));

beforeAll(() => { HTMLElement.prototype.scrollIntoView = vi.fn(); });
afterAll(() => { delete HTMLElement.prototype.scrollIntoView; });

it.each([
  ['valor apagado', '', 'Teste', 'Teste'],
  ['sem coluna Valor', null, 'Teste', 'Teste'],
  ['valor e nome corrigidos', '90,50', 'Outro', 'Outro · R$ 90,50'],
  ['nome apagado', '85', '', 'despesa · R$ 85,00'],
  ['sem alterações', '85', 'Teste', 'Teste · R$ 85,00']
])('cartão do Chat | %s', async (_, valor, nome, esperado) => {
  analisarTexto.mockResolvedValueOnce([{ status: 'pendente', descricao: 'Teste', beneficiario: 'Loja original', valor: 85 }]);
  const colunas = [{ campo: 'descricao', nome: 'Observação', col: 0 }];
  if (valor !== null) colunas.push({ campo: 'valor', nome: 'Valor', col: 1 });
  sheetsColunas.mockResolvedValueOnce({ colunas, versao: 'v1' });
  sheetsAdicionar.mockResolvedValueOnce({ soPlanilha: true });
  render(<AbaChat planilhas={[{ id: 'a', nome: 'Exemplo' }]} avisar={vi.fn()} onSincronizado={vi.fn()} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'conta de teste 85 reais para pagar' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
  fireEvent.change(await screen.findByLabelText('Observação'), { target: { value: nome } });
  if (valor !== null) fireEvent.change(screen.getByLabelText('Valor'), { target: { value: valor } });
  fireEvent.click(screen.getByText('Adicionar na planilha'));
  await screen.findByText('Salva só na planilha: ' + esperado);
});
