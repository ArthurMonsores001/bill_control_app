/* Prazo de uma conta a pagar: quantos dias faltam, que cor usar e que texto mostrar.
   Datas sao ISO (AAAA-MM-DD); a conta e feita em UTC para nao depender do fuso. */

const DIA_MS = 86400000;

export function diasAte(iso, hoje) {
  if (!iso || !hoje) return null;
  return Math.round((new Date(iso + 'T00:00:00Z') - new Date(hoje + 'T00:00:00Z')) / DIA_MS);
}

/** tomate: atrasada, ambar: vence hoje, ok: ainda ha prazo. */
export function urgencia(iso, hoje) {
  const d = diasAte(iso, hoje);
  if (d === null) return 'ok';
  if (d < 0) return 'tomate';
  if (d === 0) return 'ambar';
  return 'ok';
}

export function rotuloVencimento(iso, hoje) {
  const d = diasAte(iso, hoje);
  if (d === null) return 'Sem data';
  if (d < 0) return d === -1 ? 'Venceu ontem' : `Venceu há ${-d} dias`;
  if (d === 0) return 'Vence hoje';
  if (d === 1) return 'Vence amanhã';
  return `Vence em ${d} dias`;
}

/** Soma `n` dias a uma data ISO. */
export function somarDias(iso, n) {
  const t = new Date(iso + 'T00:00:00Z');
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

const SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export function diaDaSemana(iso) {
  return SEMANA[new Date(iso + 'T00:00:00Z').getUTCDay()];
}

/** Inicial maiuscula para o círculo da conta. */
export function inicial(texto) {
  const t = (texto || '').trim();
  return t ? t[0].toLocaleUpperCase('pt-BR') : '?';
}
