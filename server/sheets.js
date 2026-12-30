// Cliente da Google Sheets API. Isolado atras de `lerAbas()` para que o diff
// possa ser testado sem rede.
import { JWT } from 'google-auth-library';

// Escrita so para marcar a situacao de uma conta (ver atualizarCelula).
const ESCOPO = ['https://www.googleapis.com/auth/spreadsheets'];
const BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

// Nao filtra aba por nome: le todas e deixa o parser decidir pelo cabecalho.
// Filtrar por titulo ("2026", "Pagina1", "Boletos 2026"...) e adivinhacao, e
// quebra silenciosamente quando o usuario renomeia a aba.

/** So a credencial vem do ambiente. A lista de planilhas mora no banco. */
export function configurado() {
  return Boolean(process.env.GOOGLE_SHEETS_CREDENCIAL);
}

class ErroSheets extends Error {
  constructor(mensagem, status = 502) {
    super(mensagem);
    this.status = status;
  }
}

function credencial() {
  try {
    return JSON.parse(process.env.GOOGLE_SHEETS_CREDENCIAL);
  } catch {
    throw new ErroSheets('GOOGLE_SHEETS_CREDENCIAL nao e um JSON valido', 500);
  }
}

let clienteCache = null;

async function token() {
  if (!clienteCache) {
    const cred = credencial();
    if (!cred.client_email || !cred.private_key) {
      throw new ErroSheets('Credencial sem client_email ou private_key', 500);
    }
    clienteCache = new JWT({
      email: cred.client_email,
      key: cred.private_key,
      scopes: ESCOPO
    });
  }
  const { token: t } = await clienteCache.getAccessToken();
  return t;
}

/** Tolera ID colado da URL com barra ou espaco sobrando. */
export function limparId(bruto) {
  return String(bruto || '').trim().replace(/^\/+|\/+$/g, '');
}

async function api(sheetId, caminho, init = {}) {
  const resp = await fetch(`${BASE}/${encodeURIComponent(sheetId)}${caminho}`, {
    ...init,
    headers: { Authorization: `Bearer ${await token()}`, ...init.headers }
  });

  if (resp.ok) return resp.json();

  const bruto = await resp.text().catch(() => '');
  let erro = {};
  try { erro = JSON.parse(bruto).error || {}; } catch {}
  const motivo = erro.details?.find((d) => d.reason)?.reason;

  // 403 tem duas causas bem diferentes e a mensagem precisa dizer qual: API
  // desabilitada no projeto, ou planilha nao compartilhada. Tratar as duas como
  // "compartilhe a planilha" manda o usuario consertar a coisa errada.
  if (resp.status === 403) {
    if (motivo === 'SERVICE_DISABLED') {
      const projeto = credencial().project_id;
      throw new ErroSheets(
        `A Google Sheets API nao esta habilitada no projeto "${projeto}". ` +
        `Habilite em https://console.cloud.google.com/apis/library/sheets.googleapis.com?project=${projeto} ` +
        'e aguarde cerca de um minuto.',
        403
      );
    }
    throw new ErroSheets(
      `Sem acesso a planilha. Compartilhe ela (como editor) com: ${credencial().client_email}` +
      (erro.message ? `\n\nGoogle disse: ${erro.message}` : ''),
      403
    );
  }

  if (resp.status === 404) {
    throw new ErroSheets(`Planilha "${sheetId}" nao encontrada. Confira o ID.`, 404);
  }

  throw new ErroSheets(`Google Sheets respondeu ${resp.status}: ${erro.message || bruto.slice(0, 200)}`);
}

/**
 * Le todas as abas de UMA planilha. O conjunto devolvido e a planilha inteira,
 * o que permite detectar remocao comparando dentro do escopo dela.
 */
