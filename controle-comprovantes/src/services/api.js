// fetch que estoura erro em status HTTP != 2xx (fetch sozinho NÃO lança em 401/500)
export async function okFetch(url, opts) {
  const res = await fetch(url, opts);
  if (!res.ok) throw new Error(`${url} retornou ${res.status}`);
  return res;
}