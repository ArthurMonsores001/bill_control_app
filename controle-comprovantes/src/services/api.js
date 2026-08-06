// fetch que estoura erro em status HTTP != 2xx (fetch sozinho NÃO lança em 401/500)
export async function okFetch(url, opts) {
  const res = await fetch(url, opts);
  if (!res.ok) throw new Error(`${url} retornou ${res.status}`);
  return res;
}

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