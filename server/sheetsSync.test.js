import { describe, it, expect } from 'vitest';
import {
  normalizar, parsearData, parsearValor, parsearSituacao,
  chaveNatural, chaveDoTexto, parsearAba, parsearPlanilha, calcularDiff,
  similaridade, acharSuspeitas, acharDuplicatasInternas,
  acharCabecalho, acharPosicaoInsercao, chaveDoRegistro, dataParaBr
} from './sheetsSync.js';

const CAB = ['Mes', 'Vencimento', 'Loja', 'Valor', 'Quantitativo', 'Situação', 'Observação'];
const linha = (venc, loja, valor, qtd, sit, obs) => ['maio', venc, loja, valor, qtd, sit, obs];

describe('parsearData', () => {
  it('converte DD/MM/AAAA para ISO', () => {
    expect(parsearData('06/05/2026')).toBe('2026-05-06');
    expect(parsearData('6/5/2026')).toBe('2026-05-06');
  });

  it('rejeita data inexistente sem estourar', () => {
    expect(parsearData('31/02/2026')).toBeNull();
    expect(parsearData('00/01/2026')).toBeNull();
    expect(parsearData('06/13/2026')).toBeNull();
  });

  it('rejeita lixo e vazio', () => {
    expect(parsearData('em breve')).toBeNull();
    expect(parsearData('')).toBeNull();
    expect(parsearData(undefined)).toBeNull();
  });
});

describe('parsearValor', () => {
  it('entende formato BR com milhar e centavos', () => {
    expect(parsearValor('R$ 1.234,56')).toBe(1234.56);
    expect(parsearValor('R$ 427,00')).toBe(427);
    expect(parsearValor('1.000.000,01')).toBe(1000000.01);
  });

  it('devolve null quando nao ha numero', () => {
    expect(parsearValor('')).toBeNull();
    expect(parsearValor('a combinar')).toBeNull();
  });
});

describe('parsearSituacao', () => {
  it('mapeia os dois valores da planilha', () => {
    expect(parsearSituacao('Pago!')).toBe('pago');
    expect(parsearSituacao('Aberto!')).toBe('pendente');
  });

  it('tolera variacao de caixa e pontuacao', () => {
    expect(parsearSituacao('PAGO')).toBe('pago');
    expect(parsearSituacao(' aberto ')).toBe('pendente');
  });

  it('nunca chuta: situacao desconhecida vira null', () => {
    expect(parsearSituacao('Parcial')).toBeNull();
    expect(parsearSituacao('')).toBeNull();
  });
});

describe('chaveNatural', () => {
  it('ignora o valor, para que correcao de valor seja UPDATE e nao recriacao', () => {
    const a = chaveNatural({ data: '2026-05-06', beneficiario: 'Autopecas', parcela: '1/3' });
    const b = chaveNatural({ data: '2026-05-06', beneficiario: 'Autopecas', parcela: '1/3' });
    expect(a).toBe(b);
  });

  it('normaliza caixa e acento da loja', () => {
    expect(chaveNatural({ data: '2026-05-06', beneficiario: 'SARTI MOLAS', parcela: null }))
      .toBe(chaveNatural({ data: '2026-05-06', beneficiario: 'sarti molas', parcela: null }));
  });

  it('parcela diferente gera chave diferente', () => {
    const p1 = chaveNatural({ data: '2026-05-06', beneficiario: 'Autopecas', parcela: '1/3' });
    const p2 = chaveNatural({ data: '2026-05-06', beneficiario: 'Autopecas', parcela: '2/3' });
    expect(p1).not.toBe(p2);
  });
});

