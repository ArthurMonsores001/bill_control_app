// "Hoje" em America/Sao_Paulo (AAAA-MM-DD). Na Vercel o servidor roda em UTC:
// entre 21h e meia-noite de Brasilia o relogio do servidor ja esta no dia seguinte.
export const hojeSaoPaulo = (agora = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(agora);

export const somarDias = (iso, n) => {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export const diasEntre = (iso, hoje) =>
  Math.round((new Date(iso + 'T00:00:00Z') - new Date(hoje + 'T00:00:00Z')) / 86400000);

export const faixaDe = (dias) =>
  dias < 0 ? 'atrasada' : dias === 0 ? 'hoje' : dias === 1 ? 'amanha' : 'em_breve';
