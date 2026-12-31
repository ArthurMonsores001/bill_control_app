// Parser e diff da planilha de boletos. Logica pura: nao toca em rede nem em
// banco, para poder ser testada sem Google e sem Postgres.

// Cabecalhos aceitos -> campo interno. Planilhas diferentes nomeiam a mesma
// coluna de formas diferentes ("Vencimento" numa, "Data" noutra); mapear por
// nome (e nao por posicao) tambem deixa a ordem das colunas variar.
export const ALIAS_COLUNA = {
  mes: 'mes',
  vencimento: 'vencimento',
  data: 'vencimento',
  loja: 'loja',
  fornecedor: 'loja',
  valor: 'valor',
  quantitativo: 'quantitativo',
  parcela: 'quantitativo',
  situacao: 'situacao',
  status: 'situacao',
  observacao: 'observacao',
  descricao: 'observacao'
};

// Loja e situacao ficaram opcionais: planilha de nota fiscal (ex.: posto)
// registra so compra ja paga, sem "loja"/"situacao" como colunas propria —
// ver parsearAba para os defaults quando a coluna nao existe.
export const OBRIGATORIAS = ['vencimento', 'valor'];

const PADROES = { categoria: 'pontual', perfil: 'empresa', forma_pagamento: 'boleto' };

