import React, { useState, useEffect, useMemo, useRef } from 'react';
import * as XLSX from 'xlsx';
import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;
import {
  Upload, FileText, Image as ImageIcon, Trash2, Plus, Download,
  LayoutDashboard, Receipt, ListFilter, AlertTriangle, Loader2, RotateCcw, PencilLine, X, Check,
  MessageCircle, Mic, Send, Square, Search
} from 'lucide-react';
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid,
  PieChart, Pie, Cell
} from 'recharts';

/* ============================ constantes ============================ */

const STORAGE_KEY = 'comprovantes-docs-v1';

const GROQ_MODEL = 'meta-llama/llama-4-scout-17b-16e-instruct';

const COR = {
  pix: '#0E9888',
  cartao: '#5B5BD6',
  boleto: '#B07D10',
  debito: '#64748B',
  dinheiro: '#4D7C0F',
  desconhecido: '#98A2B3',
  mensal: '#175CD3',
  pontual: '#667085',
  imposto: '#B42318',
  ink: '#16181D'
};

const FORMAS = {
  pix: 'PIX',
  cartao: 'Cartão',
  boleto: 'Boleto',
  debito: 'Débito',
  dinheiro: 'Dinheiro',
  desconhecido: 'Não identificado'
};

const CATEGORIAS = {
  mensal: 'Mensal',
  pontual: 'Pontual',
  imposto: 'Imposto'
};

const TIPOS_DOC = {
  boleto: 'Boleto',
  comprovante: 'Comprovante',
  conta: 'Conta',
  nota_fiscal: 'Nota fiscal',
  outro: 'Outro'
};

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

const TIPOS_ACEITOS = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif'];

const ehPlanilha = (file) => {
  const nome = ((file && file.name) || '').toLowerCase();
  return nome.endsWith('.csv') || nome.endsWith('.xlsx') || nome.endsWith('.xls');
};

const CATS_KEY = 'comprovantes-cats-v1';
const PALETA_CATS = ['#9333EA', '#C2410C', '#0E7490', '#BE185D', '#7C3AED', '#A16207'];

const PERFIS = {
  empresa: 'Empresa',
  pessoal: 'Pessoal',
  casa: 'Contas Mensais da Casa'
};

const COR_PERFIL = {
  empresa: '#0E7490',
  pessoal: '#7C3AED',
  casa: '#C2410C'
};

async function pdfParaBase64(file) {
  const buffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
  const page = await pdf.getPage(1);
  const viewport = page.getViewport({ scale: 2.0 });
  const canvas = document.createElement('canvas');
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
  return canvas.toDataURL('image/png').split(',')[1];
}

/* ===================== imagens (IndexedDB) ===================== */

const IDB_NOME = 'comprovantes-imagens-v1';

function abrirIdb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NOME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('imagens');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txImagem(modo, acao) {
  return abrirIdb().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction('imagens', modo);
    const pedido = acao(tx.objectStore('imagens'));
    tx.oncomplete = () => { db.close(); resolve(pedido ? pedido.result : undefined); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  }));
}

const salvarImagem = (id, blob) => txImagem('readwrite', (st) => st.put(blob, id));
const obterImagem = (id) => txImagem('readonly', (st) => st.get(id));
const excluirImagem = (id) => txImagem('readwrite', (st) => st.delete(id));

async function comprimirImagem(arquivo) {
  const url = URL.createObjectURL(arquivo);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('imagem inválida'));
      i.src = url;
    });
    const max = 1200;
    const escala = Math.min(1, max / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * escala));
    canvas.height = Math.max(1, Math.round(img.height * escala));
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8));
    if (!blob) throw new Error('falha ao comprimir');
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/* ============================ helpers ============================ */

const brl = (v) =>
  typeof v === 'number' && !isNaN(v)
    ? v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
    : 'R$ —';

const compacto = (v) => {
  if (v >= 1000) {
    const k = v / 1000;
    return (k % 1 === 0 ? k.toFixed(0) : k.toFixed(1)) + 'k';
  }
  return String(Math.round(v));
};

const todayIso = () => {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dia = String(d.getDate()).padStart(2, '0');
  return d.getFullYear() + '-' + m + '-' + dia;
};

const monthKey = (iso) => (iso || '').slice(0, 7);

const monthLabel = (k) => {
  if (!k || k.length < 7) return k || '—';
  const partes = k.split('-');
  const m = parseInt(partes[1], 10);
  return MESES[m - 1] + '/' + partes[0].slice(2);
};

const dataBr = (iso) => {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '—';
  const p = iso.split('-');
  return p[2] + '/' + p[1] + '/' + p[0];
};

const novoId = () =>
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

function barrasDoSeed(seed, qtd) {
  const out = [];
  let h = hashSeed(String(seed));
  for (let i = 0; i < qtd; i++) {
    h = Math.imul(h ^ (h >>> 13), 0x5bd1e995) >>> 0;
    out.push(1 + (h % 3));
  }
  return out;
}

const lerBase64 = (file) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = () => reject(new Error('Falha ao ler o arquivo'));
    r.readAsDataURL(file);
  });

/* ============================ storage ============================ */

function carregarDocs() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

function salvarDocs(docs) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(docs));
  } catch (e) {
    console.error('Falha ao salvar:', e);
  }
}

function carregarCats() {
  try {
    const raw = localStorage.getItem(CATS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

function salvarCats(cats) {
  try {
    localStorage.setItem(CATS_KEY, JSON.stringify(cats));
  } catch (e) {
    console.error('Falha ao salvar categorias:', e);
  }
}

/* ============================ análise (API) ============================ */

const PROMPT_ANALISE = `Você analisa documentos financeiros brasileiros: boletos, comprovantes de pagamento (PIX, TED, cartão), contas de consumo, faturas e notas fiscais.

Extraia os dados do documento e responda APENAS com um JSON válido, sem markdown, sem crases e sem nenhum texto antes ou depois:

{
  "tipo_documento": "boleto" | "comprovante" | "conta" | "nota_fiscal" | "outro",
  "forma_pagamento": "pix" | "cartao" | "boleto" | "debito" | "dinheiro" | "desconhecido",
  "categoria": "mensal" | "pontual" | "imposto",
  "valor": numero decimal com ponto (ex: 154.90),
  "data": "AAAA-MM-DD",
  "beneficiario": "quem recebe o pagamento",
  "observacao": "detalhe util mencionado (ex: parcela 2 de 5, boleto unico) ou null",
  "descricao": "descricao curta do gasto (ex: Conta de luz - Light, Internet Vivo Fibra)",
  "confianca": "alta" | "media" | "baixa"
}

Regras:
- categoria "mensal": contas recorrentes (luz, agua, internet, telefone, aluguel, condominio, mensalidade, assinatura, streaming).
- categoria "imposto": tributos e taxas governamentais (IPTU, IPVA, DARF, DAS, GPS, ISS, taxas de orgaos publicos).
- categoria "pontual": compras e pagamentos avulsos.
- Em boletos, use a data de vencimento. Em comprovantes, use a data do pagamento.
- forma_pagamento "boleto" quando o documento for um boleto ou o pagamento tiver sido via codigo de barras / linha digitavel.
- Se um campo nao puder ser identificado com seguranca, use null nesse campo e ajuste "confianca".
- MUITO IMPORTANTE sobre datas: documentos brasileiros usam dd/mm/aaaa. O PRIMEIRO numero e o DIA, o SEGUNDO e o MES. Converta SEMPRE para AAAA-MM-DD. Exemplo: "15/03/2025" vira "2025-03-15", NUNCA "2025-15-03".
- MUITO IMPORTANTE sobre valores: o formato brasileiro usa ponto como separador de milhar e virgula como decimal. "1.234,56" significa 1234.56. "R$ 154,90" significa 154.90.
- Leia o documento com atencao antes de responder. Procure o valor TOTAL do documento (nao parcelas ou juros). Confira digito por digito valores e datas.`;

function normalizarResultado(r) {
  const obj = r && typeof r === 'object' ? r : {};

  const tipo = Object.prototype.hasOwnProperty.call(TIPOS_DOC, obj.tipo_documento)
    ? obj.tipo_documento : 'outro';
  const forma = Object.prototype.hasOwnProperty.call(FORMAS, obj.forma_pagamento)
    ? obj.forma_pagamento : 'desconhecido';
  const cat = Object.prototype.hasOwnProperty.call(CATEGORIAS, obj.categoria)
    ? obj.categoria : 'pontual';

  let valor = obj.valor;
  if (typeof valor === 'string') {
    const s = valor.replace(/[^\d.,-]/g, '');
    valor = s.includes(',')
      ? parseFloat(s.replace(/\./g, '').replace(',', '.'))
      : parseFloat(s);
  }
  if (typeof valor !== 'number' || isNaN(valor) || valor < 0) valor = null;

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
    confianca: ['alta', 'media', 'baixa'].includes(obj.confianca) ? obj.confianca : 'media'
  };
}

async function analisarArquivo(file) {
  let base64, mimeType;
  if (file.type === 'application/pdf') {
    base64 = await pdfParaBase64(file);
    mimeType = 'image/png';
  } else {
    base64 = await lerBase64(file);
    mimeType = file.type;
  }

  let resp;
  try {
    resp = await fetch('/api/groq/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: GROQ_MODEL,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: PROMPT_ANALISE },
              { type: 'image_url', image_url: { url: 'data:' + mimeType + ';base64,' + base64 } }
            ]
          }
        ],
        response_format: { type: 'json_object' },
        temperature: 0,
        max_tokens: 1024
      })
    });
  } catch (e) {
    throw new Error('Erro de conexão com Groq. Verifique sua internet.');
  }

  let data = null;
  try {
    data = await resp.json();
  } catch (e) {
    throw new Error('Groq não retornou resposta válida. Tente de novo.');
  }

  if (!resp.ok) {
    const msg = data && data.error && data.error.message ? data.error.message : 'Erro ' + resp.status + ' no Groq';
    throw new Error(msg);
  }

  const texto = data.choices && data.choices[0] && data.choices[0].message
    ? data.choices[0].message.content : '';

  let json;
  try {
    json = JSON.parse(texto);
  } catch (e) {
    throw new Error('Resposta do Groq em formato inesperado.');
  }

  return normalizarResultado(json);
}

