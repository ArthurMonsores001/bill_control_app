// Sobe as imagens de uma pasta (ex.: server/uploads da VPS) para o Supabase Storage.
// Uso: SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node migrar-imagens.js <pasta>
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { salvarImagem, usaStorage, idValido } from './imagens.js';

const pasta = process.argv[2];
if (!pasta) throw new Error('Informe a pasta: node migrar-imagens.js <pasta>');
if (!usaStorage()) throw new Error('Defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY');

let ok = 0, falhas = 0;
for (const nome of readdirSync(pasta).filter((n) => n.endsWith('.jpg'))) {
  const id = nome.slice(0, -4);
  if (!idValido(id)) { console.warn('ignorado (nome invalido):', nome); continue; }
  try {
    await salvarImagem(id, readFileSync(join(pasta, nome)));
    ok++;
  } catch (e) {
    falhas++;
    console.error('falhou:', nome, e.message);
  }
}
console.log(`enviadas: ${ok}, falhas: ${falhas}`);
process.exitCode = falhas ? 1 : 0;
