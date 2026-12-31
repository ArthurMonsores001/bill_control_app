// fetch que estoura erro em status HTTP != 2xx (fetch sozinho NÃO lança em 401/500)
export async function okFetch(url, opts) {
  const res = await fetch(url, opts);
  if (!res.ok) throw new Error(`${url} retornou ${res.status}`);
  return res;
}

/** Contas a pagar. O default da rota e 'pago', entao aqui pede explicito. */
export async function buscarPendencias() {
  const r = await fetch('/api/despesas?status=pendente&limit=10000')
    .then((res) => res.json())
    .catch(() => null);
  return Array.isArray(r?.data) ? r.data : [];
}

async function jsonOuErro(resp) {
  // Sessao morta (o store e em memoria, entao restart do container derruba
  // todas). Recarregar cai no auth-check e leva pra tela de login, em vez de
  // mostrar "Nao autorizado" num card com a interface logada por tras.
  if (resp.status === 401) {
    location.reload();
    throw new Error('Sessão expirada');
  }
  const corpo = await resp.json().catch(() => ({}));
  if (!resp.ok && resp.status !== 409) throw new Error(corpo.error || `erro ${resp.status}`);
  return { status: resp.status, ...corpo };
}

const comJson = (url, method, corpo) =>
  fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo)
  }).then(jsonOuErro);

// ── planilhas ligadas ──
export const listarPlanilhas = () => fetch('/api/planilhas').then(jsonOuErro);
export const criarPlanilha = (p) => comJson('/api/planilhas', 'POST', p);
export const editarPlanilha = (id, p) => comJson(`/api/planilhas/${id}`, 'PUT', p);
export const removerPlanilha = (id) => fetch(`/api/planilhas/${id}`, { method: 'DELETE' }).then(jsonOuErro);
export const excluirDespesasDaPlanilha = (id) =>
  fetch(`/api/planilhas/${id}/despesas`, { method: 'DELETE' }).then(jsonOuErro);

// ── sincronizacao, sempre no escopo de uma planilha ──
export const sheetsPreview = (id) => fetch(`/api/sheets/${id}/preview`, { method: 'POST' }).then(jsonOuErro);
export const sheetsAnalisar = (id) => fetch(`/api/sheets/${id}/analisar`, { method: 'POST' }).then(jsonOuErro);

export const sheetsSync = (id, confirmarRemocao = false, padroes = {}, porLinha = {}) =>
  comJson(`/api/sheets/${id}/sync`, 'POST', { confirmarRemocao, padroes, porLinha });

export const sheetsMarcarSituacao = (despesaId, status) =>
  comJson(`/api/sheets/despesas/${despesaId}/situacao`, 'PUT', { status });

export const sheetsColunas = (id, opcoes) => comJson(`/api/sheets/${id}/colunas`, 'POST', opcoes);
export const sheetsAdicionar = (id, conta) => comJson(`/api/sheets/${id}/adicionar`, 'POST', conta);

export const buscarDuplicatas = () => fetch('/api/duplicatas').then(jsonOuErro);

export const excluirDuplicatas = (ids) =>
  fetch('/api/duplicatas', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids })
  }).then(jsonOuErro);

// GET /api/despesas responde { data, total, page, limit, totalPages } — nunca um array cru.
// Tratar a resposta como array zera a lista a cada reload.
export async function buscarDados() {
  const [despesas, categorias] = await Promise.all([
    fetch('/api/despesas?limit=10000').then(r => r.json()).catch(() => null),
    fetch('/api/categorias').then(r => r.json()).catch(() => null)
  ]);
  return {
    docs: Array.isArray(despesas?.data) ? despesas.data : [],
    cats: Array.isArray(categorias) ? categorias : []
  };
}
// ── integracoes (planilhas, conector do Claude, servicos) ──
export const buscarIntegracoes = (forcar = false) =>
  fetch('/api/integracoes' + (forcar ? '?forcar=1' : '')).then(jsonOuErro);
