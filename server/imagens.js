import { writeFileSync, existsSync, unlinkSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

/**
 * Imagens dos comprovantes. Com SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY vao
 * para um bucket privado do Supabase Storage (necessario na Vercel, onde o
 * disco nao persiste). Sem elas, ficam em server/uploads como antes.
 */

const __dirname = dirname(fileURLToPath(import.meta.url));
export const UPLOADS = join(__dirname, 'uploads');
const BUCKET = process.env.SUPABASE_BUCKET || 'comprovantes';
// O id vira caminho de arquivo/objeto: so letras, numeros, - e _.
const ID_VALIDO = /^[A-Za-z0-9_-]{1,100}$/;

export const idValido = (id) => typeof id === 'string' && ID_VALIDO.test(id);

function supabase() {
  const url = process.env.SUPABASE_URL;
  const chave = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && chave ? { url: url.replace(/\/+$/, ''), chave } : null;
}

export const usaStorage = () => Boolean(supabase());

async function storage(caminho, { headers, ...opcoes }) {
  const s = supabase();
  const resp = await fetch(`${s.url}/storage/v1/${caminho}`, {
    ...opcoes,
    headers: { Authorization: `Bearer ${s.chave}`, apikey: s.chave, ...headers }
  });
  if (!resp.ok) throw Object.assign(new Error(`storage respondeu ${resp.status}`), { status: resp.status });
  return resp;
}

export async function salvarImagem(id, buffer) {
  if (!idValido(id)) throw Object.assign(new Error('id invalido'), { status: 400 });
  if (usaStorage()) {
    await storage(`object/${BUCKET}/${id}.jpg`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/jpeg', 'x-upsert': 'true' },
      body: buffer
    });
    return;
  }
  mkdirSync(UPLOADS, { recursive: true });
  writeFileSync(join(UPLOADS, id + '.jpg'), buffer);
}

/**
 * Onde servir a imagem: `{ url }` (URL assinada de 60 s do Storage) ou
 * `{ arquivo }` (caminho no disco). `null` quando nao existe.
 */
export async function localizarImagem(id) {
  if (!idValido(id)) return null;
  if (usaStorage()) {
    try {
      const resp = await storage(`object/sign/${BUCKET}/${id}.jpg`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expiresIn: 60 })
      });
      const { signedURL } = await resp.json();
      return signedURL ? { url: `${supabase().url}/storage/v1${signedURL}` } : null;
    } catch (e) {
      // o Storage responde 400 ou 404 para objeto inexistente
      if (e.status === 400 || e.status === 404) return null;
      throw e;
    }
  }
  const arquivo = join(UPLOADS, id + '.jpg');
  return existsSync(arquivo) ? { arquivo } : null;
}

/** Apaga as imagens das despesas. Falha aqui so deixa arquivo orfao, nunca derruba a exclusao. */
export async function apagarImagens(ids) {
  const validos = ids.filter(idValido);
  if (!validos.length) return;
  try {
    if (usaStorage()) {
      await storage(`object/${BUCKET}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefixes: validos.map((id) => id + '.jpg') })
      });
      return;
    }
    for (const id of validos) {
      try { unlinkSync(join(UPLOADS, id + '.jpg')); } catch {}
    }
  } catch (e) {
    console.error('[imagens] falha ao apagar:', e.message);
  }
}
