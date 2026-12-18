import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import ResumoMes, { calcularResumo } from './ResumoMes.jsx';

const HOJE = '2026-12-18';
const docs = [
  { id: 'a', data: '2026-12-02', valor: 1000 },
  { id: 'b', data: '2026-11-20', valor: 500 }
];
const pendencias = [
  { id: 'p1', data: '2026-12-15', valor: 400, descricao: 'Condomínio', origem: 'sheets' },
  { id: 'p2', data: '2026-12-18', valor: 600, descricao: 'Vivo' },
  { id: 'p3', data: '2027-01-05', valor: 999, descricao: 'Janeiro' }
];

describe('calcularResumo', () => {
  it('soma so o pago do mes e o que vence ate o fim dele', () => {
    const r = calcularResumo(docs, pendencias, HOJE);
    expect(r.pago).toBe(1000);
    expect(r.falta).toBe(1000);
    expect(r.atrasado).toBe(400);
    expect(r.fracao).toBe(0.5);
  });

  it('ordena as proximas pela data', () => {
    const r = calcularResumo(docs, pendencias, HOJE);
    expect(r.proximas.map((d) => d.id)).toEqual(['p1', 'p2', 'p3']);
  });

  it('sem nada no mes a fracao e zero, nao NaN', () => {
    expect(calcularResumo([], [], HOJE).fracao).toBe(0);
  });
});

describe('ResumoMes', () => {
  it('so conta de planilha tem botao de baixa', () => {
    render(<ResumoMes docs={[]} pendencias={pendencias} />);
    expect(screen.getByRole('button', { name: 'Marcar Condomínio como paga' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Marcar Vivo como paga' })).toBeNull();
  });

  it('mostra Em dia quando tudo do mes foi pago', () => {
    render(<ResumoMes docs={[{ id: 'x', data: new Date().toISOString().slice(0, 10), valor: 50 }]} pendencias={[]} />);
    expect(screen.getByText('Em dia')).toBeInTheDocument();
  });
});
