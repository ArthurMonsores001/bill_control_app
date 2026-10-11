/* ============================ storage keys ============================ */

export const STORAGE_KEY = 'comprovantes-docs-v1';
export const CATS_KEY = 'comprovantes-cats-v1';
export const IDB_NOME = 'comprovantes-imagens-v1';

/* ============================ cores ============================ */

export const COR = {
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

export const PALETA_CATS = ['#9333EA', '#C2410C', '#0E7490', '#BE185D', '#7C3AED', '#A16207'];

/* Rampa cinza dos graficos, do mais claro ao mais escuro. Resolve pelos tokens
   --chart-*, entao acompanha o tema sozinha. Indexada por posicao: as series
   ja chegam ordenadas por valor, entao a fatia maior fica mais clara. */
export const CINZA_GRAFICO = [
  'var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)'
];

export const COR_PERFIL = {
  empresa: '#0E7490',
  pessoal: '#7C3AED',
  casa: '#C2410C'
};

/* ============================ mapeamentos ============================ */

export const FORMAS = {
  pix: 'PIX',
  cartao: 'Cartão',
  boleto: 'Boleto',
  debito: 'Débito',
  dinheiro: 'Dinheiro',
  desconhecido: 'Não identificado'
};

export const CATEGORIAS = {
  mensal: 'Mensal',
  pontual: 'Pontual',
  imposto: 'Imposto'
};

export const TIPOS_DOC = {
  boleto: 'Boleto',
  comprovante: 'Comprovante',
  conta: 'Conta',
  nota_fiscal: 'Nota fiscal',
  outro: 'Outro'
};

export const PERFIS = {
  empresa: 'Empresa',
  pessoal: 'Pessoal',
  casa: 'Contas Mensais da Casa'
};

export const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

export const TIPOS_ACEITOS = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif'];

/* ============================ limites e tamanhos ============================ */

export const TAMANHO_MAX_IMG_PX = 1200;
export const QUALIDADE_JPEG = 0.8;
export const MAX_LINHAS_PLANILHA = 120;

export const LIMITE_PDF_MB = 9;
export const LIMITE_IMAGEM_MB = 4.5;
export const LIMITE_PLANILHA_MB = 2;

export const TIMEOUT_CONFIRMACAO_MS = 3500;
export const TIMEOUT_TOAST_MS = 2600;

/* ============================ helpers ============================ */

export const ehPlanilha = (file) => {
  const nome = ((file && file.name) || '').toLowerCase();
  return nome.endsWith('.csv') || nome.endsWith('.xlsx') || nome.endsWith('.xls');
};

const ABAS_PADRAO = [
  { id: 'dashboard', rotulo: 'Dashboard' },
  { id: 'adicionar', rotulo: 'Adicionar' },
  { id: 'chat', rotulo: 'Chat' },
  { id: 'despesas', rotulo: 'Despesas' }
];

export default ABAS_PADRAO;