describe('parsearAba', () => {
  it('le uma linha completa', () => {
    const { registros, avisos } = parsearAba('2026', [
      CAB, linha('06/05/2026', 'Autopecas', 'R$ 427,00', '1/3', 'Pago!', 'Boleto Peca Motor')
    ]);
    expect(avisos).toEqual([]);
    expect(registros[0]).toMatchObject({
      data: '2026-05-06', beneficiario: 'Autopecas', valor: 427,
      status: 'pago', parcela: '1/3', descricao: 'Boleto Peca Motor'
    });
  });

  it('trata Quantitativo vazio como nao parcelado', () => {
    const { registros } = parsearAba('2026', [
      CAB, linha('06/05/2026', 'Autopecas', 'R$ 427,00', '', 'Aberto!', 'Boleto')
    ]);
    expect(registros[0].parcela).toBeNull();
    expect(registros[0].status).toBe('pendente');
  });

  it('pula linha com situacao desconhecida em vez de assumir pendente', () => {
    const { registros, avisos } = parsearAba('2026', [
      CAB, linha('06/05/2026', 'Autopecas', 'R$ 427,00', '', 'Parcial', 'Boleto')
    ]);
    expect(registros).toEqual([]);
    expect(avisos[0]).toMatch(/situacao .*desconhecida/);
  });

  it('reporta o numero da linha da planilha no aviso', () => {
    const { avisos } = parsearAba('2026', [
      CAB,
      linha('06/05/2026', 'Autopecas', 'R$ 427,00', '', 'Pago!', 'ok'),
      linha('xx', 'Autopecas', 'R$ 1,00', '', 'Pago!', 'ruim')
    ]);
    expect(avisos[0]).toContain('linha 3');
  });

  it('ignora linhas totalmente vazias', () => {
    const { registros, avisos } = parsearAba('2026', [CAB, ['', '', '', '', '', '', ''], []]);
    expect(registros).toEqual([]);
    expect(avisos).toEqual([]);
  });

  it('ignora sobra de formula sem gerar aviso por linha', () => {
    // planilha real tem #VALUE! na coluna Mes por dezenas de linhas apos os
    // dados; sem isso cada uma virava um aviso de "vencimento ilegivel"
    const lixo = ['#VALUE!', '', '', '', '', '', ''];
    const { registros, avisos } = parsearAba('Página1', [CAB, lixo, lixo, lixo]);
    expect(registros).toEqual([]);
    expect(avisos).toEqual([]);
  });

  it('aceita Aberto com e sem exclamacao na mesma aba', () => {
    const { registros, avisos } = parsearAba('Página1', [
      CAB,
      linha('14/08/2026', 'Jacar Pneus', 'R$ 1.208,91', '1/3', 'Aberto', 'Pneus'),
      linha('15/08/2026', 'Sarti Molas', 'R$ 1.221,25', '3/4', 'Aberto!', 'Boleto Sensor')
    ]);
    expect(avisos).toEqual([]);
    expect(registros.map((r) => r.status)).toEqual(['pendente', 'pendente']);
  });

  it('usa a loja como descricao quando Observacao esta vazia', () => {
    const { registros } = parsearAba('Página1', [
      CAB, linha('15/09/2026', 'Sarti Molas', 'R$ 1.221,25', '4/4', 'Aberto!', '')
    ]);
    expect(registros[0].descricao).toBe('Sarti Molas');
  });

  it('reclama de aba sem as colunas esperadas', () => {
    const { avisos } = parsearAba('Resumo', [['Foo', 'Bar']]);
    expect(avisos[0]).toMatch(/faltam colunas/);
  });
});

describe('parsearPlanilha', () => {
  it('junta varias abas de ano', () => {
    const { registros } = parsearPlanilha([
      { titulo: '2025', linhas: [CAB, linha('06/05/2025', 'Autopecas', 'R$ 10,00', '', 'Pago!', 'a')] },
      { titulo: '2026', linhas: [CAB, linha('06/05/2026', 'Autopecas', 'R$ 20,00', '', 'Aberto!', 'b')] }
    ]);
    expect(registros).toHaveLength(2);
  });

  it('reporta chave repetida em vez de perder a linha calado', () => {
    const dup = linha('06/05/2026', 'Autopecas', 'R$ 10,00', '', 'Pago!', 'x');
    const { registros, avisos } = parsearPlanilha([{ titulo: '2026', linhas: [CAB, dup, dup] }]);
    expect(registros).toHaveLength(1);
    expect(avisos[0]).toMatch(/chave repetida/);
  });
});

