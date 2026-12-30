import { createHash } from 'node:crypto';
import { acharCabecalho, acharPosicaoInsercao, mapearColunas, dataParaBr, parsearData, parsearAba, parsearSituacao } from './sheetsSync.js';

const campos = {
  vencimento: 'data', valor: 'valor', loja: 'beneficiario',
  quantitativo: 'parcela', observacao: 'descricao', situacao: 'status'
};
const meses = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const formula = (v) => typeof v === 'string' && v.startsWith('=');
const digitado = (v) => v != null && v !== '' && v !== false && !formula(v);
const ocupada = (linha) => linha.some(digitado);

function abaPadrao(abas) {
  let melhor;
  let pontos = -1;
  for (const aba of abas) {
    const cab = acharCabecalho(aba.linhas);
    if (cab.erro) continue;
    const { indices } = mapearColunas(aba.completas[cab.indiceCabecalho], []);
    const conhecidos = Object.keys(campos).filter((k) => k in indices).length;
    if (conhecidos > pontos) {
      melhor = aba;
      pontos = conhecidos;
    }
  }
  return melhor;
}

function colunasCalculadas(linhas, i, indices) {
  const calculadas = new Set();
  const manuais = new Set();
  const contagem = new Map();
  linhas.slice(i).forEach((linha, n) => {
    if (parsearSituacao(linha[indices.situacao]) === 'ignorar') return;
    linha.forEach((v, col) => {
      if (formula(v)) {
        if (!n || /^=\s*ARRAYFORMULA\s*\(/i.test(v)) calculadas.add(col);
        else contagem.set(col, (contagem.get(col) || 0) + 1);
      } else if (n && digitado(v)) manuais.add(col);
    });
  });
  // ponytail: sem metadados de coluna, exigir repetição e ausência de entradas manuais.
  for (const [col, total] of contagem) {
    if (total >= 2 && !manuais.has(col)) calculadas.add(col);
  }
  return calculadas;
}

function exigir(ok, mensagem, status = 400) {
  if (!ok) throw Object.assign(new Error(mensagem), { status });
}

function sugerir(abas) {
  let melhor;
  for (const aba of abas) {
    aba.completas.slice(0, 10).forEach((linha, i) => {
      const nomes = linha.filter((v) => typeof v === 'string' && v.trim() && !formula(v));
      const pontos = Object.keys(mapearColunas(nomes, []).indices).length * 100 + nomes.length;
      if (pontos && (!melhor || pontos > melhor.pontos)) melhor = { aba, i, pontos };
    });
  }
  exigir(melhor, 'Nenhum cabeçalho encontrado nas primeiras dez linhas.', 422);
  return melhor;
}

export function lerCadastro(planilha, abas, escolha) {
  const salvo = JSON.parse(planilha.cabecalho || 'null');
  const padrao = abaPadrao(abas);
  let aba, i;
  const alvo = escolha || salvo;
  if (alvo && abas.some((a) => a.titulo === alvo.aba)) {
    aba = abas.find((a) => a.titulo === alvo.aba);
    i = alvo.linha - 1;
  } else if (padrao) {
    aba = padrao;
    i = acharCabecalho(aba.linhas).indiceCabecalho;
  } else {
    ({ aba, i } = sugerir(abas));
  }
  if (!escolha && !aba.completas[i]?.some((v) => v && !formula(v))) ({ aba, i } = sugerir(abas));
  const cab = aba.completas[i];
  exigir(Number.isInteger(i) && i >= 0 && cab?.some((v) => v && !formula(v)), 'Selecione uma linha de cabeçalho preenchida.');
  // O cadastro consulta fórmulas e valores formatados separadamente.
  // Se uma coluna mudou entre as leituras, não misture os dois mapas.
  const formatado = aba.linhas[i] || [];
  const iguais = Array.from({ length: 8 }, (_, col) => formula(cab[col]) || typeof cab[col] === 'number' ||
    String(cab[col] ?? '') === String(formatado[col] ?? ''));
  exigir(iguais.every(Boolean), 'Cabeçalho alterado. Recarregue as colunas.', 409);
  const { indices } = mapearColunas(cab, []);
  const calculadas = colunasCalculadas(aba.completas, i, indices);
  const colunas = [];
  cab.forEach((v, col) => {
    const nome = String((typeof v === 'number' && formatado[col]) || v || '').trim();
    const tipo = Object.keys(indices).find((k) => indices[k] === col);
    if (!nome || calculadas.has(col) || tipo === 'mes') return;
    const campo = campos[tipo] || 'extra' + col;
    colunas.push({ col, nome, campo, extra: !tipo || col >= 8 });
  });
  const versao = createHash('sha256').update(JSON.stringify([
    planilha.sheet_id, aba.titulo, i, cab, colunas
  ])).digest('hex');
  if (!escolha && salvo && salvo.versao !== versao) {
    const novo = lerCadastro({ ...planilha, cabecalho: null }, abas);
    novo.info.confirmar = true;
    novo.info.abas = abas.map((a) => a.titulo);
    return novo;
  }
  const cabSync = acharCabecalho(aba.linhas);
  const sincronizavel = !cabSync.erro && cabSync.indiceCabecalho === i;
  const automatico = aba === padrao && sincronizavel;
  const confirmar = salvo || escolha ? salvo?.versao !== versao : !automatico;
  const info = { aba: aba.titulo, linha: i + 1, versao, confirmar, colunas,
    abas: confirmar ? abas.map((a) => a.titulo) : [], situacaoFora: indices.situacao >= 8,
    temSituacao: 'situacao' in indices, sincronizavel };
  return { aba, indices, info };
}

export function prepararLinha({ aba, indices, info }, b, id) {
  exigir(!info.confirmar && info.versao === b.versao, 'Cabeçalho alterado. Recarregue as colunas e confira os campos.', 409);
  const celulas = {};
  const leitura = [];
  let preenchido = false;
  let data;
  for (const { col, campo } of info.colunas) {
    const bruto = b[campo] ?? '';
    exigir(typeof bruto === 'string' || typeof bruto === 'number', 'Campo inválido.');
    const texto = String(bruto).trim();
    if (campo === 'status') {
      exigir(['pendente', 'pago', ''].includes(texto), 'Situação inválida.');
      celulas[col] = texto === 'pago' ? 'Pago!' : 'Aberto!';
      leitura[col] = celulas[col];
      continue;
    }
    if (!texto) continue;
    preenchido = true;
    if (campo === 'data') {
      exigir(parsearData(dataParaBr(texto)) === texto, 'Vencimento inválido.');
      data = texto;
      celulas[col] = data;
      leitura[col] = dataParaBr(data);
    } else if (campo === 'valor') {
      exigir(/^\d+(\.\d{1,2})?$/.test(texto) && Number(texto) > 0 && Number.isFinite(Number(texto)), 'Valor inválido.');
      celulas[col] = Number(texto);
      leitura[col] = texto.replace('.', ',');
    } else {
      // USER_ENTERED interpreta fórmulas e frações sem o apóstrofo.
      celulas[col] = "'" + texto;
      leitura[col] = texto;
    }
  }
  exigir(preenchido, 'Preencha pelo menos um campo além da Situação.');
  const registro = info.sincronizavel && parsearAba(aba.titulo,
    [aba.linhas[info.linha - 1], leitura.slice(0, 8)], id).registros[0];
  exigir(!info.sincronizavel || !leitura[indices.vencimento] || !leitura[indices.valor] || registro,
    'A leitura não reconhece a Situação. Confira a fórmula dessa coluna.', 422);
  exigir(!registro || !info.situacaoFora, 'Mova Situação para uma coluna de A até H.', 422);
  const linha = data && indices.vencimento < 8
    ? acharPosicaoInsercao(aba.linhas, info.linha - 1, indices, data).linha
    : Math.max(info.linha - 1, aba.completas.findLastIndex(ocupada)) + 2;
  const alvo = aba.completas[linha - 1];
  // Uma fórmula isolada na célula de destino também precisa ser preservada.
  const inserir = !alvo || ocupada(alvo) || Object.keys(celulas).some((col) => formula(alvo[col]));
  if (data && inserir && 'mes' in indices) {
    celulas[indices.mes] = meses[Number(data.slice(5, 7)) - 1];
  }
  return { registro, linha, inserir, celulas };
}
