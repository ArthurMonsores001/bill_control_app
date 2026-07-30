import * as XLSX from 'xlsx';

const GROQ_MODEL = 'llama-3.3-70b-versatile';

/* ============================ chamada unificada para Groq ============================ */

/**
 * Faz uma chamada à API da Groq e retorna o conteúdo da resposta.
 * @throws {Error} com mensagem amigável em caso de falha de rede, parse ou API.
 */
async function chamarGroqChat({ messages, maxTokens = 4000 }) {
  let resp;
  try {
    resp = await fetch('/api/groq/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: GROQ_MODEL,
        messages,
        response_format: { type: 'json_object' },
        temperature: 0,
        max_tokens: maxTokens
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
    const msg = data?.error?.message || 'Erro ' + resp.status + ' no Groq';
    throw new Error(msg);
  }

  return data.choices?.[0]?.message?.content || '';
}

/**
 * Faz upload de áudio para transcrição via Groq.
 */
async function chamarGroqAudio(blob) {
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
    const msg = data?.error?.message || 'Erro ' + resp.status + ' no Groq';
    throw new Error(msg);
  }

  const texto = (data.text || '').trim();
  if (!texto) throw new Error('Não consegui entender o áudio. Tente falar mais perto do microfone.');
  return texto;
}

/* ============================ parsing de valor (compartilhado) ============================ */

/**
 * Converte string de valor brasileiro (ex: "1.234,56" ou "1234.56") para número float.
 */
function normalizarValor(valor) {
  if (typeof valor === 'number') return valor;
  if (typeof valor !== 'string') return null;
  const s = valor.replace(/[^\d.,-]/g, '');
  const resultado = s.includes(',')
    ? parseFloat(s.replace(/\./g, '').replace(',', '.'))
    : parseFloat(s);
  return (typeof resultado === 'number' && !isNaN(resultado) && resultado >= 0) ? resultado : null;
}

/**
 * Converte string de valor para exibição (sem normalização) — usado em FormRevisao.
 * Preserva a string original para o formulário, retornando número na validação.
 */
function parseValorParaFloat(valorStr) {
  if (typeof valorStr === 'number') return valorStr;
  if (typeof valorStr !== 'string') return NaN;
  const s = valorStr.replace(/[^\d.,-]/g, '');
  return s.includes(',')
    ? parseFloat(s.replace(/\./g, '').replace(',', '.'))
    : parseFloat(s);
}

export { chamarGroqChat, chamarGroqAudio, normalizarValor, parseValorParaFloat, GROQ_MODEL };