describe('calcularDiff', () => {
  const reg = {
    origem_chave: '2026-05-06|autopecas|1/3', data: '2026-05-06', beneficiario: 'Autopecas',
    valor: 427, status: 'pendente', parcela: '1/3', descricao: 'Boleto Peca Motor'
  };

  it('linha inedita vira nova', () => {
    const d = calcularDiff([reg], []);
    expect(d.novas).toHaveLength(1);
    expect(d.adotadas).toEqual([]);
  });

  it('adota despesa digitada a mao em vez de duplicar', () => {
    const manual = {
      id: 'abc', origem: 'manual', data: '2026-05-06',
      beneficiario: 'autopecas', valor: 427
    };
    const d = calcularDiff([reg], [manual]);
    expect(d.novas).toEqual([]);
    expect(d.adotadas).toHaveLength(1);
    expect(d.adotadas[0].id).toBe('abc');
  });

  it('adota cada linha uma vez so quando ha duas manuais iguais', () => {
    const manual = (id) => ({ id, origem: 'manual', data: '2026-05-06', beneficiario: 'Autopecas', valor: 427 });
    const outra = { ...reg, origem_chave: '2026-05-06|autopecas|2/3', parcela: '2/3' };
    const d = calcularDiff([reg, outra], [manual('a'), manual('b')]);
    expect(d.adotadas.map((x) => x.id).sort()).toEqual(['a', 'b']);
  });

  it('status virando pago conta como atualizada', () => {
    const existente = { id: 'x', origem: 'sheets', origem_planilha: 'P1', origem_chave: reg.origem_chave, ...reg, status: 'pendente' };
    const d = calcularDiff([{ ...reg, status: 'pago' }], [existente], 'P1');
    expect(d.atualizadas).toHaveLength(1);
    expect(d.atualizadas[0].id).toBe('x');
  });

  it('linha identica nao gera escrita', () => {
    const existente = { id: 'x', origem: 'sheets', origem_planilha: 'P1', ...reg };
    const d = calcularDiff([reg], [existente], 'P1');
    expect(d.inalteradas).toHaveLength(1);
    expect(d.atualizadas).toEqual([]);
  });

  it('linha que sumiu da planilha vira removida', () => {
    const existente = { id: 'x', origem: 'sheets', origem_planilha: 'P1', ...reg };
    const d = calcularDiff([], [existente], 'P1');
    expect(d.removidas.map((r) => r.id)).toEqual(['x']);
  });

  it('nao remove despesa manual que nunca esteve na planilha', () => {
    const manual = { id: 'm', origem: 'manual', data: '2020-01-01', beneficiario: 'Outra', valor: 9 };
    const d = calcularDiff([], [manual]);
    expect(d.removidas).toEqual([]);
  });

  it('mudanca so em campo do app nao conta como atualizacao', () => {
    // categoria e perfil sao do app: a planilha nao os conhece e a sync nao os toca
    const existente = { id: 'x', origem: 'sheets', origem_planilha: 'P1', ...reg, categoria: 'imposto', perfil: 'pessoal' };
    const d = calcularDiff([reg], [existente], 'P1');
    expect(d.atualizadas).toEqual([]);
    expect(d.inalteradas).toHaveLength(1);
  });
});

describe('similaridade', () => {
  it('identicos dao 1, nada a ver da perto de 0', () => {
    expect(similaridade('Autopecas', 'Autopecas')).toBe(1);
    expect(similaridade('Autopecas', 'autopecas')).toBe(1); // normaliza caixa
    expect(similaridade('Autopecas', 'Oficina Sul')).toBeLessThan(0.3);
  });

  it('pega variacao de grafia da mesma loja', () => {
    expect(similaridade('Jacar Pneus', 'Jacare Pneus')).toBeGreaterThan(0.8);
    expect(similaridade('Sarti Molas', 'SARTI MOLAS LTDA')).toBeGreaterThan(0.6);
  });
});

