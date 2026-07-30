import { describe, it, expect } from 'vitest';
import { normalizarValor, parseValorParaFloat } from './groqClient.js';

describe('normalizarValor', () => {
  it('deve retornar o próprio número quando for number', () => {
    expect(normalizarValor(154.90)).toBe(154.90);
    expect(normalizarValor(0)).toBe(0);
    expect(normalizarValor(1000)).toBe(1000);
  });

  it('deve converter string com vírgula (formato BR)', () => {
    expect(normalizarValor('154,90')).toBe(154.90);
    expect(normalizarValor('1.234,56')).toBe(1234.56);
    expect(normalizarValor('0,50')).toBe(0.50);
  });

  it('deve converter string com ponto decimal', () => {
    expect(normalizarValor('154.90')).toBe(154.90);
    expect(normalizarValor('99.9')).toBe(99.9);
  });

  it('deve remover caracteres não numéricos', () => {
    expect(normalizarValor('R$ 154,90')).toBe(154.90);
    expect(normalizarValor('R$1.234,56')).toBe(1234.56);
  });

  it('deve retornar null para valores inválidos', () => {
    expect(normalizarValor('abc')).toBeNull();
    expect(normalizarValor(null)).toBeNull();
    expect(normalizarValor(undefined)).toBeNull();
    expect(normalizarValor('')).toBeNull();
  });
});

describe('parseValorParaFloat', () => {
  it('deve converter string BR para float', () => {
    expect(parseValorParaFloat('154,90')).toBe(154.90);
    expect(parseValorParaFloat('1.234,56')).toBe(1234.56);
    expect(parseValorParaFloat('99.9')).toBe(99.9);
  });

  it('deve retornar o número quando for number', () => {
    expect(parseValorParaFloat(154.90)).toBe(154.90);
  });

  it('deve retornar NaN para valores inválidos', () => {
    expect(parseValorParaFloat('abc')).toBeNaN();
    expect(parseValorParaFloat('')).toBeNaN();
    expect(parseValorParaFloat(null)).toBeNaN();
  });
});