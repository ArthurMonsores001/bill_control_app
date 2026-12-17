import { MESES } from '../constants.js';

/* ============================ formatação ============================ */

export const brl = (v) =>
  typeof v === 'number' && !isNaN(v)
    ? v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
    : 'R$ —';

export const compacto = (v) => {
  if (v < 1000) return String(Math.round(v));

  // O eixo tem 42px. Promova 1000k para 1M antes de exibir o rótulo.
  const unidades = ['k', 'M', 'B', 'T'];
  let valor = v / 1000;
  let i = 0;
  while (valor >= 999.5 && i < unidades.length - 1) {
    valor /= 1000;
    i++;
  }
  return Number(valor.toPrecision(3)) + unidades[i];
};

export const todayIso = () => {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dia = String(d.getDate()).padStart(2, '0');
  return d.getFullYear() + '-' + m + '-' + dia;
};

export const monthKey = (iso) => (iso || '').slice(0, 7);

export const monthLabel = (k) => {
  if (!k || k.length < 7) return k || '—';
  const partes = k.split('-');
  const m = parseInt(partes[1], 10);
  return MESES[m - 1] + '/' + partes[0].slice(2);
};

export const dataBr = (iso) => {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '—';
  const p = iso.split('-');
  return p[2] + '/' + p[1] + '/' + p[0];
};

/* ============================ ids e hash ============================ */

export const novoId = () =>
  (typeof crypto !== 'undefined' && crypto.randomUUID)
    ? crypto.randomUUID()
    : 'id-' + Date.now() + '-' + Math.floor(Math.random() * 1e6);

function hashSeed(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function barrasDoSeed(seed, qtd) {
  const out = [];
  let h = hashSeed(String(seed));
  for (let i = 0; i < qtd; i++) {
    h = Math.imul(h ^ (h >>> 13), 0x5bd1e995) >>> 0;
    out.push(1 + (h % 3));
  }
  return out;
}

/* ============================ arquivos ============================ */

export const lerBase64 = (file) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = () => reject(new Error('Falha ao ler o arquivo'));
    r.readAsDataURL(file);
  });

/* ============================ normalização de texto ============================ */

export const normalizarTexto = (s) =>
  (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();