/** Minusculas, sem acento, sem pontuacao final, espacos colapsados. */
export function normalizar(texto) {
  return String(texto ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[!.?]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** `06/05/2026` -> `2026-05-06`. Devolve null se nao for uma data valida. */
export function parsearData(bruto) {
  const m = String(bruto ?? '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const [, d, mes, ano] = m;
  const dia = Number(d);
  const numMes = Number(mes);
  if (numMes < 1 || numMes > 12 || dia < 1 || dia > 31) return null;
  const iso = `${ano}-${String(numMes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
  // rejeita 31/02 e afins: o Date normaliza silenciosamente
  const dt = new Date(iso + 'T00:00:00Z');
  return dt.toISOString().slice(0, 10) === iso ? iso : null;
}

/** `R$ 1.234,56` -> 1234.56. Devolve null se nao houver numero. */
export function parsearValor(bruto) {
  const limpo = String(bruto ?? '').replace(/[^\d,.-]/g, '');
  if (!limpo) return null;
  // formato BR: ponto e milhar, virgula e decimal
  const n = Number(limpo.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/**
 * `Pago!` -> 'pago', `Aberto!` -> 'pendente'.
 * `Totalizador` -> 'ignorar': linha de soma, existe de proposito e nao e uma
 * conta. Importa-la somaria o total inteiro de novo. Pular sem alarde.
 * Desconhecido -> null, que vira aviso: nunca chutar status de boleto.
 */
export function parsearSituacao(bruto) {
  const s = normalizar(bruto);
  if (s === 'pago') return 'pago';
  if (s === 'aberto') return 'pendente';
  if (s === 'totalizador' || s === 'total') return 'ignorar';
  return null;
}

/**
 * Chave natural da linha. Sem o valor de proposito: valor e o campo mais
 * corrigido na planilha, e inclui-lo faria correcao virar apagar+recriar,
 * perdendo o comprovante anexado a despesa.
 */
export function chaveNatural({ planilha, data, beneficiario, parcela }) {
  // planilha entra na chave: duas fontes podem ter a mesma loja, data e parcela
  // e sao contas diferentes.
  return [planilha || '', data, normalizar(beneficiario), normalizar(parcela)].join('|');
}

/**
 * Pega o maior numero longo dentro do texto (ex.: chave de acesso da NFC-e
 * embutida na descricao). Planilha sem coluna Loja/Quantitativo nao tem como
 * diferenciar duas notas do mesmo dia via chaveNatural (data+''+'' colide) —
 * esse numero, quando existe, e o identificador de verdade da nota.
 */
export function chaveDoTexto(texto) {
  const nums = String(texto ?? '').match(/\d{10,}/g);
  if (!nums) return null;
  return nums.reduce((maior, n) => (n.length > maior.length ? n : maior));
}

/**
 * Acha o alias mesmo com sufixo decorativo, tipo "Valor (R$)" ou
 * "Descrição (produto/quantidade)" — tenta o nome exato primeiro, senao tenta
 * de novo sem o "(...)" no final.
 */
function acharAlias(headerNormalizado) {
  if (headerNormalizado in ALIAS_COLUNA) return ALIAS_COLUNA[headerNormalizado];
  const semSufixo = headerNormalizado.replace(/\s*\([^)]*\)\s*$/, '').trim();
  return ALIAS_COLUNA[semSufixo];
}

/** Mapeia o cabecalho da aba para indices de coluna. Null se faltar coluna obrigatoria. */
export function mapearColunas(linhaCabecalho, obrigatorias = OBRIGATORIAS) {
  const indices = {};
  (linhaCabecalho || []).forEach((celula, i) => {
    const campo = acharAlias(normalizar(celula));
    // primeiro que aparecer vence: evita uma coluna "Data" mais a direita
    // sobrescrever a "Vencimento" ja encontrada
    if (campo && !(campo in indices)) indices[campo] = i;
  });
  const faltando = obrigatorias.filter((c) => !(c in indices));
  return faltando.length ? { erro: `faltam colunas: ${faltando.join(', ')}` } : { indices };
}

/**
 * Aceita linha(s) decorativa(s) acima do cabecalho (titulo, subtitulo da
 * planilha): procura nas primeiras linhas ate achar uma que bata com as
 * colunas obrigatorias, em vez de assumir que o cabecalho e sempre a linha 0.
 */
export function acharCabecalho(linhas) {
  let indiceCabecalho = 0;
  let mapeamento = mapearColunas(linhas[0]);
  while (mapeamento.erro && indiceCabecalho < Math.min(9, linhas.length - 1)) {
    indiceCabecalho++;
    mapeamento = mapearColunas(linhas[indiceCabecalho]);
  }
  return { indiceCabecalho, ...mapeamento };
}

/** Chave de dedup do registro: numero longo na descricao (NFC-e) ou chave natural. */
export function chaveDoRegistro({ planilha, data, beneficiario, parcela, descricao }) {
  const chaveEmbutida = chaveDoTexto(descricao);
  return chaveEmbutida
    ? [planilha || '', 'ref', chaveEmbutida].join('|')
    : chaveNatural({ planilha, data, beneficiario, parcela });
}

/** `2026-11-04` -> `04/11/2026`. Formato que a planilha exibe e parsearData le. */
export const dataParaBr = (iso) => iso.split('-').reverse().join('/');

/**
 * Onde a linha nova entra para a planilha continuar em ordem de vencimento:
 * logo depois da ultima linha com data <= a nova (empate fica depois, como
 * quem digitou antes). Devolve o numero da linha (1-based) e se precisa
 * inserir uma linha ou se ja existe uma vazia ali.
 *
 * "Vazia" olha so vencimento/loja/valor: a planilha costuma ter a coluna Mes
 * como formula preenchida para baixo (#VALUE! enquanto B esta vazio), e linha
 * assim e espaco livre, nao dado.
 */
export function acharPosicaoInsercao(linhas, indiceCabecalho, indices, dataIso) {
  const pegar = (l, c) => String((l && l[indices[c]]) ?? '').trim();
  const vazia = (l) => ['vencimento', 'loja', 'valor'].every((c) => !(c in indices) || !pegar(l, c));

  let ultima = indiceCabecalho; // 0-based; sem nenhuma data, entra logo apos o cabecalho
  linhas.forEach((l, i) => {
    if (i <= indiceCabecalho) return;
    const d = parsearData(pegar(l, 'vencimento'));
    if (d && d <= dataIso) ultima = i;
  });

  const alvo = ultima + 1; // 0-based da linha onde a nova deve ficar
  return { linha: alvo + 1, inserir: !(alvo < linhas.length && vazia(linhas[alvo])) };
}

export function parsearAba(aba, linhas, planilha = '') {
  const avisos = [];
  const registros = [];

  const { indiceCabecalho, indices, erro } = acharCabecalho(linhas);
  if (erro) return { registros, avisos: [`aba "${aba}": ${erro}`] };

  const pegar = (linha, col) => (col in indices ? linha[indices[col]] : undefined);
  const temSituacao = 'situacao' in indices;

  linhas.slice(indiceCabecalho + 1).forEach((linha, i) => {
    const numeroLinha = i + indiceCabecalho + 2; // +1 pelo cabecalho, +1 porque planilha conta de 1
    const onde = `aba "${aba}" linha ${numeroLinha}`;

    // Linha sem nenhum dado util. Checa as colunas que importam em vez da linha
    // inteira: sobra de formula (#VALUE! na coluna Mes) deixa a linha "nao
    // vazia" e geraria um aviso por linha ate o fim da planilha.
    const semDados = ['vencimento', 'loja', 'valor'].every((c) => !String(pegar(linha, c) ?? '').trim());
    if (!linha || semDados) return;

    // Sem coluna "situacao" na planilha (ex.: nota fiscal, sempre paga): nao
    // tem o que validar, toda linha e uma compra ja concluida.
    // Com a coluna: vem antes de data/valor de proposito, pois linha de
    // totalizador nao precisa ter vencimento legivel, e nao deve virar aviso.
    const status = temSituacao ? parsearSituacao(pegar(linha, 'situacao')) : 'pago';
    if (status === 'ignorar') return;
    if (!status) return avisos.push(`${onde}: situacao "${pegar(linha, 'situacao') ?? ''}" desconhecida`);

    const data = parsearData(pegar(linha, 'vencimento'));
    if (!data) return avisos.push(`${onde}: vencimento ilegivel`);

    const valor = parsearValor(pegar(linha, 'valor'));
    if (valor === null) return avisos.push(`${onde}: valor ilegivel`);

    const beneficiario = String(pegar(linha, 'loja') ?? '').trim();
    const parcela = String(pegar(linha, 'quantitativo') ?? '').trim() || null;
    const descricao = String(pegar(linha, 'observacao') ?? '').trim() || beneficiario;

    const origem_chave = chaveDoRegistro({ planilha, data, beneficiario, parcela, descricao });

    registros.push({
      origem_chave,
      data, beneficiario, valor, status, parcela, descricao,
      // onde a linha mora na planilha, para escrever a situacao de volta
      aba, linha: numeroLinha, colSituacao: temSituacao ? indices.situacao : null
    });
  });

  return { registros, avisos };
}

/** Junta todas as abas de ano, reportando chave repetida em vez de perder linha calada. */
export function parsearPlanilha(abas, planilha = '') {
  const registros = [];
  const avisos = [];
  const vistos = new Map();

  for (const { titulo, linhas } of abas) {
    const r = parsearAba(titulo, linhas || [], planilha);
    avisos.push(...r.avisos);
    for (const reg of r.registros) {
      if (vistos.has(reg.origem_chave)) {
        avisos.push(`chave repetida ignorada (${vistos.get(reg.origem_chave)} ja usou): ${reg.origem_chave}`);
        continue;
      }
      vistos.set(reg.origem_chave, titulo);
      registros.push(reg);
    }
  }
  return { registros, avisos };
}

// Campos que a planilha conhece e portanto sobrescreve. Categoria, perfil,
// forma_pagamento e imagem sao do app: gravados so no INSERT e nunca mais
// tocados, senao a sync apagaria a categorizacao feita a mao.
const ESPELHADOS = ['data', 'beneficiario', 'valor', 'status', 'parcela', 'descricao'];

// ── deteccao de quase-duplicata ────────────────────────────────────────────
// Casamento exato so pega o caso facil. Uma linha com R$ 1.208,90 contra
// 1.208,91, ou "Jacar Pneus" contra "Jacare Pneus", viraria despesa nova e
// duplicaria a conta. Aqui a heuristica levanta candidatos para o usuario
// confirmar — nunca adota sozinha.

const DIAS_TOLERANCIA = 3;
const TOLERANCIA_VALOR = 0.02; // 2%

const diasEntre = (a, b) =>
  Math.abs(new Date(a + 'T00:00:00Z') - new Date(b + 'T00:00:00Z')) / 86400000;

/** Similaridade 0..1 por bigramas (Dice). Barato e bom para nome de loja. */
export function similaridade(a, b) {
  const x = normalizar(a);
  const y = normalizar(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  if (x.length < 2 || y.length < 2) return x === y ? 1 : 0;

  const bigramas = (s) => {
    const m = new Map();
    for (let i = 0; i < s.length - 1; i++) {
      const g = s.slice(i, i + 2);
      m.set(g, (m.get(g) || 0) + 1);
    }
    return m;
  };
  const bx = bigramas(x);
  const by = bigramas(y);
  let comuns = 0;
  for (const [g, n] of bx) comuns += Math.min(n, by.get(g) || 0);
  return (2 * comuns) / (x.length - 1 + y.length - 1);
}

/**
 * Para cada linha nova, procura despesa existente parecida.
 * `confianca: 'alta'` = provavelmente a mesma conta, so um campo destoa.
 * `confianca: 'baixa'` = ambiguo, vale mandar para a IA julgar.
 */
export function acharSuspeitas(novas, candidatos) {
  const suspeitas = [];

  for (const nova of novas) {
    for (const c of candidatos) {
      if (!c.data || !nova.data) continue;
      const dias = diasEntre(c.data, nova.data);
      if (dias > DIAS_TOLERANCIA) continue;

      const base = Math.max(Math.abs(Number(c.valor) || 0), Math.abs(nova.valor) || 0) || 1;
      const difValor = Math.abs((Number(c.valor) || 0) - nova.valor) / base;
      const sim = similaridade(c.beneficiario, nova.beneficiario);

      // precisa ser parecido no nome E no valor; senao e so coincidencia de data
      if (sim < 0.6 || difValor > TOLERANCIA_VALOR) continue;

      const exata = dias === 0 && sim === 1 && difValor === 0;
      if (exata) continue; // isso o casamento normal ja resolveu

      const motivos = [];
      if (dias > 0) motivos.push(`vencimento difere em ${dias} dia(s)`);
      if (difValor > 0) motivos.push(`valor difere ${(difValor * 100).toFixed(1)}%`);
      if (sim < 1) motivos.push(`loja escrita diferente (${(sim * 100).toFixed(0)}% parecida)`);

      suspeitas.push({
        nova,
        existente: { id: c.id, data: c.data, beneficiario: c.beneficiario, valor: c.valor, descricao: c.descricao },
        motivos,
        // um campo destoando pouco e quase certo; nome muito diferente e duvida
        confianca: sim >= 0.85 && difValor <= 0.005 ? 'alta' : 'baixa'
      });
    }
  }

  return suspeitas;
}

/**
 * Varre o que JA esta no banco procurando pares duplicados. A `acharSuspeitas`
 * so olha linha-da-planilha contra despesa-do-app e roda antes de aplicar; esta
 * limpa o que ja entrou.
 *
 * Diferente da outra em dois pontos: compara todo mundo com todo mundo (par
 * unico, sem (a,b) e (b,a)) e inclui o par exatamente igual — ali duplicata e
 * certeza, nao suspeita.
 */
export function acharDuplicatasInternas(despesas) {
  const pares = [];

  for (let i = 0; i < despesas.length; i++) {
    for (let j = i + 1; j < despesas.length; j++) {
      const a = despesas[i];
      const b = despesas[j];
      if (!a.data || !b.data) continue;

      const dias = diasEntre(a.data, b.data);
      if (dias > DIAS_TOLERANCIA) continue;

      const base = Math.max(Math.abs(Number(a.valor) || 0), Math.abs(Number(b.valor) || 0)) || 1;
      const difValor = Math.abs((Number(a.valor) || 0) - (Number(b.valor) || 0)) / base;
      const sim = similaridade(a.beneficiario, b.beneficiario);
      if (sim < 0.6 || difValor > TOLERANCIA_VALOR) continue;

      // Parcelas diferentes da mesma compra nao sao duplicata: 1/3 e 2/3 sao
      // dois boletos de verdade, mesmo com valor identico.
      if (a.parcela && b.parcela && a.parcela !== b.parcela) continue;

      const motivos = [];
      if (dias > 0) motivos.push(`vencimento difere em ${dias} dia(s)`);
      if (difValor > 0) motivos.push(`valor difere ${(difValor * 100).toFixed(1)}%`);
      if (sim < 1) motivos.push(`loja escrita diferente (${(sim * 100).toFixed(0)}% parecida)`);
      if (!motivos.length) motivos.push('data, loja e valor identicos');

      const exata = dias === 0 && sim === 1 && difValor === 0;
      pares.push({
        a, b, motivos,
        confianca: exata || (sim >= 0.85 && difValor <= 0.005) ? 'alta' : 'baixa'
      });
    }
  }

  return pares;
}

function mudou(existente, registro) {
  return ESPELHADOS.some((campo) => {
    const a = existente[campo] ?? null;
    const b = registro[campo] ?? null;
    return campo === 'valor' ? Number(a) !== Number(b) : String(a ?? '') !== String(b ?? '');
  });
}

/**
 * Compara UMA planilha com o que esta no banco.
 * `existentes` = todas as despesas. `planilha` = id da fonte sendo sincronizada.
 *
 * A remocao e escopada por planilha: linha de outra fonte nunca entra em
 * `removidas`, senao sincronizar a planilha A apagaria tudo que veio da B.
 */
export function calcularDiff(registros, existentes, planilha = '') {
  const porChave = new Map();
  const adotaveis = [];
  for (const d of existentes) {
    // Linha desta planilha: candidata a update ou remocao.
    if (d.origem === 'sheets' && d.origem_chave && d.origem_planilha === planilha) {
      porChave.set(d.origem_chave, d);
      continue;
    }
    // Linha de OUTRA planilha: nao e minha, nao mexo.
    if (d.origem === 'sheets' && d.origem_planilha && d.origem_planilha !== planilha) continue;
    // Sobra: manual, ou importada antes de existir origem_planilha. A legada
    // entra como adotavel para ser re-chaveada, nunca removida — apagar aqui
    // seria perder importacao antiga na primeira sync multi-planilha.
    adotaveis.push(d);
  }
  const manuais = adotaveis;

  const novas = [];
  const atualizadas = [];
  const adotadas = [];
  const inalteradas = [];
  const usadas = new Set();

  for (const reg of registros) {
    const jaImportada = porChave.get(reg.origem_chave);
    if (jaImportada) {
      usadas.add(reg.origem_chave);
      (mudou(jaImportada, reg) ? atualizadas : inalteradas).push({ ...reg, id: jaImportada.id });
      continue;
    }

    // Adocao: casa com linha digitada a mao. Chave inclui o valor de proposito
    // — e heuristica de uma vez so, e o valor e o que da confianca no casamento.
    const idx = manuais.findIndex(
      (d) => d.data === reg.data &&
             normalizar(d.beneficiario) === normalizar(reg.beneficiario) &&
             Number(d.valor) === Number(reg.valor)
    );
    if (idx !== -1) {
      const [adotada] = manuais.splice(idx, 1);
      adotadas.push({ ...reg, id: adotada.id });
    } else {
      novas.push(reg);
    }
  }

  // Removidas: veio da planilha antes, sumiu dela agora. Como a sync le todas as
  // abas, o conjunto lido e a planilha inteira e a comparacao e global.
  const removidas = [...porChave.values()].filter((d) => !usadas.has(d.origem_chave));

  // `manuais` aqui ja perdeu as adotadas (splice acima), entao sao as despesas
  // que voce digitou e nenhuma linha da planilha reivindicou — exatamente onde
  // mora o risco de duplicata.
  const suspeitas = acharSuspeitas(novas, manuais);

  return { novas, atualizadas, adotadas, removidas, inalteradas, suspeitas };
}

export { PADROES, ESPELHADOS };