const PROMPT_PLANILHA = `Você recebe abaixo o conteúdo de uma planilha financeira brasileira (boletos, contas, despesas). Cada linha costuma ser um lançamento.

Extraia TODOS os lançamentos e responda APENAS com um JSON válido neste formato, sem markdown e sem texto extra:

{"despesas": [ ... ]}

Cada item do array "despesas" segue:
{
  "tipo_documento": "boleto" | "comprovante" | "conta" | "nota_fiscal" | "outro",
  "forma_pagamento": "pix" | "cartao" | "boleto" | "debito" | "dinheiro" | "desconhecido",
  "categoria": "mensal" | "pontual" | "imposto",
  "valor": numero decimal com ponto (ex: 154.90),
  "data": "AAAA-MM-DD",
  "beneficiario": "quem recebe o pagamento",
  "observacao": "detalhe util mencionado (ex: parcela 2 de 5, boleto unico) ou null",
  "descricao": "descricao curta do gasto",
  "confianca": "alta" | "media" | "baixa"
}

Regras:
- Datas brasileiras sao dd/mm/aaaa: o PRIMEIRO numero e o DIA, o SEGUNDO e o MES. Converta para AAAA-MM-DD.
- Valores brasileiros usam virgula como decimal: "1.234,56" significa 1234.56.
- Ignore linhas de cabecalho, totais, subtotais e linhas vazias.
- Se houver coluna de situacao/status do pagamento, inclua APENAS lancamentos pagos (ex: "Pago"). Ignore pendentes, em aberto, vencidos, cancelados ou agendados.
- categoria "mensal": contas recorrentes (luz, agua, internet, telefone, aluguel, condominio, assinatura).
- categoria "imposto": tributos (IPTU, IPVA, DARF, DAS, taxas governamentais).
- categoria "pontual": o restante.
- Se um campo nao existir na planilha, use null.

Conteúdo da planilha:
`;

// Se a planilha tiver coluna "Situação"/"Status", mantém só linhas pagas.
// Sem essa coluna, devolve as linhas intactas.
function filtrarPagos(linhas) {
  const normalizar = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/^"|"$/g, '').trim().toLowerCase();
  const headerCels = linhas[0].split(';').map(normalizar);
  const idx = headerCels.findIndex((c) => c === 'situacao' || c === 'status' || c === 'situacao do pagamento');
  if (idx === -1) return linhas;
  return [linhas[0], ...linhas.slice(1).filter((l) => {
    const cel = normalizar(l.split(';')[idx] || '');
    return cel === 'pago' || cel === 'paga' || cel === 'pagamento efetuado' || cel === 'quitado';
  })];
}

async function analisarPlanilha(file) {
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
  if (linhas.length > 120) throw new Error('Planilha muito grande (máx. 120 linhas por importação). Divida em arquivos menores.');

  let resp;
  try {
    resp = await fetch('/api/groq/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: GROQ_MODEL,
        messages: [{ role: 'user', content: PROMPT_PLANILHA + linhas.join('\n') }],
        response_format: { type: 'json_object' },
        temperature: 0,
        max_tokens: 8000
      })
    });
  } catch (e) {
    throw new Error('Erro de conexão com Groq. Verifique sua internet.');
  }

  let data = null;
  try {
    data = await resp.json();
  } catch (e) {
    throw new Error('Groq não retornou resposta válida. Tente de novo.');
  }

  if (!resp.ok) {
    const msg = data && data.error && data.error.message ? data.error.message : 'Erro ' + resp.status + ' no Groq';
    throw new Error(msg);
  }

  const conteudo = data.choices && data.choices[0] && data.choices[0].message
    ? data.choices[0].message.content : '';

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

/* ============================ chat ============================ */

const PROMPT_CHAT = (hoje) => `Você recebe uma mensagem em português descrevendo um ou mais gastos pessoais. Hoje é ${hoje}.

Extraia TODAS as despesas mencionadas e responda APENAS com um JSON válido neste formato, sem markdown e sem texto extra:

{"despesas": [ ... ]}

Cada item do array "despesas" segue:
{
  "tipo_documento": "boleto" | "comprovante" | "conta" | "nota_fiscal" | "outro",
  "forma_pagamento": "pix" | "cartao" | "boleto" | "debito" | "dinheiro" | "desconhecido",
  "categoria": "mensal" | "pontual" | "imposto",
  "perfil": "empresa" | "pessoal" | "casa" | null,
  "valor": numero decimal com ponto (ex: 154.90),
  "data": "AAAA-MM-DD",
  "beneficiario": "quem recebe o pagamento",
  "observacao": "detalhe util mencionado (ex: parcela 2 de 5, boleto unico) ou null",
  "descricao": "descricao curta do gasto",
  "confianca": "alta" | "media" | "baixa"
}

Regras:
- Datas relativas: "hoje" = ${hoje}; "ontem" = um dia antes; "anteontem" = dois dias antes. Sem data mencionada, use ${hoje}.
- Datas brasileiras sao dd/mm: o PRIMEIRO numero e o DIA. Converta para AAAA-MM-DD.
- Valores brasileiros usam virgula como decimal: "1.234,56" significa 1234.56. "50 reais" = 50.00.
- categoria "mensal": contas recorrentes (luz, agua, internet, telefone, aluguel, condominio, assinatura).
- categoria "imposto": tributos (IPTU, IPVA, DARF, DAS, taxas governamentais).
- categoria "pontual": o restante (mercado, farmacia, lazer, transporte etc).
- perfil "empresa": gastos profissionais (almoco com cliente, fornecedor, servico empresarial, nota fiscal de empresa, CNPJ).
- perfil "casa": contas da casa (luz, agua, gas, internet, aluguel, condominio, supermercado, limpeza).
- perfil "pessoal": gastos pessoais do individuo (farmacia, lazer, roupa, academia, transporte pessoal).
- Se nao for possivel inferir o perfil com confianca, use null.
- Se a forma de pagamento nao for mencionada, use "desconhecido". tipo_documento sem documento explicito = "outro".
- Se a mensagem NAO descrever nenhum gasto com valor, responda {"despesas": []}.

Mensagem:
`;

async function analisarTexto(texto) {
  let resp;
  try {
    resp = await fetch('/api/groq/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: GROQ_MODEL,
        messages: [{ role: 'user', content: PROMPT_CHAT(todayIso()) + texto }],
        response_format: { type: 'json_object' },
        temperature: 0,
        max_tokens: 4000
      })
    });
  } catch (e) {
    throw new Error('Erro de conexão com Groq. Verifique sua internet.');
  }

  let data = null;
  try {
    data = await resp.json();
  } catch (e) {
    throw new Error('Groq não retornou resposta válida. Tente de novo.');
  }

  if (!resp.ok) {
    const msg = data && data.error && data.error.message ? data.error.message : 'Erro ' + resp.status + ' no Groq';
    throw new Error(msg);
  }

  const conteudo = data.choices && data.choices[0] && data.choices[0].message
    ? data.choices[0].message.content : '';

  let json;
  try {
    json = JSON.parse(conteudo);
  } catch (e) {
    throw new Error('Resposta do Groq em formato inesperado.');
  }

  const lista = Array.isArray(json.despesas) ? json.despesas : [];
  return lista.map(normalizarResultado);
}

async function transcreverAudio(blob) {
  const ext = (blob.type || '').includes('mp4') ? 'mp4' : 'webm';
  const form = new FormData();
  form.append('file', blob, 'gravacao.' + ext);
  form.append('model', 'whisper-large-v3-turbo');
  form.append('language', 'pt');
  form.append('response_format', 'json');

  let resp;
  try {
    resp = await fetch('/api/groq/audio', {
      method: 'POST',
      body: form
    });
  } catch (e) {
    throw new Error('Erro de conexão com Groq. Verifique sua internet.');
  }

  let data = null;
  try {
    data = await resp.json();
  } catch (e) {
    throw new Error('Groq não retornou resposta válida. Tente de novo.');
  }

  if (!resp.ok) {
    const msg = data && data.error && data.error.message ? data.error.message : 'Erro ' + resp.status + ' no Groq';
    throw new Error(msg);
  }

  const texto = (data.text || '').trim();
  if (!texto) throw new Error('Não consegui entender o áudio. Tente falar mais perto do microfone.');
  return texto;
}

/* ============================ CSV ============================ */

function exportarCsv(docs, categorias) {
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

/* ============================ componentes pequenos ============================ */

function Barcode({ seed, altura, qtd }) {
  const barras = useMemo(() => barrasDoSeed(seed || 'x', qtd || 22), [seed, qtd]);
  return (
    <span className="barcode" style={{ height: (altura || 18) + 'px' }} aria-hidden="true">
      {barras.map((w, i) => (
        <span key={i} style={{ width: w + 'px' }} />
      ))}
    </span>
  );
}

function Badge({ cor, children }) {
  return (
    <span className="badge" style={{ color: cor, borderColor: cor + '55', background: cor + '14' }}>
      {children}
    </span>
  );
}

/* ============================ login ============================ */

function LoginScreen({ onLogin }) {
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setErro('');
    setCarregando(true);
    try {
      const resp = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: senha })
      });
      if (resp.ok) {
        onLogin();
      } else {
        setErro('Senha incorreta.');
      }
    } catch {
      setErro('Erro de conexão. Tente novamente.');
    } finally {
      setCarregando(false);
    }
  }

  return (
    <div style={{
      minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: '#F9FAFB', fontFamily: 'system-ui, sans-serif'
    }}>
      <div style={{
        background: '#fff', border: '1px solid #E5E7EB', borderRadius: '12px',
        padding: '40px', width: '100%', maxWidth: '360px', boxShadow: '0 1px 4px #0001'
      }}>
        <h2 style={{ margin: '0 0 8px', fontSize: '18px', fontWeight: 700, color: '#16181D' }}>
          Controle de Comprovantes
        </h2>
        <p style={{ margin: '0 0 24px', fontSize: '13.5px', color: '#6B7280' }}>
          Digite a senha para continuar.
        </p>
        <form onSubmit={handleSubmit}>
          <input
            type="password"
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
            placeholder="Senha"
            autoFocus
            style={{
              width: '100%', padding: '10px 12px', border: '1px solid #D1D5DB',
              borderRadius: '8px', fontSize: '14px', boxSizing: 'border-box',
              outline: 'none', marginBottom: '12px'
            }}
          />
          {erro && (
            <p style={{ margin: '0 0 12px', fontSize: '13px', color: '#B42318' }}>{erro}</p>
          )}
          <button
            type="submit"
            disabled={carregando || !senha}
            style={{
              width: '100%', padding: '10px', background: '#16181D', color: '#fff',
              border: 'none', borderRadius: '8px', fontSize: '14px', fontWeight: 600,
              cursor: carregando || !senha ? 'not-allowed' : 'pointer',
              opacity: carregando || !senha ? 0.6 : 1
            }}
          >
            {carregando ? 'Entrando…' : 'Entrar'}
          </button>
        </form>
      </div>
    </div>
  );
}

function StatCard({ rotulo, valor, detalhe }) {
  return (
    <div className="card stat">
      <span className="stat-rotulo">{rotulo}</span>
      <span className="stat-valor mono">{valor}</span>
      {detalhe ? <span className="stat-detalhe">{detalhe}</span> : null}
    </div>
  );
}

function TooltipGrafico({ active, payload, label }) {
  if (!active || !payload || !payload.length) return null;
  return (
    <div className="tooltip-graf">
      <div className="tooltip-rotulo">{label || payload[0].name}</div>
      <div className="tooltip-valor mono">{brl(payload[0].value)}</div>
    </div>
  );
}

/* ============================ formulário de revisão ============================ */