describe('acharSuspeitas', () => {
  const nova = (over = {}) => ({
    data: '2026-08-14', beneficiario: 'Jacar Pneus', valor: 1208.91,
    descricao: 'Pneus', ...over
  });
  const existente = (over = {}) => ({
    id: 'x', data: '2026-08-14', beneficiario: 'Jacar Pneus', valor: 1208.91, ...over
  });

  it('nao acusa quando nao ha nada parecido', () => {
    expect(acharSuspeitas([nova()], [existente({ beneficiario: 'Oficina Sul', valor: 10 })])).toEqual([]);
  });

  it('acusa centavos de diferenca', () => {
    const s = acharSuspeitas([nova()], [existente({ valor: 1208.90 })]);
    expect(s).toHaveLength(1);
    expect(s[0].confianca).toBe('alta');
    expect(s[0].motivos.join(' ')).toMatch(/valor difere/);
  });

  it('acusa vencimento deslocado em poucos dias', () => {
    const s = acharSuspeitas([nova()], [existente({ data: '2026-08-15' })]);
    expect(s).toHaveLength(1);
    expect(s[0].motivos.join(' ')).toMatch(/vencimento difere em 1/);
  });

  it('marca grafia bem diferente como baixa confianca (caso pra IA)', () => {
    const s = acharSuspeitas([nova()], [existente({ beneficiario: 'Jacare Pneus Ltda ME' })]);
    expect(s).toHaveLength(1);
    expect(s[0].confianca).toBe('baixa');
  });

  it('ignora quando so a data coincide', () => {
    // mesma data, loja e valor totalmente diferentes: coincidencia, nao duplicata
    expect(acharSuspeitas([nova()], [existente({ beneficiario: 'Autopecas', valor: 427 })])).toEqual([]);
  });

  it('ignora diferenca de data maior que a tolerancia', () => {
    expect(acharSuspeitas([nova()], [existente({ data: '2026-09-14' })])).toEqual([]);
  });

  it('nao repete o que o casamento exato ja resolveu', () => {
    expect(acharSuspeitas([nova()], [existente()])).toEqual([]);
  });
});

describe('calcularDiff + suspeitas', () => {
  it('so olha manuais que nenhuma linha reivindicou', () => {
    const reg = {
      origem_chave: '2026-08-14|jacar pneus|1/3', data: '2026-08-14',
      beneficiario: 'Jacar Pneus', valor: 1208.91, status: 'pendente',
      parcela: '1/3', descricao: 'Pneus'
    };
    // manual com centavo a menos: nao casa exato, vira nova, e deve virar suspeita
    const manual = { id: 'm', origem: 'manual', data: '2026-08-14', beneficiario: 'Jacar Pneus', valor: 1208.90 };
    const d = calcularDiff([reg], [manual]);
    expect(d.novas).toHaveLength(1);
    expect(d.suspeitas).toHaveLength(1);
    expect(d.suspeitas[0].existente.id).toBe('m');
  });
});

describe('acharDuplicatasInternas', () => {
  const d = (id, over = {}) => ({
    id, data: '2026-05-06', beneficiario: 'Autopecas', valor: 427,
    descricao: 'Boleto', parcela: null, origem: 'manual', ...over
  });

  it('acha par identico (o que a varredura antes de aplicar nao pegava)', () => {
    const pares = acharDuplicatasInternas([d('a'), d('b', { origem: 'sheets' })]);
    expect(pares).toHaveLength(1);
    expect(pares[0].confianca).toBe('alta');
    expect(pares[0].motivos[0]).toMatch(/identicos/);
  });

  it('gera cada par uma vez so, sem (a,b) e (b,a)', () => {
    expect(acharDuplicatasInternas([d('a'), d('b'), d('c')])).toHaveLength(3); // ab, ac, bc
  });

  it('nao acusa parcelas diferentes da mesma compra', () => {
    // 1/3 e 2/3 sao dois boletos de verdade, mesmo com valor igual
    const pares = acharDuplicatasInternas([
      d('a', { parcela: '1/3' }),
      d('b', { parcela: '2/3', data: '2026-05-07' })
    ]);
    expect(pares).toEqual([]);
  });

  it('acusa quando so um dos lados tem parcela', () => {
    const pares = acharDuplicatasInternas([d('a', { parcela: '1/3' }), d('b')]);
    expect(pares).toHaveLength(1);
  });

  it('ignora despesas sem relacao', () => {
    expect(acharDuplicatasInternas([
      d('a'), d('b', { beneficiario: 'Oficina Sul', valor: 99 })
    ])).toEqual([]);
  });

  it('pega o caso real: 3 dias e descricoes trocadas', () => {
    const pares = acharDuplicatasInternas([
      d('manual', { data: '2026-05-03', descricao: 'Boleto Sensor Temperatura + Tubos' }),
      d('sheets', { data: '2026-05-06', descricao: 'Boleto Peca Motor', origem: 'sheets', parcela: '1/3' })
    ]);
    expect(pares).toHaveLength(1);
    expect(pares[0].motivos.join(' ')).toMatch(/vencimento difere em 3/);
  });
});

