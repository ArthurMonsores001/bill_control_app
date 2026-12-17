import { describe, it, expect } from 'vitest';
import { brl, compacto, todayIso, monthKey, monthLabel, dataBr, novoId, normalizarTexto } from './formatters.js';

describe('brl', () => {
  it('deve formatar valor numérico para moeda brasileira', () => {
    expect(brl(154.90)).toBe('R$\xa0154,90');
    expect(brl(0)).toBe('R$\xa00,00');
    expect(brl(1000)).toBe('R$\xa01.000,00');
    expect(brl(1.5)).toBe('R$\xa01,50');
  });

  it('deve retornar "R$ —" para valores inválidos', () => {
    expect(brl(NaN)).toBe('R$ —');
    expect(brl(null)).toBe('R$ —');
    expect(brl(undefined)).toBe('R$ —');
    expect(brl('abc')).toBe('R$ —');
  });
});

describe('compacto', () => {
  it('mantém os rótulos curtos nos eixos de gráficos', () => {
    expect(compacto(350000)).toBe('350k');
    expect(compacto(999999)).toBe('1M');
    expect(compacto(1400000)).toBe('1.4M');
    expect(compacto(350000000)).toBe('350M');
    expect(compacto(1050000000)).toBe('1.05B');
    expect(compacto(1400000000)).toBe('1.4B');
  });

  it('deve abreviar valores >= 1000', () => {
    expect(compacto(1000)).toBe('1k');
    expect(compacto(1500)).toBe('1.5k');
    expect(compacto(2000)).toBe('2k');
    expect(compacto(12345)).toBe('12.3k');
  });

  it('deve retornar valor inteiro para < 1000', () => {
    expect(compacto(999)).toBe('999');
    expect(compacto(50)).toBe('50');
    expect(compacto(0)).toBe('0');
  });
});

describe('todayIso', () => {
  it('deve retornar data no formato YYYY-MM-DD', () => {
    const result = todayIso();
    expect(result).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('monthKey', () => {
  it('deve extrair YYYY-MM de uma data ISO', () => {
    expect(monthKey('2026-07-29')).toBe('2026-07');
    expect(monthKey('2025-01-01')).toBe('2025-01');
  });

  it('deve retornar string vazia para valor vazio', () => {
    expect(monthKey('')).toBe('');
    expect(monthKey(null)).toBe('');
  });
});

describe('monthLabel', () => {
  it('deve formatar mês corretamente', () => {
    expect(monthLabel('2026-07')).toBe('jul/26');
    expect(monthLabel('2026-01')).toBe('jan/26');
    expect(monthLabel('2026-12')).toBe('dez/26');
  });

  it('deve retornar "—" para valores inválidos', () => {
    expect(monthLabel('')).toBe('—');
    expect(monthLabel(null)).toBe('—');
  });
});

describe('dataBr', () => {
  it('deve converter ISO para formato brasileiro', () => {
    expect(dataBr('2026-07-29')).toBe('29/07/2026');
    expect(dataBr('2025-01-05')).toBe('05/01/2025');
  });

  it('deve retornar "—" para valores inválidos', () => {
    expect(dataBr('')).toBe('—');
    expect(dataBr('abc')).toBe('—');
    expect(dataBr(null)).toBe('—');
  });
});

describe('novoId', () => {
  it('deve gerar uma string não vazia', () => {
    const id = novoId();
    expect(typeof id).toBe('string');
    expect(id.length).toBeGreaterThan(0);
  });

  it('deve gerar IDs únicos', () => {
    const ids = new Set();
    for (let i = 0; i < 100; i++) ids.add(novoId());
    expect(ids.size).toBe(100);
  });
});

describe('normalizarTexto', () => {
  it('deve remover acentos e converter para minúsculas', () => {
    expect(normalizarTexto('Açaí')).toBe('acai');
    expect(normalizarTexto('São Paulo')).toBe('sao paulo');
    expect(normalizarTexto('CÓDIGO')).toBe('codigo');
  });

  it('deve lidar com strings vazias', () => {
    expect(normalizarTexto('')).toBe('');
    expect(normalizarTexto(null)).toBe('');
  });
});