function FormRevisao({ inicial, origem, categorias, onCriarCategoria, onSalvar, onDescartar }) {
  const cats = categorias || CATEGORIAS;
  const [f, setF] = useState({
    tipo_documento: inicial.tipo_documento || 'outro',
    forma_pagamento: inicial.forma_pagamento || 'desconhecido',
    categoria: inicial.categoria || 'pontual',
    perfil: inicial.perfil || null,
    valor: inicial.valor != null ? String(inicial.valor) : '',
    data: inicial.data || todayIso(),
    beneficiario: inicial.beneficiario || '',
    descricao: inicial.descricao || '',
    observacao: inicial.observacao || ''
  });
  const [erro, setErro] = useState('');
  const [criandoCat, setCriandoCat] = useState(false);
  const [novaCat, setNovaCat] = useState('');
  const [imagemNova, setImagemNova] = useState(null);

  const urlPrevia = useMemo(
    () => (imagemNova ? URL.createObjectURL(imagemNova) : ''),
    [imagemNova]
  );
  useEffect(() => () => { if (urlPrevia) URL.revokeObjectURL(urlPrevia); }, [urlPrevia]);

  const criarCategoria = () => {
    const nome = novaCat.trim();
    if (!nome || !onCriarCategoria) return;
    const id = onCriarCategoria(nome);
    setF((prev) => ({ ...prev, categoria: id }));
    setCriandoCat(false);
    setNovaCat('');
  };

  const mudar = (campo) => (e) => setF((prev) => ({ ...prev, [campo]: e.target.value }));

  const salvar = async () => {
    const valorNum = parseFloat(String(f.valor).replace(',', '.'));
    if (isNaN(valorNum) || valorNum <= 0) {
      setErro('Informe um valor maior que zero.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.data)) {
      setErro('Informe uma data válida.');
      return;
    }
    const dados = {
      tipo_documento: f.tipo_documento,
      forma_pagamento: f.forma_pagamento,
      categoria: f.categoria,
      perfil: f.perfil || null,
      valor: Math.round(valorNum * 100) / 100,
      data: f.data,
      beneficiario: f.beneficiario.trim(),
      descricao: f.descricao.trim(),
      observacao: f.observacao.trim()
    };
    if (imagemNova) {
      try {
        dados.imagemBlob = await comprimirImagem(imagemNova);
      } catch (e) {
        setErro('Não consegui processar a imagem anexada. Tente outro arquivo.');
        return;
      }
    }
    setErro('');
    onSalvar(dados);
  };

  return (
    <div className="revisao">
      {inicial.confianca === 'baixa' && (
        <div className="aviso-confianca">
          <AlertTriangle size={14} />
          A análise teve baixa confiança neste documento — confira os dados antes de salvar.
        </div>
      )}
      <div className="grade-form">
        <label className="field">
          <span>Descrição</span>
          <input type="text" value={f.descricao} onChange={mudar('descricao')} placeholder="Ex.: Conta de luz — Light" />
        </label>
        <label className="field">
          <span>Beneficiário</span>
          <input type="text" value={f.beneficiario} onChange={mudar('beneficiario')} placeholder="Quem recebe" />
        </label>
        <label className="field">
          <span>Valor (R$)</span>
          <input type="text" inputMode="decimal" className="mono" value={f.valor} onChange={mudar('valor')} placeholder="0,00" />
        </label>
        <label className="field">
          <span>Data</span>
          <input type="date" value={f.data} onChange={mudar('data')} />
        </label>
        <label className="field">
          <span>Tipo de documento</span>
          <select value={f.tipo_documento} onChange={mudar('tipo_documento')}>
            {Object.keys(TIPOS_DOC).map((k) => (
              <option key={k} value={k}>{TIPOS_DOC[k]}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Forma de pagamento</span>
          <select value={f.forma_pagamento} onChange={mudar('forma_pagamento')}>
            {Object.keys(FORMAS).map((k) => (
              <option key={k} value={k}>{FORMAS[k]}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Categoria</span>
          <select
            value={criandoCat ? '__nova__' : f.categoria}
            onChange={(e) => {
              if (e.target.value === '__nova__') {
                setCriandoCat(true);
              } else {
                setCriandoCat(false);
                const v = e.target.value;
                setF((prev) => ({ ...prev, categoria: v }));
              }
            }}
          >
            {Object.keys(cats).map((k) => (
              <option key={k} value={k}>{cats[k]}</option>
            ))}
            {onCriarCategoria ? <option value="__nova__">+ Nova categoria…</option> : null}
          </select>
        </label>
        {criandoCat && (
          <label className="field">
            <span>Nome da nova categoria</span>
            <div className="nova-cat">
              <input
                type="text"
                value={novaCat}
                onChange={(e) => setNovaCat(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); criarCategoria(); } }}
                placeholder="Ex.: Saúde, Educação"
                autoFocus
              />
              <button type="button" className="btn btn-mini" onClick={criarCategoria}>
                <Check size={13} /> Criar
              </button>
            </div>
          </label>
        )}
        <div className="field field-cheio">
          <span>Perfil</span>
          <div className="pills">
            <button
              type="button"
              className={'pill' + (!f.perfil ? ' pill-ativa' : '')}
              onClick={() => setF((p) => ({ ...p, perfil: null }))}
            >Sem perfil</button>
            {Object.entries(PERFIS).map(([k, v]) => (
              <button
                key={k}
                type="button"
                className={'pill' + (f.perfil === k ? ' pill-ativa' : '')}
                style={f.perfil === k ? { background: COR_PERFIL[k], borderColor: COR_PERFIL[k], color: '#fff' } : {}}
                onClick={() => setF((p) => ({ ...p, perfil: k }))}
              >{v}</button>
            ))}
          </div>
        </div>
        <label className="field field-cheio">
          <span>Observação (opcional)</span>
          <input
            type="text"
            value={f.observacao}
            onChange={mudar('observacao')}
            placeholder="Ex.: boleto único, parcela 2 de 5"
          />
        </label>
        <label className="field field-cheio">
          <span>Comprovante (opcional)</span>
          {imagemNova ? (
            <div className="anexo-linha">
              <img className="anexo-thumb" src={urlPrevia} alt="Prévia do comprovante" />
              <button type="button" className="btn btn-mini" onClick={() => setImagemNova(null)}>
                <X size={13} /> Remover
              </button>
            </div>
          ) : (
            <div className="anexo-linha">
              {inicial.tem_imagem ? (
                <span className="anexo-ok"><Check size={13} /> Já anexado — escolha um arquivo para trocar:</span>
              ) : null}
              <input
                type="file"
                accept="image/*"
                onChange={(e) => setImagemNova(e.target.files && e.target.files[0] ? e.target.files[0] : null)}
              />
            </div>
          )}
        </label>
      </div>
      {erro ? <div className="erro-form">{erro}</div> : null}
      <div className="acoes-revisao">
        <button type="button" className="btn btn-primary" onClick={salvar}>
          <Check size={15} /> Salvar despesa
        </button>
        <button type="button" className="btn btn-ghost" onClick={onDescartar}>
          Descartar
        </button>
        {origem ? <span className="origem-arquivo">{origem}</span> : null}
      </div>
    </div>
  );
}

/* ============================ aba: adicionar ============================ */

function AbaAdicionar({ onNovaDespesa, avisar, categorias, onCriarCategoria }) {
  const [fila, setFila] = useState([]);
  const [arrastando, setArrastando] = useState(false);
  const [pendente, setPendente] = useState(null);
  const inputRef = useRef(null);
  const processandoRef = useRef(false);

  const descartarPendente = () => {
    if (pendente) URL.revokeObjectURL(pendente.url);
    setPendente(null);
  };

  const confirmarPendente = () => {
    if (!pendente) return;
    const file = pendente.file;
    URL.revokeObjectURL(pendente.url);
    setPendente(null);
    enfileirar([file]);
  };

  const atualizarItem = (id, mudancas) =>
    setFila((prev) => prev.map((it) => (it.id === id ? { ...it, ...mudancas } : it)));

  const removerItem = (id) => setFila((prev) => prev.filter((it) => it.id !== id));

  const processar = async (item) => {
    atualizarItem(item.id, { status: 'analisando', erro: '' });
    try {
      if (item.file && ehPlanilha(item.file)) {
        const resultados = await analisarPlanilha(item.file);
        const novos = resultados.map((r, i) => ({
          id: novoId(), file: item.file,
          nome: item.nome + ' · item ' + (i + 1) + ' de ' + resultados.length,
          tipoArquivo: item.tipoArquivo,
          status: 'revisao', erro: '', resultado: r
        }));
        setFila((prev) => {
          const idx = prev.findIndex((it) => it.id === item.id);
          if (idx === -1) return prev;
          return [...prev.slice(0, idx), ...novos, ...prev.slice(idx + 1)];
        });
        return;
      }
      const resultado = await analisarArquivo(item.file);
      atualizarItem(item.id, { status: 'revisao', resultado });
    } catch (e) {
      atualizarItem(item.id, { status: 'erro', erro: e.message || 'Falha na análise' });
    }
  };

  const enfileirar = async (lista) => {
    const novos = [];
    for (const file of lista) {
      if (!TIPOS_ACEITOS.includes(file.type) && !ehPlanilha(file)) {
        novos.push({
          id: novoId(), file, nome: file.name, tipoArquivo: file.type,
          status: 'erro', erro: 'Formato não suportado. Use PDF, JPG, PNG, WEBP, GIF, CSV ou Excel.', resultado: null
        });
        continue;
      }
      const limite = file.type === 'application/pdf' ? 9 * 1024 * 1024
        : ehPlanilha(file) ? 2 * 1024 * 1024
        : 4.5 * 1024 * 1024;
      if (file.size > limite) {
        const limTxt = file.type === 'application/pdf' ? '9 MB' : ehPlanilha(file) ? '2 MB' : '4,5 MB';
        novos.push({
          id: novoId(), file, nome: file.name, tipoArquivo: file.type,
          status: 'erro', erro: 'Arquivo muito grande (máx. ' + limTxt + ').', resultado: null
        });
        continue;
      }
      novos.push({
        id: novoId(), file, nome: file.name, tipoArquivo: file.type,
        status: 'aguardando', erro: '', resultado: null
      });
    }
    setFila((prev) => [...novos, ...prev]);

    if (processandoRef.current) return;
    processandoRef.current = true;
    for (const item of novos) {
      if (item.status === 'aguardando') {
        await processar(item);
      }
    }
    processandoRef.current = false;
  };

  const aoSelecionar = (e) => {
    const arquivos = Array.from(e.target.files || []);
    e.target.value = '';
    if (!arquivos.length) return;
    if (arquivos.length === 1 && arquivos[0].type.startsWith('image/')) {
      setPendente({ file: arquivos[0], url: URL.createObjectURL(arquivos[0]) });
    } else {
      enfileirar(arquivos);
    }
  };

  const aoSoltar = (e) => {
    e.preventDefault();
    setArrastando(false);
    const arquivos = Array.from(e.dataTransfer.files || []);
    if (!arquivos.length) return;
    if (arquivos.length === 1 && arquivos[0].type.startsWith('image/')) {
      setPendente({ file: arquivos[0], url: URL.createObjectURL(arquivos[0]) });
    } else {
      enfileirar(arquivos);
    }
  };

  const adicionarManual = () => {
    setFila((prev) => [
      {
        id: novoId(), file: null, nome: 'Lançamento manual', tipoArquivo: '',
        status: 'revisao', erro: '',
        resultado: {
          tipo_documento: 'outro', forma_pagamento: 'desconhecido', categoria: 'pontual',
          valor: null, data: todayIso(), beneficiario: '', descricao: '', confianca: 'alta'
        }
      },
      ...prev
    ]);
  };

  const salvarItem = (item) => async (dados) => {
    let imagemBlob = dados.imagemBlob || null;
    if (!imagemBlob && item.file) {
      try {
        if ((item.tipoArquivo || '').startsWith('image/')) {
          imagemBlob = await comprimirImagem(item.file);
        } else if (item.tipoArquivo === 'application/pdf') {
          const b64 = await pdfParaBase64(item.file);
          const png = await (await fetch('data:image/png;base64,' + b64)).blob();
          imagemBlob = await comprimirImagem(png);
        }
      } catch (e) {
        // sem anexo se a conversão falhar; despesa salva mesmo assim
      }
    }
    onNovaDespesa({
      id: novoId(),
      criado_em: new Date().toISOString(),
      arquivo_nome: item.file ? item.nome : '',
      ...dados,
      ...(imagemBlob ? { imagemBlob } : {})
    });
    removerItem(item.id);
    avisar('Despesa salva');
  };

  return (
    <div className="aba">
      <div
        className={'drop' + (arrastando ? ' drop-ativa' : '')}
        onDragOver={(e) => { e.preventDefault(); setArrastando(true); }}
        onDragLeave={() => setArrastando(false)}
        onDrop={aoSoltar}
      >
        <Upload size={26} strokeWidth={1.6} />
        <p className="drop-titulo">Arraste boletos, comprovantes, contas ou planilhas</p>
        <p className="drop-sub">PDF, JPG, PNG, WEBP, GIF, CSV ou Excel · a análise identifica valor, data, forma de pagamento e categoria</p>
        <div className="drop-acoes">
          <button type="button" className="btn btn-primary" onClick={() => inputRef.current && inputRef.current.click()}>
            <Upload size={15} /> Escolher arquivos
          </button>
          <button type="button" className="btn btn-ghost" onClick={adicionarManual}>
            <PencilLine size={15} /> Lançar sem arquivo
          </button>
        </div>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept="application/pdf,image/jpeg,image/png,image/webp,image/gif,.csv,.xlsx,.xls"
          onChange={aoSelecionar}
          style={{ display: 'none' }}
        />
      </div>

      {fila.length > 0 && (
        <div className="fila">
          {fila.map((item) => (
            <div key={item.id} className="card item-fila">
              <div className="item-fila-topo">
                <span className="icone-arquivo">
                  {item.tipoArquivo === 'application/pdf' || (item.file && ehPlanilha(item.file))
                    ? <FileText size={16} />
                    : item.file ? <ImageIcon size={16} /> : <PencilLine size={16} />}
                </span>
                <span className="nome-arquivo" title={item.nome}>{item.nome}</span>

                {item.status === 'analisando' && (
                  <span className="status status-analisando">
                    <Loader2 size={13} className="girar" /> Analisando…
                  </span>
                )}
                {item.status === 'aguardando' && <span className="status">Na fila</span>}
                {item.status === 'revisao' && <span className="status status-ok">Pronto para revisão</span>}
                {item.status === 'erro' && (
                  <span className="status status-erro"><AlertTriangle size={13} /> Erro</span>
                )}

                <button type="button" className="btn-icone" aria-label="Remover da fila" onClick={() => removerItem(item.id)}>
                  <X size={15} />
                </button>
              </div>

              {item.status === 'erro' && (
                <div className="item-erro">
                  <p>{item.erro}</p>
                  <div className="acoes-erro">
                    {item.file && (TIPOS_ACEITOS.includes(item.tipoArquivo) || ehPlanilha(item.file)) && (
                      <button type="button" className="btn btn-mini" onClick={() => processar(item)}>
                        <RotateCcw size={13} /> Tentar de novo
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-mini"
                      onClick={() => atualizarItem(item.id, {
                        status: 'revisao',
                        resultado: {
                          tipo_documento: 'outro', forma_pagamento: 'desconhecido', categoria: 'pontual',
                          valor: null, data: todayIso(), beneficiario: '', descricao: '', confianca: 'alta'
                        }
                      })}
                    >
                      <PencilLine size={13} /> Preencher manualmente
                    </button>
                  </div>
                </div>
              )}

              {item.status === 'revisao' && item.resultado && (
                <FormRevisao
                  inicial={item.resultado}
                  origem={item.file ? 'Extraído de: ' + item.nome : ''}
                  categorias={categorias}
                  onCriarCategoria={onCriarCategoria}
                  onSalvar={salvarItem(item)}
                  onDescartar={() => removerItem(item.id)}
                />
              )}
            </div>
          ))}
        </div>
      )}

      <p className="nota-rodape">
        A análise lê o arquivo apenas para extrair os dados. Ao salvar, uma cópia comprimida da imagem do comprovante fica guardada somente neste navegador, para você consultar depois na aba Despesas.
      </p>

      {pendente && (
        <div className="visor-fundo" onClick={descartarPendente}>
          <div className="preview-popup" onClick={(e) => e.stopPropagation()}>
            <div className="visor-topo">
              <span className="preview-popup-titulo">Usar esta imagem?</span>
              <button type="button" className="btn-icone" onClick={descartarPendente}><X size={16} /></button>
            </div>
            <img src={pendente.url} alt="Preview" className="preview-popup-img" />
            <p className="preview-popup-nome">{pendente.file.name}</p>
            <div className="preview-popup-acoes">
              <button type="button" className="btn btn-ghost" onClick={descartarPendente}>Cancelar</button>
              <button type="button" className="btn btn-primary" onClick={confirmarPendente}>
                <Upload size={14} /> Analisar com IA
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================ aba: chat ============================ */

function AbaChat({ onNovaDespesa, avisar, categorias, onCriarCategoria }) {
  const [mensagens, setMensagens] = useState([{
    id: novoId(),
    autor: 'bot',
    texto: 'Oi! Descreva um gasto por texto ou áudio que eu registro. Ex.: "paguei 85 reais de luz ontem no PIX".'
  }]);
  const [entrada, setEntrada] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [gravando, setGravando] = useState(false);
  const recorderRef = useRef(null);
  const fimRef = useRef(null);

  useEffect(() => {
    if (fimRef.current) fimRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [mensagens, ocupado]);

  const addMsg = (msg) => setMensagens((prev) => [...prev, { id: novoId(), ...msg }]);

  const processarTexto = async (texto) => {
    addMsg({ autor: 'user', texto });
    setOcupado(true);
    try {
      const despesas = await analisarTexto(texto);
      if (!despesas.length) {
        addMsg({ autor: 'bot', texto: 'Não identifiquei nenhuma despesa aí. Diga o que pagou e quanto custou — ex.: "mercado, 230 reais".' });
      } else {
        addMsg({
          autor: 'bot',
          texto: despesas.length === 1 ? 'Encontrei esta despesa. Confira e salve:' : `Encontrei ${despesas.length} despesas. Confira e salve cada uma:`,
          despesas: despesas.map((d) => ({ id: novoId(), dados: d, status: 'pendente' }))
        });
      }
    } catch (e) {
      addMsg({ autor: 'bot', texto: 'Deu erro: ' + e.message + ' Tente mandar de novo.' });
    } finally {
      setOcupado(false);
    }
  };

  const enviar = () => {
    const texto = entrada.trim();
    if (!texto || ocupado) return;
    setEntrada('');
    processarTexto(texto);
  };

  const iniciarGravacao = async () => {
    if (!navigator.mediaDevices || !window.MediaRecorder) {
      addMsg({ autor: 'bot', texto: 'Este navegador não suporta gravação de áudio. Use o campo de texto.' });
      return;
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      addMsg({ autor: 'bot', texto: 'Sem acesso ao microfone. Libere a permissão no navegador ou use o campo de texto. (Em celular, o site precisa estar em HTTPS.)' });
      return;
    }
    const mime = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm'
      : MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : '';
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const pedacos = [];
    rec.ondataavailable = (e) => { if (e.data && e.data.size) pedacos.push(e.data); };
    rec.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      setGravando(false);
      const blob = new Blob(pedacos, { type: rec.mimeType || mime || 'audio/webm' });
      if (blob.size < 1000) return;
      setOcupado(true);
      try {
        const texto = await transcreverAudio(blob);
        setOcupado(false);
        processarTexto(texto);
      } catch (e) {
        setOcupado(false);
        addMsg({ autor: 'bot', texto: 'Deu erro na transcrição: ' + e.message });
      }
    };
    recorderRef.current = rec;
    rec.start();
    setGravando(true);
  };

  const pararGravacao = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') recorderRef.current.stop();
  };

  const atualizarDespesa = (msgId, despId, patch) => {
    setMensagens((prev) => prev.map((m) => m.id !== msgId ? m : {
      ...m,
      despesas: m.despesas.map((d) => d.id === despId ? { ...d, ...patch } : d)
    }));
  };

  const salvarDespesa = (msgId, desp) => (dados) => {
    onNovaDespesa({
      id: novoId(),
      criado_em: new Date().toISOString(),
      arquivo_nome: '',
      ...dados
    });
    atualizarDespesa(msgId, desp.id, { status: 'salva', dados: { ...desp.dados, ...dados } });
    avisar('Despesa salva');
  };

  return (
    <div className="aba">
      <div className="chat-caixa">
        <div className="chat-rolagem">
          {mensagens.map((m) => (
            <div key={m.id} className={'msg ' + (m.autor === 'user' ? 'msg-user' : 'msg-bot')}>
              {m.texto ? <p>{m.texto}</p> : null}
              {(m.despesas || []).map((d) => (
                d.status === 'pendente' ? (
                  <div key={d.id} className="chat-cartao">
                    <FormRevisao
                      inicial={d.dados}
                      origem=""
                      categorias={categorias}
                      onCriarCategoria={onCriarCategoria}
                      onSalvar={salvarDespesa(m.id, d)}
                      onDescartar={() => atualizarDespesa(m.id, d.id, { status: 'descartada' })}
                    />
                  </div>
                ) : d.status === 'salva' ? (
                  <div key={d.id} className="chat-cartao chat-cartao-ok">
                    <Check size={14} /> Registrada: {d.dados.descricao || 'despesa'} — {brl(d.dados.valor)}
                  </div>
                ) : (
                  <div key={d.id} className="chat-cartao chat-cartao-off">Despesa descartada.</div>
                )
              ))}
            </div>
          ))}
          {ocupado && (
            <div className="msg msg-bot">
              <p className="chat-pensando"><Loader2 size={14} className="girar" /> Analisando…</p>
            </div>
          )}
          <div ref={fimRef} />
        </div>
        <div className="chat-input">
          <input
            type="text"
            value={entrada}
            onChange={(e) => setEntrada(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); enviar(); } }}
            placeholder={gravando ? 'Gravando… fale a despesa' : 'Ex.: paguei 50 de farmácia hoje no cartão'}
            disabled={ocupado}
          />
          <button
            type="button"
            className={'btn btn-mic' + (gravando ? ' gravando' : '')}
            onClick={gravando ? pararGravacao : iniciarGravacao}
            disabled={ocupado}
            aria-label={gravando ? 'Parar gravação' : 'Gravar áudio'}
          >
            {gravando ? <Square size={16} /> : <Mic size={16} />}
          </button>
          <button type="button" className="btn btn-primary" onClick={enviar} disabled={ocupado || !entrada.trim()} aria-label="Enviar">
            <Send size={15} />
          </button>
        </div>
      </div>
      <p className="nota-rodape">
        O texto (ou áudio transcrito) é enviado para análise apenas para extrair os dados da despesa. O histórico do chat não fica salvo.
      </p>
    </div>
  );
}

/* ============================ aba: dashboard ============================ */

function AbaDashboard({ docs, irParaAdicionar, categorias, cores }) {
  const cats = categorias || CATEGORIAS;
  const [fMes, setFMes] = useState('todos');
  const [fPerfil, setFPerfil] = useState('todos');

  const mesesDisponiveis = useMemo(() => {
    const set = new Set(docs.map((d) => monthKey(d.data)).filter((k) => k && k.length === 7));
    return Array.from(set).sort().reverse();
  }, [docs]);

  const docsVisiveis = useMemo(() => {
    let lista = fMes === 'todos' ? docs : docs.filter((d) => monthKey(d.data) === fMes);
    if (fPerfil !== 'todos') lista = lista.filter((d) => d.perfil === fPerfil);
    return lista;
  }, [docs, fMes, fPerfil]);

  const agregados = useMemo(() => {
    const total = docsVisiveis.reduce((s, d) => s + (d.valor || 0), 0);
    const mesAtual = monthKey(todayIso());
    const totalMes = docsVisiveis.filter((d) => monthKey(d.data) === mesAtual).reduce((s, d) => s + (d.valor || 0), 0);

    const hojeIso = todayIso();
    const docsHoje = docsVisiveis.filter((d) => d.data === hojeIso);
    const gastoHoje = docsHoje.reduce((s, d) => s + (d.valor || 0), 0);
    const qtdHoje = docsHoje.length;

    const porMes = {};
    const porForma = {};
    const porCategoria = {};
    for (const k of Object.keys(cats)) porCategoria[k] = 0;

    for (const d of docsVisiveis) {
      const mk = monthKey(d.data) || 'sem-data';
      porMes[mk] = (porMes[mk] || 0) + (d.valor || 0);
      const f = d.forma_pagamento || 'desconhecido';
      porForma[f] = (porForma[f] || 0) + (d.valor || 0);
      const c = Object.prototype.hasOwnProperty.call(porCategoria, d.categoria) ? d.categoria : 'pontual';
      porCategoria[c] += (d.valor || 0);
    }

    const mesesOrdenados = Object.keys(porMes).filter((k) => k !== 'sem-data').sort();
    const serieMensal = mesesOrdenados.slice(-6).map((k) => ({ mes: monthLabel(k), total: Math.round(porMes[k] * 100) / 100 }));
    const mediaMensal = mesesOrdenados.length ? total / mesesOrdenados.length : 0;

    const seriePizza = Object.keys(porForma)
      .filter((k) => porForma[k] > 0)
      .map((k) => ({ chave: k, name: FORMAS[k] || k, value: Math.round(porForma[k] * 100) / 100 }))
      .sort((a, b) => b.value - a.value);

    return { total, totalMes, serieMensal, mediaMensal, gastoHoje, qtdHoje, seriePizza, porCategoria };
  }, [docsVisiveis, cats]);

  if (docs.length === 0) {
    return (
      <div className="aba">
        <div className="card vazio">
          <Receipt size={26} strokeWidth={1.6} />
          <p className="vazio-titulo">Sem dados ainda</p>
          <p className="vazio-sub">Envie o primeiro boleto ou comprovante e o dashboard se monta sozinho.</p>
          <button type="button" className="btn btn-primary" onClick={irParaAdicionar}>
            <Plus size={15} /> Adicionar comprovante
          </button>
        </div>
      </div>
    );
  }

  const totalPizza = agregados.seriePizza.reduce((s, p) => s + p.value, 0);
  const maxCategoria = Math.max(...Object.values(agregados.porCategoria), 1);
  const tituloMes = fMes === 'todos' ? monthLabel(monthKey(todayIso())) : monthLabel(fMes);
  const gastoMes = fMes === 'todos' ? agregados.totalMes : agregados.total;

  return (
    <div className="aba">
      <div className="filtro-dash">
        <span className="filtro-rotulo">Perfil</span>
        <div className="pills">
          {['todos', ...Object.keys(PERFIS)].map((k) => (
            <button
              key={k}
              type="button"
              className={'pill' + (fPerfil === k ? ' pill-ativa' : '')}
              style={fPerfil === k && k !== 'todos' ? { background: COR_PERFIL[k], borderColor: COR_PERFIL[k], color: '#fff' } : {}}
              onClick={() => setFPerfil(k)}
            >
              {k === 'todos' ? 'Todos' : PERFIS[k]}
            </button>
          ))}
        </div>
      </div>
      <div className="filtro-dash">
        <span className="filtro-rotulo">Período</span>
        <select value={fMes} onChange={(e) => setFMes(e.target.value)}>
          <option value="todos">Todos os meses</option>
          {mesesDisponiveis.map((k) => (
            <option key={k} value={k}>{monthLabel(k)}</option>
          ))}
        </select>
      </div>

      <div className="grade-stats">
        <StatCard rotulo={'Gasto em ' + tituloMes} valor={brl(gastoMes)} />
        <StatCard rotulo="Gasto hoje" valor={brl(agregados.gastoHoje)} detalhe={agregados.qtdHoje === 1 ? '1 registro hoje' : agregados.qtdHoje + ' registros hoje'} />
        <StatCard rotulo="Total registrado" valor={brl(agregados.total)} />
        <StatCard rotulo="Documentos" valor={String(docsVisiveis.length)} detalhe="comprovantes e contas" />
      </div>

      <div className="grade-graficos">
        <div className="card grafico">
          <h3>Últimos meses</h3>
          {agregados.serieMensal.length ? (
            <ResponsiveContainer width="100%" height={230}>
              <BarChart data={agregados.serieMensal} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="#ECEAE3" vertical={false} />
                <XAxis dataKey="mes" tick={{ fontSize: 11, fill: '#667085' }} axisLine={false} tickLine={false} />
                <YAxis tickFormatter={compacto} tick={{ fontSize: 11, fill: '#667085' }} axisLine={false} tickLine={false} width={42} />
                <Tooltip content={<TooltipGrafico />} cursor={{ fill: '#16181D0A' }} />
                <Bar dataKey="total" fill={COR.ink} radius={[3, 3, 0, 0]} maxBarSize={44} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <p className="grafico-vazio">As despesas precisam de data para aparecer aqui.</p>
          )}
        </div>

        <div className="card grafico">
          <h3>Por forma de pagamento</h3>
          <div className="pizza-wrap">
            <div className="pizza-area">
              <ResponsiveContainer width="100%" height={200}>
                <PieChart>
                  <Pie
                    data={agregados.seriePizza}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={56}
                    outerRadius={82}
                    paddingAngle={2}
                    stroke="#FFFFFF"
                    strokeWidth={2}
                  >
                    {agregados.seriePizza.map((p) => (
                      <Cell key={p.chave} fill={COR[p.chave] || COR.desconhecido} />
                    ))}
                  </Pie>
                  <Tooltip content={<TooltipGrafico />} />
                </PieChart>
              </ResponsiveContainer>
              <div className="pizza-centro">
                <span className="pizza-total mono">{brl(agregados.total)}</span>
                <span className="pizza-rotulo">total</span>
              </div>
            </div>
            <ul className="legenda">
              {agregados.seriePizza.map((p) => (
                <li key={p.chave}>
                  <span className="ponto" style={{ background: COR[p.chave] || COR.desconhecido }} />
                  <span className="legenda-nome">{p.name}</span>
                  <span className="legenda-valor mono">{brl(p.value)}</span>
                  <span className="legenda-pct">{totalPizza ? Math.round((p.value / totalPizza) * 100) + '%' : ''}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      <div className="card categorias">
        <h3>Por categoria</h3>
        {Object.keys(cats).map((c) => (
          <div key={c} className="linha-categoria">
            <span className="cat-nome">{cats[c]}</span>
            <div className="cat-trilha">
              <div
                className="cat-barra"
                style={{ width: Math.max(2, ((agregados.porCategoria[c] || 0) / maxCategoria) * 100) + '%', background: (cores && cores[c]) || COR[c] || COR.pontual }}
              />
            </div>
            <span className="cat-valor mono">{brl(agregados.porCategoria[c] || 0)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ============================ aba: despesas ============================ */

function VisorComprovante({ docId, titulo, onFechar }) {
  const url = `/api/despesas/${docId}/imagem`;
  const [erro, setErro] = useState('');

  useEffect(() => {
    const fechar = (e) => { if (e.key === 'Escape') onFechar(); };
    window.addEventListener('keydown', fechar);
    return () => window.removeEventListener('keydown', fechar);
  }, [onFechar]);

  return (
    <div className="visor-fundo" onClick={onFechar} role="dialog" aria-label="Comprovante">
      <div className="visor-caixa" onClick={(e) => e.stopPropagation()}>
        <div className="visor-topo">
          <span>{titulo || 'Comprovante'}</span>
          <button type="button" className="btn-icone" onClick={onFechar} aria-label="Fechar">
            <X size={16} />
          </button>
        </div>
        {erro ? (
          <p className="visor-aviso">{erro}</p>
        ) : (
          <img className="visor-img" src={url} alt="Comprovante da despesa" onError={() => setErro('Imagem não disponível')} />
        )}
      </div>
    </div>
  );
}

function AbaDespesas({ docs, onExcluir, onEditar, categorias, cores, onCriarCategoria }) {
  const cats = categorias || CATEGORIAS;
  const [busca, setBusca] = useState('');
  const [fForma, setFForma] = useState('todas');
  const [fCategoria, setFCategoria] = useState('todas');
  const [fMes, setFMes] = useState('todos');
  const [fPerfil, setFPerfil] = useState('todos');
  const [confirmando, setConfirmando] = useState(null);
  const [editando, setEditando] = useState(null);
  const [vendo, setVendo] = useState(null);

  useEffect(() => {
    if (!confirmando) return;
    const t = setTimeout(() => setConfirmando(null), 3500);
    return () => clearTimeout(t);
  }, [confirmando]);

  const mesesDisponiveis = useMemo(() => {
    const set = new Set(docs.map((d) => monthKey(d.data)).filter((k) => k && k.length === 7));
    return Array.from(set).sort().reverse();
  }, [docs]);

  const norm = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  const filtrados = useMemo(() => {
    const q = norm(busca);
    return docs
      .filter((d) => !q || norm(`${d.descricao} ${d.beneficiario} ${d.observacao}`).includes(q))
      .filter((d) => fForma === 'todas' || d.forma_pagamento === fForma)
      .filter((d) => fCategoria === 'todas' || d.categoria === fCategoria)
      .filter((d) => fMes === 'todos' || monthKey(d.data) === fMes)
      .filter((d) => fPerfil === 'todos' || d.perfil === fPerfil)
      .slice()
      .sort((a, b) => (b.data || '').localeCompare(a.data || ''));
  }, [docs, busca, fForma, fCategoria, fMes, fPerfil]);

  const totalFiltrado = filtrados.reduce((s, d) => s + (d.valor || 0), 0);

  return (
    <div className="aba">
      <div className="card filtros">
        <div className="busca-wrap">
          <Search size={15} className="busca-icone" />
          <input
            type="search"
            className="busca-input"
            placeholder="Buscar por título ou descrição…"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
          {busca && (
            <button type="button" className="btn-icone busca-limpar" onClick={() => setBusca('')}>
              <X size={13} />
            </button>
          )}
        </div>
        <div className="filtros-linha">
          <div className="grupo-filtro">
            <span className="filtro-rotulo">Pagamento</span>
            <select value={fForma} onChange={(e) => setFForma(e.target.value)}>
              <option value="todas">Todas</option>
              {['pix', 'cartao', 'boleto', 'debito', 'dinheiro'].map((k) => (
                <option key={k} value={k}>{FORMAS[k]}</option>
              ))}
            </select>
          </div>
          <div className="grupo-filtro">
            <span className="filtro-rotulo">Categoria</span>
            <select value={fCategoria} onChange={(e) => setFCategoria(e.target.value)}>
              <option value="todas">Todas</option>
              {Object.keys(cats).map((k) => (
                <option key={k} value={k}>{cats[k]}</option>
              ))}
            </select>
          </div>
          <div className="grupo-filtro">
            <span className="filtro-rotulo">Mês</span>
            <select value={fMes} onChange={(e) => setFMes(e.target.value)}>
              <option value="todos">Todos</option>
              {mesesDisponiveis.map((k) => (
                <option key={k} value={k}>{monthLabel(k)}</option>
              ))}
            </select>
          </div>
          <div className="grupo-filtro">
            <span className="filtro-rotulo">Perfil</span>
            <select value={fPerfil} onChange={(e) => setFPerfil(e.target.value)}>
              <option value="todos">Todos</option>
              {Object.keys(PERFIS).map((k) => (
                <option key={k} value={k}>{PERFIS[k]}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <div className="resumo-filtro">
        <span>{filtrados.length} {filtrados.length === 1 ? 'lançamento' : 'lançamentos'}</span>
        <span className="resumo-total mono">{brl(totalFiltrado)}</span>
        <button
          type="button"
          className="btn btn-ghost btn-exportar"
          onClick={() => exportarCsv(filtrados, cats)}
          disabled={!filtrados.length}
        >
          <Download size={14} /> Exportar CSV
        </button>
      </div>

      {filtrados.length === 0 ? (
        <div className="card vazio">
          <ListFilter size={24} strokeWidth={1.6} />
          <p className="vazio-titulo">Nada por aqui</p>
          <p className="vazio-sub">
            {docs.length === 0
              ? 'Envie um comprovante na aba Adicionar para começar.'
              : 'Nenhum lançamento corresponde aos filtros escolhidos.'}
          </p>
        </div>
      ) : (
        <ul className="lista-despesas">
          {filtrados.map((d) => (
            <li key={d.id} className={'card despesa-card' + (editando === d.id ? ' despesa-card-aberta' : '')}>
              <div className="despesa">
                <Barcode seed={d.id} altura={26} qtd={14} />
                <div className="despesa-info">
                  <span className="despesa-titulo">{d.descricao || d.beneficiario || TIPOS_DOC[d.tipo_documento] || 'Despesa'}</span>
                  <span className="despesa-sub">
                    {[d.beneficiario && d.descricao ? d.beneficiario : null, TIPOS_DOC[d.tipo_documento], d.observacao, d.arquivo_nome]
                      .filter(Boolean).join(' · ')}
                  </span>
                </div>
                <div className="despesa-tags">
                  <Badge cor={COR[d.forma_pagamento] || COR.desconhecido}>{FORMAS[d.forma_pagamento] || '—'}</Badge>
                  <Badge cor={(cores && cores[d.categoria]) || COR[d.categoria] || COR.pontual}>{cats[d.categoria] || '—'}</Badge>
                  {d.perfil && <Badge cor={COR_PERFIL[d.perfil] || '#667085'}>{PERFIS[d.perfil]}</Badge>}
                </div>
                <select
                  className="perfil-select"
                  value={d.perfil || ''}
                  style={d.perfil ? { borderColor: COR_PERFIL[d.perfil], color: COR_PERFIL[d.perfil] } : {}}
                  onChange={(e) => onEditar(d.id, { perfil: e.target.value || null })}
                  onClick={(e) => e.stopPropagation()}
                >
                  <option value="">Sem perfil</option>
                  {Object.entries(PERFIS).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
                <span className="despesa-data mono">{dataBr(d.data)}</span>
                <span className="despesa-valor mono">{brl(d.valor)}</span>
                {d.tem_imagem ? (
                  <button
                    type="button"
                    className="btn-icone"
                    aria-label={'Ver comprovante de ' + (d.descricao || 'despesa')}
                    onClick={() => setVendo(d)}
                  >
                    <ImageIcon size={15} />
                  </button>
                ) : null}
                <button
                  type="button"
                  className={'btn-icone' + (editando === d.id ? ' btn-icone-ativo' : '')}
                  aria-label={'Editar ' + (d.descricao || 'despesa')}
                  onClick={() => { setEditando(editando === d.id ? null : d.id); setConfirmando(null); }}
                >
                  <PencilLine size={15} />
                </button>
                {confirmando === d.id ? (
                  <button
                    type="button"
                    className="btn btn-mini btn-perigo"
                    onClick={() => { onExcluir(d.id); setConfirmando(null); }}
                  >
                    Confirmar
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn-icone"
                    aria-label={'Excluir ' + (d.descricao || 'despesa')}
                    onClick={() => { setConfirmando(d.id); setEditando(null); }}
                  >
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
              {editando === d.id && (
                <div className="despesa-edicao">
                  <FormRevisao
                    inicial={d}
                    origem=""
                    categorias={cats}
                    onCriarCategoria={onCriarCategoria}
                    onSalvar={(dados) => { onEditar(d.id, dados); setEditando(null); }}
                    onDescartar={() => setEditando(null)}
                  />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {vendo ? (
        <VisorComprovante
          docId={vendo.id}
          titulo={vendo.descricao || vendo.beneficiario || 'Comprovante'}
          onFechar={() => setVendo(null)}
        />
      ) : null}
    </div>
  );
}

/* ============================ app ============================ */

// fetch que estoura erro em status HTTP != 2xx (fetch sozinho NÃO lança em 401/500)
async function okFetch(url, opts) {
  const res = await fetch(url, opts);
  if (!res.ok) throw new Error(`${url} retornou ${res.status}`);
  return res;
}

export default function App() {
  const [autenticado, setAutenticado] = useState(null);
  const [temDadosLocais, setTemDadosLocais] = useState(false);
  const [migrando, setMigrando] = useState(false);
  const [aba, setAba] = useState('dashboard');
  const [docs, setDocs] = useState([]);
  const [cats, setCats] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [toast, setToast] = useState('');

  useEffect(() => {
    fetch('/api/auth-check')
      .then(async (r) => {
        if (r.ok) {
          setAutenticado(true);
          const [despesas, categorias] = await Promise.all([
            fetch('/api/despesas').then(r => r.json()).catch(() => []),
            fetch('/api/categorias').then(r => r.json()).catch(() => [])
          ]);
          setDocs(Array.isArray(despesas) ? despesas : []);
          setCats(Array.isArray(categorias) ? categorias : []);
          const dadosLocais = localStorage.getItem('comprovantes-docs-v1');
          if (dadosLocais) {
            try {
              const parsed = JSON.parse(dadosLocais);
              if (Array.isArray(parsed) && parsed.length > 0) setTemDadosLocais(true);
            } catch {}
          }
        } else {
          setAutenticado(false);
        }
      })
      .catch(() => setAutenticado(false))
      .finally(() => setCarregando(false));
  }, []);

  const categoriasMap = useMemo(() => {
    const m = { ...CATEGORIAS };
    for (const c of cats) m[c.id] = c.nome;
    return m;
  }, [cats]);

  const coresCategorias = useMemo(() => {
    const m = { mensal: COR.mensal, pontual: COR.pontual, imposto: COR.imposto };
    for (const c of cats) m[c.id] = c.cor;
    return m;
  }, [cats]);

  const criarCategoria = async (nome) => {
    const existente = cats.find((c) => c.nome.toLowerCase() === nome.toLowerCase());
    if (existente) return existente.id;
    const id = 'cat-' + novoId();
    const cor = PALETA_CATS[cats.length % PALETA_CATS.length];
    try {
      await okFetch('/api/categorias', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, nome, cor })
      });
      setCats((prev) => [...prev, { id, nome, cor }]);
    } catch {
      setToast('Erro ao criar categoria');
    }
    return id;
  };

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  const adicionarDespesa = async (docIn) => {
    const { imagemBlob, ...doc } = docIn;
    if (imagemBlob) doc.tem_imagem = true;
    try {
      await okFetch('/api/despesas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(doc)
      });
      if (imagemBlob) {
        const form = new FormData();
        form.append('imagem', imagemBlob, 'imagem.jpg');
        await okFetch(`/api/despesas/${doc.id}/imagem`, { method: 'POST', body: form });
      }
      setDocs((prev) => [doc, ...prev]);
    } catch {
      setToast('Erro ao salvar despesa');
    }
  };

  const editarDespesa = async (id, dadosIn) => {
    const { imagemBlob, ...dados } = dadosIn;
    if (imagemBlob) dados.tem_imagem = true;
    try {
      await okFetch(`/api/despesas/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(dados)
      });
      if (imagemBlob) {
        const form = new FormData();
        form.append('imagem', imagemBlob, 'imagem.jpg');
        await okFetch(`/api/despesas/${id}/imagem`, { method: 'POST', body: form });
      }
      setDocs((prev) => prev.map((d) => d.id === id ? { ...d, ...dados } : d));
      setToast('Despesa atualizada');
    } catch {
      setToast('Erro ao atualizar despesa');
    }
  };

  const excluirDespesa = async (id) => {
    try {
      await okFetch(`/api/despesas/${id}`, { method: 'DELETE' });
      setDocs((prev) => prev.filter((d) => d.id !== id));
      setToast('Despesa excluída');
    } catch {
      setToast('Erro ao excluir despesa');
    }
  };

  const executarMigracao = async () => {
    setMigrando(true);
    try {
      const rawDocs = localStorage.getItem('comprovantes-docs-v1');
      const rawCats = localStorage.getItem('comprovantes-cats-v1');
      const despesas = rawDocs ? JSON.parse(rawDocs) : [];
      const categorias = rawCats ? JSON.parse(rawCats) : [];

      await okFetch('/api/migrate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ despesas, categorias })
      });

      for (const d of despesas) {
        if (!d.tem_imagem) continue;
        try {
          const blob = await obterImagem(d.id);
          if (!blob) continue;
          const form = new FormData();
          form.append('imagem', blob, 'imagem.jpg');
          await fetch(`/api/despesas/${d.id}/imagem`, { method: 'POST', body: form });
        } catch {}
      }

      localStorage.removeItem('comprovantes-docs-v1');
      localStorage.removeItem('comprovantes-cats-v1');
      setTemDadosLocais(false);

      const [novasDespesas, novasCats] = await Promise.all([
        fetch('/api/despesas').then(r => r.json()).catch(() => []),
        fetch('/api/categorias').then(r => r.json()).catch(() => [])
      ]);
      setDocs(Array.isArray(novasDespesas) ? novasDespesas : []);
      setCats(Array.isArray(novasCats) ? novasCats : []);
      setToast('Migração concluída com sucesso!');
    } catch {
      setToast('Erro na migração. Tente novamente.');
    } finally {
      setMigrando(false);
    }
  };

  const ABAS = [
    { id: 'dashboard', rotulo: 'Dashboard', Icone: LayoutDashboard },
    { id: 'adicionar', rotulo: 'Adicionar', Icone: Plus },
    { id: 'chat', rotulo: 'Chat', Icone: MessageCircle },
    { id: 'despesas', rotulo: 'Despesas', Icone: Receipt }
  ];

  if (autenticado === null) return null;
  if (autenticado === false) return <LoginScreen onLogin={() => setAutenticado(true)} />;

  return (
    <div className="app">
      <style>{`
        :root {
          --bg: #F8F8FF;
          --surface: #FFFFFF;
          --ink: #16181D;
          --texto: #2B2F36;
          --muted: #6B7280;
          --linha: #E5E2D9;
          --foco: #175CD3;
        }
        * { box-sizing: border-box; }
        .app {
          min-height: 100vh;
          background: var(--bg);
          color: var(--texto);
          font-family: -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
          font-size: 14px;
          line-height: 1.45;
          padding-bottom: 56px;
        }
        .mono {
          font-family: ui-monospace, 'SF Mono', 'Cascadia Code', 'JetBrains Mono', Consolas, monospace;
          font-variant-numeric: tabular-nums;
        }
        button { font: inherit; cursor: pointer; }
        button:focus-visible, input:focus-visible, select:focus-visible {
          outline: 2px solid var(--foco);
          outline-offset: 2px;
        }
        input, select {
          font: inherit;
          color: var(--texto);
          background: var(--surface);
          border: 1px solid var(--linha);
          border-radius: 7px;
          padding: 8px 10px;
        }
        select { padding-right: 28px; }

        .cabecalho {
          max-width: 980px;
          margin: 0 auto;
          padding: 26px 20px 0;
        }
        .marca { display: flex; align-items: center; gap: 14px; }
        .barcode { display: inline-flex; align-items: stretch; gap: 2px; }
        .barcode span { background: var(--ink); opacity: 0.85; border-radius: 0.5px; }
        .titulo-bloco { display: flex; flex-direction: column; gap: 2px; }
        h1 {
          margin: 0;
          font-family: ui-monospace, 'SF Mono', 'Cascadia Code', Consolas, monospace;
          font-size: 17px;
          font-weight: 700;
          letter-spacing: 0.14em;
          text-transform: uppercase;
          color: var(--ink);
        }
        .subtitulo { margin: 0; color: var(--muted); font-size: 12.5px; }

        .tabs {
          max-width: 980px;
          margin: 18px auto 0;
          padding: 0 20px;
          display: flex;
          gap: 4px;
          border-bottom: 1px solid var(--linha);
        }
        .tab {
          display: inline-flex; align-items: center; gap: 7px;
          padding: 9px 13px;
          background: none; border: none;
          border-bottom: 2px solid transparent;
          margin-bottom: -1px;
          color: var(--muted);
          font-weight: 500;
          transition: color 0.15s ease;
        }
        .tab:hover { color: var(--ink); }
        .tab-ativa { color: var(--ink); border-bottom-color: var(--ink); }
        .tab-badge {
          background: var(--ink); color: #fff;
          border-radius: 999px; font-size: 10.5px;
          padding: 1px 7px; font-weight: 600;
        }

        .aba {
          max-width: 980px;
          margin: 0 auto;
          padding: 20px;
          display: flex;
          flex-direction: column;
          gap: 14px;
        }
        .card {
          background: var(--surface);
          border: 1px solid var(--linha);
          border-radius: 10px;
          padding: 16px;
        }
        .card h3 {
          margin: 0 0 12px;
          font-size: 12px;
          font-weight: 600;
          text-transform: uppercase;
          letter-spacing: 0.08em;
          color: var(--muted);
        }

        .btn {
          display: inline-flex; align-items: center; gap: 7px;
          border-radius: 7px;
          padding: 8px 14px;
          font-weight: 500;
          border: 1px solid transparent;
          transition: background 0.15s ease, border-color 0.15s ease;
        }
        .btn-primary { background: var(--ink); color: #fff; }
        .btn-primary:hover { background: #2A2E36; }
        .btn-ghost { background: transparent; color: var(--ink); border-color: var(--linha); }
        .btn-ghost:hover { border-color: var(--ink); }
        .btn-ghost:disabled { opacity: 0.45; cursor: default; }
        .btn-ghost:disabled:hover { border-color: var(--linha); }
        .btn-mini { padding: 5px 10px; font-size: 12.5px; background: transparent; border-color: var(--linha); color: var(--ink); }
        .btn-mini:hover { border-color: var(--ink); }
        .btn-perigo { border-color: #B42318; color: #B42318; }
        .btn-perigo:hover { background: #B4231812; border-color: #B42318; }
        .btn-icone {
          display: inline-flex; align-items: center; justify-content: center;
          width: 28px; height: 28px;
          border: none; background: transparent;
          color: var(--muted); border-radius: 6px;
        }
        .btn-icone:hover { background: #16181D0D; color: var(--ink); }

        /* dashboard */
        .grade-stats {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
          gap: 12px;
        }
        .stat { display: flex; flex-direction: column; gap: 5px; }
        .stat-rotulo { font-size: 12px; color: var(--muted); }
        .stat-valor { font-size: 21px; font-weight: 600; color: var(--ink); }
        .stat-detalhe { font-size: 11.5px; color: var(--muted); }

        .grade-graficos {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 12px;
        }
        .grafico-vazio { color: var(--muted); font-size: 13px; margin: 30px 0; text-align: center; }
        .tooltip-graf {
          background: var(--ink); color: #fff;
          border-radius: 7px; padding: 7px 10px; font-size: 12px;
        }
        .tooltip-rotulo { opacity: 0.75; margin-bottom: 2px; }
        .tooltip-valor { font-weight: 600; }

        .pizza-wrap { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
        .pizza-area { position: relative; flex: 1 1 200px; min-width: 190px; }
        .pizza-centro {
          position: absolute; inset: 0;
          display: flex; flex-direction: column;
          align-items: center; justify-content: center;
          pointer-events: none;
        }
        .pizza-total { font-size: 14px; font-weight: 600; color: var(--ink); }
        .pizza-rotulo { font-size: 10.5px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.08em; }
        .legenda { list-style: none; margin: 0; padding: 0; flex: 1 1 200px; display: flex; flex-direction: column; gap: 7px; }
        .legenda li { display: flex; align-items: center; gap: 8px; font-size: 12.5px; }
        .ponto { width: 9px; height: 9px; border-radius: 3px; flex-shrink: 0; }
        .legenda-nome { flex: 1; }
        .legenda-valor { color: var(--ink); }
        .legenda-pct { color: var(--muted); width: 36px; text-align: right; }

        .filtro-dash { display: flex; align-items: center; gap: 10px; }
        .filtro-dash select { padding: 6px 10px; min-width: 150px; }
        .nova-cat { display: flex; gap: 6px; }
        .nova-cat input { flex: 1; min-width: 0; }

        .linha-categoria { display: flex; align-items: center; gap: 12px; padding: 7px 0; }
        .cat-nome { width: 100px; font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .cat-trilha { flex: 1; height: 9px; background: #16181D0A; border-radius: 999px; overflow: hidden; }
        .cat-barra { height: 100%; border-radius: 999px; transition: width 0.3s ease; }
        .cat-valor { width: 110px; text-align: right; font-size: 13px; color: var(--ink); }

        /* adicionar */
        .drop {
          border: 1.5px dashed var(--linha);
          border-radius: 12px;
          background: var(--surface);
          padding: 34px 20px;
          display: flex; flex-direction: column; align-items: center; gap: 6px;
          text-align: center;
          color: var(--muted);
          transition: border-color 0.15s ease, background 0.15s ease;
        }
        .drop-ativa { border-color: var(--ink); background: #16181D06; }
        .drop-titulo { margin: 6px 0 0; font-size: 15px; font-weight: 600; color: var(--ink); }
        .drop-sub { margin: 0; font-size: 12.5px; max-width: 440px; }
        .drop-acoes { display: flex; gap: 10px; margin-top: 14px; flex-wrap: wrap; justify-content: center; }

        .fila { display: flex; flex-direction: column; gap: 10px; }
        .item-fila { padding: 12px 14px; }
        .item-fila-topo { display: flex; align-items: center; gap: 9px; }
        .icone-arquivo { color: var(--muted); display: inline-flex; }
        .nome-arquivo { flex: 1; font-weight: 500; color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .status { font-size: 12px; color: var(--muted); display: inline-flex; align-items: center; gap: 5px; }
        .status-ok { color: #067647; }
        .status-erro { color: #B42318; }
        .status-analisando { color: var(--ink); }
        .girar { animation: girar 0.9s linear infinite; }
        @keyframes girar { to { transform: rotate(360deg); } }

        .item-erro { margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--linha); }
        .item-erro p { margin: 0 0 8px; color: #B42318; font-size: 13px; }
        .acoes-erro { display: flex; gap: 8px; flex-wrap: wrap; }

        .revisao { margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--linha); }
        .aviso-confianca {
          display: flex; align-items: center; gap: 7px;
          background: #B07D1014; color: #8A5D06;
          border: 1px solid #B07D1033;
          border-radius: 7px; padding: 7px 10px;
          font-size: 12.5px; margin-bottom: 12px;
        }
        .grade-form {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
          gap: 10px;
        }
        .field { display: flex; flex-direction: column; gap: 4px; }
        .field > span { font-size: 11.5px; color: var(--muted); font-weight: 500; }
        .erro-form { color: #B42318; font-size: 12.5px; margin-top: 9px; }
        .acoes-revisao { display: flex; align-items: center; gap: 10px; margin-top: 13px; flex-wrap: wrap; }
        .origem-arquivo { font-size: 11.5px; color: var(--muted); }

        .nota-rodape { color: var(--muted); font-size: 11.5px; text-align: center; margin: 4px 0 0; }

        /* despesas */
        .busca-wrap { position: relative; display: flex; align-items: center; width: 100%; margin-bottom: 4px; }
        .busca-icone { position: absolute; left: 10px; color: var(--muted); pointer-events: none; }
        .busca-input { width: 100%; padding: 8px 32px 8px 32px; border: 1px solid var(--linha); border-radius: 8px; background: var(--bg); color: var(--fg); font-size: 13.5px; }
        .busca-input:focus { outline: none; border-color: var(--accent); box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 15%, transparent); }
        .busca-limpar { position: absolute; right: 6px; }
        .filtros { display: flex; flex-direction: column; gap: 12px; }
        .filtros-linha { display: flex; gap: 18px; flex-wrap: wrap; align-items: flex-start; }
        .grupo-filtro { display: flex; flex-direction: column; gap: 6px; }
        .grupo-mes select { min-width: 120px; padding: 6px 10px; }
        .filtro-rotulo { font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: var(--muted); font-weight: 600; }
        .pills { display: flex; gap: 6px; flex-wrap: wrap; }
        .pill {
          border: 1px solid var(--linha);
          background: transparent;
          border-radius: 999px;
          padding: 5px 11px;
          font-size: 12.5px;
          color: var(--texto);
          transition: border-color 0.15s ease, background 0.15s ease;
        }
        .pill:hover { border-color: var(--ink); }
        .pill-ativa { background: var(--ink); border-color: var(--ink); color: #fff; }

        .resumo-filtro {
          display: flex; align-items: center; gap: 12px;
          padding: 0 4px; color: var(--muted); font-size: 13px;
        }
        .resumo-total { color: var(--ink); font-weight: 600; font-size: 15px; }
        .btn-exportar { margin-left: auto; padding: 6px 11px; font-size: 12.5px; }

        .lista-despesas { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
        .despesa-card { padding: 0; }
        .despesa-card-aberta { border-color: var(--foco); }
        .despesa { display: flex; align-items: center; gap: 13px; padding: 12px 14px; }
        .despesa .barcode { flex-shrink: 0; }
        .despesa-edicao { padding: 0 14px 14px; border-top: 1px solid var(--linha); }
        .btn-icone-ativo { background: #16181D0D; color: var(--ink); }
        .despesa-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
        .despesa-titulo { font-weight: 500; color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .despesa-sub { font-size: 11.5px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .despesa-tags { display: flex; gap: 5px; flex-shrink: 0; }
        .badge {
          font-size: 11px; font-weight: 600;
          border: 1px solid; border-radius: 999px;
          padding: 2px 8px; white-space: nowrap;
        }
        .perfil-select { font-size: 11.5px; padding: 3px 6px; border: 1px solid var(--linha); border-radius: 6px; background: transparent; cursor: pointer; max-width: 140px; flex-shrink: 0; }
        .perfil-select:focus { outline: none; border-color: var(--accent); }
        .despesa-data { font-size: 12px; color: var(--muted); width: 78px; text-align: right; flex-shrink: 0; }
        .despesa-valor { font-weight: 600; color: var(--ink); width: 105px; text-align: right; flex-shrink: 0; }

        /* vazio e toast */
        .vazio { display: flex; flex-direction: column; align-items: center; gap: 5px; padding: 38px 20px; text-align: center; color: var(--muted); }
        .vazio-titulo { margin: 7px 0 0; font-weight: 600; color: var(--ink); font-size: 15px; }
        .vazio-sub { margin: 0 0 12px; font-size: 13px; max-width: 360px; }

        .toast {
          position: fixed; bottom: 18px; left: 50%;
          transform: translateX(-50%);
          background: var(--ink); color: #fff;
          border-radius: 8px; padding: 9px 16px;
          font-size: 13px;
          display: flex; align-items: center; gap: 7px;
          box-shadow: 0 6px 20px rgba(22, 24, 29, 0.25);
          animation: subir 0.18s ease;
          z-index: 50;
        }
        @keyframes subir { from { opacity: 0; transform: translate(-50%, 6px); } to { opacity: 1; transform: translate(-50%, 0); } }

        .carregando-app {
          min-height: 50vh;
          display: flex; align-items: center; justify-content: center;
          color: var(--muted); gap: 8px;
        }

        @media (max-width: 720px) {
          .grade-graficos { grid-template-columns: 1fr; }
          .despesa { flex-wrap: wrap; }
          .despesa .barcode { display: none; }
          .despesa-info { flex-basis: 100%; }
          .despesa-data { width: auto; }
          .despesa-valor { width: auto; margin-left: auto; }
          .btn-exportar { margin-left: 0; }
          .resumo-filtro { flex-wrap: wrap; }
        }
        .field-cheio { grid-column: 1 / -1; }

        .anexo-linha { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
        .anexo-thumb {
          width: 64px; height: 64px; object-fit: cover;
          border: 1px solid var(--linha); border-radius: 7px;
        }
        .anexo-ok { display: inline-flex; align-items: center; gap: 5px; color: #067647; font-size: 12.5px; }

        .visor-fundo {
          position: fixed; inset: 0; z-index: 60;
          background: rgba(22, 24, 29, 0.55);
          display: flex; align-items: center; justify-content: center;
          padding: 18px;
        }
        .visor-caixa {
          background: var(--surface);
          border-radius: 12px;
          max-width: min(92vw, 720px);
          max-height: 88vh;
          display: flex; flex-direction: column;
          overflow: hidden;
        }
        .visor-topo {
          display: flex; align-items: center; justify-content: space-between;
          gap: 12px; padding: 10px 14px;
          border-bottom: 1px solid var(--linha);
          font-weight: 600;
        }
        .visor-img { display: block; max-width: 100%; max-height: calc(88vh - 52px); object-fit: contain; }
        .visor-aviso { display: flex; align-items: center; gap: 7px; padding: 24px; color: var(--muted); margin: 0; }
        .preview-popup {
          background: var(--surface); border-radius: 14px;
          max-width: min(92vw, 480px); width: 100%;
          display: flex; flex-direction: column; overflow: hidden;
          box-shadow: 0 20px 60px rgba(0,0,0,0.35);
        }
        .preview-popup-titulo { font-weight: 600; font-size: 15px; }
        .preview-popup-img { display: block; width: 100%; max-height: 55vh; object-fit: contain; background: #0a0a0a; }
        .preview-popup-nome { margin: 0; padding: 10px 16px 0; font-size: 12px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .preview-popup-acoes { display: flex; gap: 8px; justify-content: flex-end; padding: 12px 16px 16px; }

        .chat-caixa {
          display: flex;
          flex-direction: column;
          background: var(--surface);
          border: 1px solid var(--linha);
          border-radius: 10px;
          height: min(62vh, 560px);
          overflow: hidden;
        }
        .chat-rolagem {
          flex: 1;
          overflow-y: auto;
          padding: 16px;
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
        .msg {
          max-width: 85%;
          border-radius: 10px;
          padding: 9px 12px;
          font-size: 13.5px;
        }
        .msg p { margin: 0; }
        .msg-user {
          align-self: flex-end;
          background: var(--ink);
          color: #fff;
        }
        .msg-bot {
          align-self: flex-start;
          background: var(--bg);
          border: 1px solid var(--linha);
        }
        .chat-pensando { display: flex; align-items: center; gap: 6px; color: var(--muted); }
        .chat-cartao { margin-top: 10px; }
        .chat-cartao .revisao { border: 1px solid var(--linha); border-radius: 8px; padding: 12px; background: var(--surface); }
        .chat-cartao-ok {
          display: flex; align-items: center; gap: 6px;
          color: #067647; background: #ECFDF3;
          border: 1px solid #ABEFC6; border-radius: 8px;
          padding: 8px 10px; font-size: 13px;
        }
        .chat-cartao-off { color: var(--muted); font-size: 12.5px; padding: 4px 2px; }
        .chat-input {
          display: flex;
          gap: 8px;
          padding: 12px;
          border-top: 1px solid var(--linha);
          background: var(--surface);
        }
        .chat-input input { flex: 1; min-width: 0; }
        .btn-mic {
          display: inline-flex; align-items: center; justify-content: center;
          width: 38px; border: 1px solid var(--linha); border-radius: 7px;
          background: var(--surface); color: var(--texto);
        }
        .btn-mic.gravando {
          background: #B42318; border-color: #B42318; color: #fff;
          animation: pulsar 1.2s ease-in-out infinite;
        }
        @keyframes pulsar {
          0%, 100% { box-shadow: 0 0 0 0 rgba(180, 35, 24, 0.35); }
          50% { box-shadow: 0 0 0 6px rgba(180, 35, 24, 0); }
        }

        @media (prefers-reduced-motion: reduce) {
          *, *::before, *::after { animation: none !important; transition: none !important; }
        }
      `}</style>

      <header className="cabecalho">
        <div className="marca">
          <Barcode seed="controle-comprovantes" altura={30} qtd={26} />
          <div className="titulo-bloco">
            <h1>Controle de Despesas</h1>
            <p className="subtitulo">Boletos, PIX e contas analisados automaticamente, em um lugar só.</p>
          </div>
        </div>
      </header>

      {temDadosLocais && (
        <div style={{
          background: '#FEF3C7', borderBottom: '1px solid #F59E0B',
          padding: '10px 20px', display: 'flex', alignItems: 'center',
          justifyContent: 'center', gap: '12px', fontSize: '13.5px'
        }}>
          <span>Você tem dados salvos neste navegador. Migrar para o servidor?</span>
          <button
            onClick={executarMigracao}
            disabled={migrando}
            style={{
              background: '#D97706', color: '#fff', border: 'none',
              borderRadius: '6px', padding: '5px 14px', fontWeight: 600,
              cursor: migrando ? 'not-allowed' : 'pointer', opacity: migrando ? 0.7 : 1
            }}
          >
            {migrando ? 'Migrando…' : 'Migrar agora'}
          </button>
          <button
            onClick={() => setTemDadosLocais(false)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#92400E', fontSize: '16px' }}
          >
            ×
          </button>
        </div>
      )}

      <nav className="tabs" aria-label="Seções">
        {ABAS.map(({ id, rotulo, Icone }) => (
          <button
            key={id}
            type="button"
            className={'tab' + (aba === id ? ' tab-ativa' : '')}
            onClick={() => setAba(id)}
          >
            <Icone size={15} /> {rotulo}
            {id === 'despesas' && docs.length > 0 ? <span className="tab-badge">{docs.length}</span> : null}
          </button>
        ))}
      </nav>

      {carregando ? (
        <div className="carregando-app">
          <Loader2 size={17} className="girar" /> Carregando seus dados…
        </div>
      ) : (
        <main>
          {aba === 'dashboard' && (
            <AbaDashboard
              docs={docs}
              irParaAdicionar={() => setAba('adicionar')}
              categorias={categoriasMap}
              cores={coresCategorias}
            />
          )}
          {aba === 'adicionar' && (
            <AbaAdicionar
              onNovaDespesa={adicionarDespesa}
              avisar={setToast}
              categorias={categoriasMap}
              onCriarCategoria={criarCategoria}
            />
          )}
          {aba === 'chat' && (
            <AbaChat
              onNovaDespesa={adicionarDespesa}
              avisar={setToast}
              categorias={categoriasMap}
              onCriarCategoria={criarCategoria}
            />
          )}
          {aba === 'despesas' && (
            <AbaDespesas
              docs={docs}
              onExcluir={excluirDespesa}
              onEditar={editarDespesa}
              categorias={categoriasMap}
              cores={coresCategorias}
              onCriarCategoria={criarCategoria}
            />
          )}
        </main>
      )}

      {toast ? (
        <div className="toast" role="status">
          <Check size={14} /> {toast}
        </div>
      ) : null}
    </div>
  );
}