describe('planilha com layout diferente', () => {
  // segunda planilha: coluna "Data" em vez de "Vencimento", Valor antes de Loja,
  // sem Quantitativo, e linhas de Totalizador
  const CAB2 = ['Mes', 'Data', 'Valor', 'Loja', 'Situação', 'Observação'];
  const l2 = (data, valor, loja, sit, obs) => ['maio', data, valor, loja, sit, obs];

  it('aceita "Data" como apelido de Vencimento', () => {
    const { registros, avisos } = parsearAba('Página1', [
      CAB2, l2('04/05/2026', 'R$ 427,00', 'Autopecas', 'Pago!', 'Peca Motor')
    ]);
    expect(avisos).toEqual([]);
    expect(registros[0]).toMatchObject({ data: '2026-05-04', beneficiario: 'Autopecas', valor: 427 });
  });

  it('nao depende da ordem das colunas', () => {
    const { registros } = parsearAba('x', [
      ['Observação', 'Situação', 'Loja', 'Valor', 'Data'],
      ['Pneus', 'Aberto', 'Jacar Pneus', 'R$ 1.208,91', '14/08/2026']
    ]);
    expect(registros[0]).toMatchObject({
      data: '2026-08-14', beneficiario: 'Jacar Pneus', valor: 1208.91,
      status: 'pendente', descricao: 'Pneus'
    });
  });

  it('pula Totalizador em silencio: e soma, nao conta', () => {
    const { registros, avisos } = parsearAba('Página1', [
      CAB2,
      l2('04/05/2026', 'R$ 13.023,50', 'Mão de obra e Peças', 'Totalizador', 'È so totalizador'),
      l2('06/05/2026', 'R$ 427,00', 'Autopecas', 'Pago!', 'Peca Motor')
    ]);
    expect(avisos).toEqual([]);
    expect(registros).toHaveLength(1);
    expect(registros[0].valor).toBe(427); // os 13 mil NAO entraram
  });

  it('sem Quantitativo a parcela fica nula', () => {
    const { registros } = parsearAba('x', [CAB2, l2('04/05/2026', 'R$ 10,00', 'Loja', 'Aberto!', '')]);
    expect(registros[0].parcela).toBeNull();
  });

  it('ainda reclama de situacao de verdade desconhecida', () => {
    const { avisos } = parsearAba('x', [CAB2, l2('04/05/2026', 'R$ 10,00', 'Loja', 'Parcial', '')]);
    expect(avisos[0]).toMatch(/desconhecida/);
  });
});

describe('chaveDoTexto', () => {
  it('pega o numero mais longo do texto', () => {
    expect(chaveDoTexto('NFC-e 123450000000000001 - Diesel S10')).toBe('123450000000000001');
  });

  it('ignora numeros curtos (litros, valores) e fica com o maior', () => {
    expect(chaveDoTexto('79 L por 4523456789012 - lote 12')).toBe('4523456789012');
  });

  it('null quando nao ha numero longo', () => {
    expect(chaveDoTexto('Boleto Peca Motor')).toBeNull();
    expect(chaveDoTexto('')).toBeNull();
  });
});

