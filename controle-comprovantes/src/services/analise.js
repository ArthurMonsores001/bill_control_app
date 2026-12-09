import * as XLSX from 'xlsx';
import { chamarGroqChat, chamarGroqAudio, normalizarValor } from './groqClient.js';
import { CATEGORIAS, FORMAS, TIPOS_DOC, PERFIS, MAX_LINHAS_PLANILHA, TAMANHO_ANALISE_PX, QUALIDADE_ANALISE } from '../constants.js';
import { todayIso, lerBase64 } from '../utils/formatters.js';
import { pdfParaBase64, comprimirImagem } from '../utils/imagens.js';
import { PROMPT_ANALISE, PROMPT_PLANILHA, PROMPT_CHAT } from '../prompts.js';

export function normalizarResultado(r) {
  const obj = r && typeof r === 'object' ? r : {};

  const tipo = Object.prototype.hasOwnProperty.call(TIPOS_DOC, obj.tipo_documento)
    ? obj.tipo_documento : 'outro';
  const forma = Object.prototype.hasOwnProperty.call(FORMAS, obj.forma_pagamento)
    ? obj.forma_pagamento : 'desconhecido';
  const cat = Object.prototype.hasOwnProperty.call(CATEGORIAS, obj.categoria)
    ? obj.categoria : 'pontual';

  let valor = normalizarValor(obj.valor);

  let data = typeof obj.data === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.data)
    ? obj.data : null;
  if (data) {
    const p = data.split('-');
    const mm = parseInt(p[1], 10);
    const dd = parseInt(p[2], 10);
    if (mm > 12 && dd <= 12) {
      data = p[0] + '-' + String(dd).padStart(2, '0') + '-' + String(mm).padStart(2, '0');
    }
  }

  return {
    tipo_documento: tipo,
    forma_pagamento: forma,
    categoria: cat,
    valor,
    data,
    beneficiario: typeof obj.beneficiario === 'string' ? obj.beneficiario : '',
    descricao: typeof obj.descricao === 'string' ? obj.descricao : '',
    observacao: typeof obj.observacao === 'string' ? obj.observacao : '',
    perfil: ['empresa', 'pessoal', 'casa'].includes(obj.perfil) ? obj.perfil : null,
    status: obj.status === 'pendente' ? 'pendente' : 'pago',
    confianca: ['alta', 'media', 'baixa'].includes(obj.confianca) ? obj.confianca : 'media'
  };
}

export async function analisarArquivo(file) {
  // Foto de celular passa fácil de 5 MB e estoura o limite de corpo da API.
  // Reduz para JPEG antes de enviar; se o navegador não decodificar o formato,
  // manda o original e o servidor decide.
  let base64, mimeType = 'image/jpeg';
  if (file.type === 'application/pdf') {
    base64 = await pdfParaBase64(file);
  } else {
    try {
      base64 = await lerBase64(await comprimirImagem(file, TAMANHO_ANALISE_PX, QUALIDADE_ANALISE));
    } catch {
      base64 = await lerBase64(file);
      mimeType = file.type;
    }
  }

  let texto;
  try {
    texto = await chamarGroqChat({
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: PROMPT_ANALISE },
            { type: 'image_url', image_url: { url: 'data:' + mimeType + ';base64,' + base64 } }
          ]
        }
      ],
      maxTokens: 1024
    });
  } catch (e) {
    throw new Error(e.message);
  }

  let json;
  try {
    json = JSON.parse(texto);
  } catch (e) {
    throw new Error('Resposta do Groq em formato inesperado.');
  }

  return normalizarResultado(json);
}

// Se a planilha tiver coluna "Situação"/"Status", mantém só linhas pagas.
// Sem essa coluna, devolve as linhas intactas.
export function filtrarPagos(linhas) {
  const normalizar = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/^"|"$/g, '').trim().toLowerCase();
  const headerCels = linhas[0].split(';').map(normalizar);
  const idx = headerCels.findIndex((c) => c === 'situacao' || c === 'status' || c === 'situacao do pagamento');
  if (idx === -1) return linhas;
  return [linhas[0], ...linhas.slice(1).filter((l) => {
    const cel = normalizar(l.split(';')[idx] || '');
    return cel === 'pago' || cel === 'paga' || cel === 'pagamento efetuado' || cel === 'quitado';
  })];
}

export async function analisarPlanilha(file) {
  const buffer = await file.arrayBuffer();
  let texto;
  try {
    const wb = XLSX.read(buffer, { type: 'array' });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    texto = XLSX.utils.sheet_to_csv(sheet, { FS: ';' });
  } catch (e) {
    throw new Error('Não consegui ler a planilha. Verifique se o arquivo não está corrompido.');
  }

  let linhas = texto.split('\n').filter((l) => l.replace(/;/g, '').trim() !== '');
  if (!linhas.length) throw new Error('A planilha está vazia.');

  linhas = filtrarPagos(linhas);
  if (!linhas.length) throw new Error('Nenhum lançamento com situação "Pago" encontrado na planilha.');
  if (linhas.length > MAX_LINHAS_PLANILHA) throw new Error('Planilha muito grande (máx. ' + MAX_LINHAS_PLANILHA + ' linhas por importação). Divida em arquivos menores.');

  let conteudo;
  try {
    conteudo = await chamarGroqChat({
      messages: [{ role: 'user', content: PROMPT_PLANILHA + linhas.join('\n') }],
      maxTokens: 8000
    });
  } catch (e) {
    throw new Error(e.message);
  }

  let json;
  try {
    json = JSON.parse(conteudo);
  } catch (e) {
    throw new Error('Resposta do Groq em formato inesperado.');
  }

  const lista = Array.isArray(json.despesas) ? json.despesas : [];
  if (!lista.length) throw new Error('Nenhum lançamento encontrado na planilha.');

  return lista.map(normalizarResultado);
}

export async function analisarTexto(texto) {
  let conteudo;
  try {
    conteudo = await chamarGroqChat({
      messages: [{ role: 'user', content: PROMPT_CHAT(todayIso()) + texto }],
      maxTokens: 4000
    });
  } catch (e) {
    throw new Error(e.message);
  }

  let json;
  try {
    json = JSON.parse(conteudo);
  } catch (e) {
    throw new Error('Resposta do Groq em formato inesperado.');
  }

  const lista = Array.isArray(json.despesas) ? json.despesas : [];
  return lista.map(normalizarResultado);
}

export async function transcreverAudio(blob) {
  return chamarGroqAudio(blob);
}

export function exportarCsv(docs, categorias) {
  const cats = categorias || CATEGORIAS;
  const header = ['data', 'descricao', 'beneficiario', 'tipo_documento', 'forma_pagamento', 'categoria', 'valor', 'observacao', 'perfil'];
  const linhas = docs.map((d) => [
    d.data || '',
    d.descricao || '',
    d.beneficiario || '',
    TIPOS_DOC[d.tipo_documento] || d.tipo_documento || '',
    FORMAS[d.forma_pagamento] || d.forma_pagamento || '',
    cats[d.categoria] || d.categoria || '',
    typeof d.valor === 'number' ? String(d.valor.toFixed(2)).replace('.', ',') : '',
    d.observacao || '',
    PERFIS[d.perfil] || ''
  ]);
  const csv = [header].concat(linhas)
    .map((row) => row.map((c) => '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"').join(';'))
    .join('\n');

  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'despesas-' + todayIso() + '.csv';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}