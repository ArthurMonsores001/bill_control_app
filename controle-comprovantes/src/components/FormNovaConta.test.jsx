import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { vi } from 'vitest';
import FormNovaConta from './FormNovaConta.jsx';
import { sheetsAdicionar, sheetsColunas } from '../services/api.js';

vi.mock('../services/api.js', () => ({ sheetsAdicionar: vi.fn(), sheetsColunas: vi.fn() }));
const planilhas = [{ id: 'a', nome: 'Teste A' }, { id: 'b', nome: 'Teste B' }];
const info = {
  versao: 'v1', sincronizavel: true, colunas: [
    { campo: 'data', nome: 'Vencimento', col: 0 },
    { campo: 'valor', nome: 'Valor', col: 1 }
  ]
};
beforeEach(() => {
  vi.resetAllMocks();
  sheetsColunas.mockResolvedValue(info);
});

it('não sugere hoje, rejeita vazio e impede clique repetido', async () => {
  const onSalvo = vi.fn();
  sheetsAdicionar.mockResolvedValue({ soPlanilha: true });
  render(<FormNovaConta planilhas={planilhas} onSalvo={onSalvo} />);
  expect((await screen.findByLabelText('Vencimento')).value).toBe('');
  const botao = screen.getByText('Adicionar na planilha');
  fireEvent.click(botao);
  expect(sheetsAdicionar).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Valor'), { target: { value: '1.234,56' } });
  expect(screen.getByRole('status').textContent).toContain('só na planilha');
  fireEvent.click(botao);
  fireEvent.click(botao);
  await waitFor(() => expect(onSalvo).toHaveBeenCalledWith(expect.objectContaining({ mensagem: expect.stringContaining('só na planilha') })));
  expect(sheetsAdicionar).toHaveBeenCalledTimes(1);
  expect(sheetsAdicionar).toHaveBeenCalledWith('a', { data: '', valor: '1234.56', versao: 'v1' });
});

it('avisa sobre dados do Chat, campos extras e troca de planilha', async () => {
  sheetsColunas.mockResolvedValueOnce(info).mockResolvedValueOnce({ ...info, colunas: [{ campo: 'extra9', nome: 'Nota', col: 9, extra: true }] });
  render(<FormNovaConta inicial={{ beneficiario: 'Exemplo', valor: 15, data: '2027-01-01' }} planilhas={planilhas} />);
  await screen.findByText(/não serão salvos em Teste A: Loja/);
  screen.getByText(/entra como paga/);
  fireEvent.change(screen.getByLabelText('Planilha'), { target: { value: 'b' } });
  await screen.findByLabelText('Nota');
  expect(screen.queryByLabelText('Valor')).toBeNull();
  screen.getByText(/Só na planilha: Nota/);
});

it('exige confirmação e permite recuperar falha na leitura', async () => {
  sheetsColunas.mockRejectedValueOnce(new Error('Falha')).mockResolvedValueOnce({
    ...info, confirmar: true, aba: 'Aba', abas: ['Aba'], linha: 2
  });
  render(<FormNovaConta planilhas={planilhas} />);
  await screen.findByText(/Teste A: Falha/);
  fireEvent.click(screen.getByText('Tentar novamente'));
  fireEvent.click(await screen.findByText('Confirmar cabeçalho'));
  await screen.findByLabelText('Valor');
  expect(sheetsColunas).toHaveBeenLastCalledWith('a', { escolha: { aba: 'Aba', linha: 2 }, confirmar: 'v1' });
});

it('bloqueia Situação após H apenas quando a conta entraria no app', async () => {
  sheetsColunas.mockResolvedValue({
    ...info, situacaoFora: true, temSituacao: true,
    colunas: [...info.colunas, { nome: 'Situação', col: 8, campo: 'status', extra: true }]
  });
  render(<FormNovaConta planilhas={planilhas} inicial={{ valor: 1, data: '2027-04-01' }} />);
  const botao = await screen.findByText('Adicionar na planilha');
  expect(botao.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText('Valor'), { target: { value: '' } });
  expect(botao.disabled).toBe(false);
  screen.getByText(/só na planilha porque falta Valor/);
});

it('não envia valor inválido', async () => {
  render(<FormNovaConta planilhas={planilhas} />);
  fireEvent.change(await screen.findByLabelText('Valor'), { target: { value: '12abc' } });
  fireEvent.click(screen.getByText('Adicionar na planilha'));
  screen.getByText(/Valor inválido/);
  expect(sheetsAdicionar).not.toHaveBeenCalled();
});

it('mantém os campos conhecidos editados na troca e descarta os extras', async () => {
  sheetsColunas.mockResolvedValue({ ...info, colunas: [
    ...info.colunas, { campo: 'extra2', nome: 'Nota', col: 2, extra: true }
  ] });
  render(<FormNovaConta planilhas={planilhas} inicial={{ valor: 12 }} />);
  fireEvent.change(await screen.findByLabelText('Valor'), { target: { value: '35,90' } });
  fireEvent.change(screen.getByLabelText('Nota'), { target: { value: 'apenas A' } });
  fireEvent.change(screen.getByLabelText('Planilha'), { target: { value: 'b' } });
  expect((await screen.findByLabelText('Valor')).value).toBe('35,90');
  expect(screen.getByLabelText('Nota').value).toBe('');
});

it('não avisa que a conta entra paga quando Situação tem fórmula', async () => {
  sheetsColunas.mockResolvedValue({ ...info, temSituacao: true });
  render(<FormNovaConta planilhas={planilhas} inicial={{ data: '2027-02-01', valor: 25 }} />);
  await screen.findByText(/Situação sem fórmula/);
  expect(screen.queryByText(/entra como paga/)).toBeNull();
});
