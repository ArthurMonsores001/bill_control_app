import { describe, it, expect } from 'vitest';
import { diasAte, urgencia, rotuloVencimento, somarDias, diaDaSemana, inicial } from './vencimento.js';

const HOJE = '2026-12-18';

describe('vencimento', () => {
  it('conta dias com sinal', () => {
    expect(diasAte('2026-12-15', HOJE)).toBe(-3);
    expect(diasAte('2026-12-18', HOJE)).toBe(0);
    expect(diasAte('2026-12-20', HOJE)).toBe(2);
    expect(diasAte('', HOJE)).toBeNull();
  });

  it('atravessa virada de mes e de ano', () => {
    expect(diasAte('2027-01-02', HOJE)).toBe(15);
    expect(somarDias('2026-12-30', 3)).toBe('2027-01-02');
  });

  it('urgencia: atrasada, hoje, com prazo', () => {
    expect(urgencia('2026-12-17', HOJE)).toBe('tomate');
    expect(urgencia(HOJE, HOJE)).toBe('ambar');
    expect(urgencia('2026-12-19', HOJE)).toBe('ok');
    expect(urgencia(null, HOJE)).toBe('ok');
  });

  it('texto do prazo', () => {
    expect(rotuloVencimento('2026-12-15', HOJE)).toBe('Venceu há 3 dias');
    expect(rotuloVencimento('2026-12-17', HOJE)).toBe('Venceu ontem');
    expect(rotuloVencimento(HOJE, HOJE)).toBe('Vence hoje');
    expect(rotuloVencimento('2026-12-19', HOJE)).toBe('Vence amanhã');
    expect(rotuloVencimento('2026-12-25', HOJE)).toBe('Vence em 7 dias');
    expect(rotuloVencimento(undefined, HOJE)).toBe('Sem data');
  });

  it('dia da semana e inicial', () => {
    expect(diaDaSemana('2026-12-18')).toBe('Sex');
    expect(inicial('  energisa')).toBe('E');
    expect(inicial('')).toBe('?');
  });
});