describe('duas notas no mesmo dia sem Loja/Quantitativo nao colidem', () => {
  const CAB3 = ['Data', 'Descrição (produto/quantidade)', 'Valor (R$)'];
  const l3 = (data, desc, valor) => [data, desc, valor];

  it('usa a chave da NFC-e embutida na descricao pra nao perder a segunda nota', () => {
    const { registros, avisos } = parsearAba('Gastos', [
      CAB3,
      l3('04/08/2026', 'Posto Exemplo - NFC-e 123450000000000001 - Diesel S10', 'R$ 1.152,92'),
      l3('04/08/2026', 'Posto Exemplo - NFC-e 123450000000000002 - Gasolina Comum', 'R$ 200,00')
    ]);
    expect(avisos).toEqual([]);
    expect(registros).toHaveLength(2);
    expect(registros[0].origem_chave).not.toBe(registros[1].origem_chave);
  });

  it('sem numero longo na descricao, cai de volta na chaveNatural (comportamento antigo)', () => {
    const { registros } = parsearAba('Gastos', [
      CAB3,
      l3('04/08/2026', 'Diesel', 'R$ 100,00')
    ]);
    expect(registros[0].origem_chave).toBe(chaveNatural({ planilha: '', data: '2026-08-04', beneficiario: '', parcela: null }));
  });
});

describe('planilha de nota fiscal (sem Loja/Situacao, com titulo acima do cabecalho)', () => {
  // formato real da planilha de combustivel: titulo, subtitulo, linha vazia,
  // so entao o cabecalho — e so tem Data/Descricao/Valor, sem Loja/Situacao
  const linhas = [
    ['Gastos - Posto Exemplo (posto@exemplo.com)'],
    ['Período: maio a agosto de 2026 — extraído das notas fiscais'],
    [],
    ['Data', 'Descrição (produto/quantidade)', 'Valor (R$)'],
    ['04/08/2026', 'Posto Exemplo - NFC-e 123450000000000001 - Diesel S10 (79,58 L)', 'R$ 1.152,92']
  ];

  it('acha o cabecalho mesmo com titulo/subtitulo/linha vazia acima', () => {
    const { registros, avisos } = parsearAba('Gastos', linhas);
    expect(avisos).toEqual([]);
    expect(registros).toHaveLength(1);
  });

  it('reconhece "Valor (R$)" e "Descrição (produto/quantidade)" com sufixo', () => {
    const { registros } = parsearAba('Gastos', linhas);
    expect(registros[0].valor).toBe(1152.92);
    expect(registros[0].descricao).toContain('Diesel S10');
  });

  it('sem coluna Situacao, toda linha vira paga sem aviso', () => {
    const { registros, avisos } = parsearAba('Gastos', linhas);
    expect(avisos).toEqual([]);
    expect(registros[0].status).toBe('pago');
  });

  it('sem coluna Loja, beneficiario fica vazio (descricao ja carrega a info)', () => {
    const { registros } = parsearAba('Gastos', linhas);
    expect(registros[0].beneficiario).toBe('');
  });

  it('reporta numero de linha real (contando as decorativas)', () => {
    const comErro = [...linhas, ['xx', 'ruim', 'nao e numero']];
    const { avisos } = parsearAba('Gastos', comErro);
    expect(avisos[0]).toContain('linha 6');
  });
});