export async function lerAbas(sheetIdBruto, { cadastro = false } = {}) {
  if (!process.env.GOOGLE_SHEETS_CREDENCIAL) {
    throw new ErroSheets('Integracao nao configurada: falta GOOGLE_SHEETS_CREDENCIAL', 400);
  }
  const sheetId = limparId(sheetIdBruto);
  if (!sheetId) throw new ErroSheets('Planilha sem ID', 400);

  const meta = await api(sheetId, '?fields=sheets.properties.title');
  const titulos = (meta.sheets || []).map((s) => s.properties?.title).filter(Boolean);

  if (!titulos.length) {
    throw new ErroSheets('A planilha nao tem nenhuma aba.', 422);
  }

  const ranges = titulos.map((t) => `ranges=${encodeURIComponent(nomeAba(t) + '!A:H')}`).join('&');
  const dados = await api(sheetId, `/values:batchGet?${ranges}&majorDimension=ROWS`);

  // Apenas no cadastro: fórmulas e ocupação de todas as colunas, inclusive após Z.
  const completas = cadastro && await api(sheetId, '/values:batchGet?valueRenderOption=FORMULA&' +
    titulos.map((t) => 'ranges=' + encodeURIComponent(nomeAba(t))).join('&'));
  return titulos.map((titulo, i) => ({
    completas: completas?.valueRanges?.[i]?.values || [],
    titulo,
    linhas: dados.valueRanges?.[i]?.values || []
  }));
}

const nomeAba = (titulo) => "'" + titulo.replaceAll("'", "''") + "'";

export function colunaLetra(i) {
  let letras = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    letras = String.fromCharCode(65 + (n - 1) % 26) + letras;
  }
  return letras;
}

/** Grava um valor numa celula. Exige a planilha compartilhada como editor. */
export async function atualizarCelula(sheetIdBruto, aba, coluna, linha, valor) {
  const sheetId = limparId(sheetIdBruto);
  const range = encodeURIComponent(`'${aba}'!${colunaLetra(coluna)}${linha}`);
  await api(sheetId, `/values/${range}?valueInputOption=USER_ENTERED`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ values: [[valor]] })
  });
}

/**
 * Grava uma linha nova na posicao `linha` (1-based). Com `inserir`, abre espaco
 * antes (empurra o resto para baixo); sem, usa a linha vazia que ja esta la.
 * `celulas` e { indiceDeColuna: valor }: so as colunas listadas sao gravadas,
 * entao a formula da coluna Mes numa linha vazia pre-existente fica intacta.
 * Insercao e gravacao sao duas chamadas (a API nao agrupa as duas): se a
 * segunda falhar sobra uma linha vazia, inofensiva para o parser.
 */
export async function gravarLinha(sheetIdBruto, aba, linha, celulas, inserir) {
  const sheetId = limparId(sheetIdBruto);

  if (inserir) {
    const meta = await api(sheetId, '?fields=sheets.properties(sheetId,title,gridProperties.rowCount)');
    const props = (meta.sheets || []).map((s) => s.properties).find((p) => p?.title === aba);
    if (!props) throw new ErroSheets(`Aba "${aba}" nao encontrada`, 404);
    const inicio = linha - 1;
    // alem do fim da grade nao da para inserir: anexa uma linha no final
    const pedido = inicio >= props.gridProperties.rowCount
      ? { appendDimension: { sheetId: props.sheetId, dimension: 'ROWS', length: 1 } }
      : { insertDimension: { range: { sheetId: props.sheetId, dimension: 'ROWS', startIndex: inicio, endIndex: inicio + 1 }, inheritFromBefore: true } };
    await api(sheetId, ':batchUpdate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requests: [pedido] })
    });
  }

  await api(sheetId, '/values:batchUpdate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      valueInputOption: 'USER_ENTERED',
      data: Object.entries(celulas).map(([col, valor]) => ({
        range: `${nomeAba(aba)}!${colunaLetra(Number(col))}${linha}`,
        values: [[valor]]
      }))
    })
  });
}

export { ErroSheets };