describe('isolamento entre planilhas', () => {
  const reg = (over = {}) => ({
    origem_chave: 'P1|2026-05-06|autopecas|', data: '2026-05-06', beneficiario: 'Autopecas',
    valor: 427, status: 'pendente', parcela: null, descricao: 'Boleto', ...over
  });

  it('nao remove linha de outra planilha', () => {
    // sincronizando P1 com a planilha vazia; a linha da P2 nao pode sumir
    const daP2 = { id: 'b', origem: 'sheets', origem_planilha: 'P2', origem_chave: 'P2|x', data: '2026-05-06', beneficiario: 'Autopecas', valor: 427 };
    const d = calcularDiff([], [daP2], 'P1');
    expect(d.removidas).toEqual([]);
  });

  it('nao adota linha que ja pertence a outra planilha', () => {
    const daP2 = { id: 'b', origem: 'sheets', origem_planilha: 'P2', origem_chave: 'P2|x', data: '2026-05-06', beneficiario: 'Autopecas', valor: 427 };
    const d = calcularDiff([reg()], [daP2], 'P1');
    expect(d.adotadas).toEqual([]);
    expect(d.novas).toHaveLength(1);
  });

  it('linha legada (sem origem_planilha) e adotada, nunca removida', () => {
    // importada antes de existir multi-planilha: precisa ser re-chaveada
    const legada = { id: 'v', origem: 'sheets', origem_planilha: null, origem_chave: '2026-05-06|autopecas|', data: '2026-05-06', beneficiario: 'Autopecas', valor: 427 };
    const d = calcularDiff([reg()], [legada], 'P1');
    expect(d.removidas).toEqual([]);
    expect(d.adotadas).toHaveLength(1);
    expect(d.adotadas[0].id).toBe('v');
  });

  it('mesma loja/data/parcela em planilhas diferentes gera chaves diferentes', () => {
    const a = chaveNatural({ planilha: 'P1', data: '2026-05-06', beneficiario: 'Autopecas', parcela: '1/3' });
    const b = chaveNatural({ planilha: 'P2', data: '2026-05-06', beneficiario: 'Autopecas', parcela: '1/3' });
    expect(a).not.toBe(b);
  });
});

describe('dataParaBr', () => {
  it('ISO para DD/MM/AAAA', () => expect(dataParaBr('2026-11-04')).toBe('04/11/2026'));
});

describe('chaveDoRegistro', () => {
  it('bate com a chave que o parser calcula ao ler a linha de volta', () => {
    const { registros } = parsearAba('Página1', [CAB, linha('04/11/2026', 'Loja X', 'R$ 100,00', '1/3', 'Aberto!', 'Boleto')], 'p1');
    const chave = chaveDoRegistro({
      planilha: 'p1', data: '2026-11-04', beneficiario: 'Loja X', parcela: '1/3', descricao: 'Boleto'
    });
    expect(registros[0].origem_chave).toBe(chave);
  });
});

describe('acharPosicaoInsercao', () => {
  // layout do print: Mes e formula preenchida para baixo, deixa "#VALUE!" nas linhas livres
  const livre = ['#VALUE!'];
  const base = [
    CAB,
    linha('06/10/2026', 'Rio diesel', 'R$ 1,00', '', 'Aberto!', ''),
    linha('31/10/2026', 'Joacas', 'R$ 2,00', '', 'Aberto!', ''),
    linha('12/11/2026', 'Rio diesel', 'R$ 3,00', '', 'Aberto!', ''),
    linha('06/12/2026', 'Rio diesel', 'R$ 4,00', '', 'Aberto!', ''),
    livre, livre
  ];
  const { indices, indiceCabecalho } = acharCabecalho(base);

  it('entra entre duas datas, inserindo linha', () => {
    expect(acharPosicaoInsercao(base, indiceCabecalho, indices, '2026-11-04')).toEqual({ linha: 4, inserir: true });
  });

  it('data maior que todas usa a primeira linha livre, sem inserir', () => {
    expect(acharPosicaoInsercao(base, indiceCabecalho, indices, '2027-01-10')).toEqual({ linha: 6, inserir: false });
  });

  it('data igual a existente entra depois dela', () => {
    expect(acharPosicaoInsercao(base, indiceCabecalho, indices, '2026-10-31')).toEqual({ linha: 4, inserir: true });
  });

  it('data menor que todas entra logo apos o cabecalho', () => {
    expect(acharPosicaoInsercao(base, indiceCabecalho, indices, '2026-01-01')).toEqual({ linha: 2, inserir: true });
  });

  it('sem linha livre no fim, insere (anexa)', () => {
    const cheia = base.slice(0, 5);
    expect(acharPosicaoInsercao(cheia, indiceCabecalho, indices, '2027-01-10')).toEqual({ linha: 6, inserir: true });
  });
});
