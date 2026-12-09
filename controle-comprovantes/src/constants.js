/* ============================ storage keys ============================ */

export const STORAGE_KEY = 'comprovantes-docs-v1';
export const CATS_KEY = 'comprovantes-cats-v1';
export const IDB_NOME = 'comprovantes-imagens-v1';

/* ============================ cores ============================ */

/* Resolvem pelos tokens --c-* de app.css, entao acompanham o tema claro/escuro.
   PALETA_CATS abaixo continua hex porque e gravado no banco por categoria. */
export const COR = {
  pix: 'var(--c-pix)',
  cartao: 'var(--c-cartao)',
  boleto: 'var(--c-boleto)',
  debito: 'var(--c-debito)',
  dinheiro: 'var(--c-dinheiro)',
  desconhecido: 'var(--c-desconhecido)',
  mensal: 'var(--c-mensal)',
  pontual: 'var(--c-pontual)',
  imposto: 'var(--c-imposto)'
};

export const PALETA_CATS = ['#9333EA', '#C2410C', '#0E7490', '#BE185D', '#7C3AED', '#A16207'];

/* Rampa cinza dos graficos, do mais claro ao mais escuro. Resolve pelos tokens
   --chart-*, entao acompanha o tema sozinha. Indexada por posicao: as series
   ja chegam ordenadas por valor, entao a fatia maior fica mais clara. */
export const CINZA_GRAFICO = [
  'var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)'
];

export const COR_PERFIL = {
  empresa: 'var(--c-empresa)',
  pessoal: 'var(--c-pessoal)',
  casa: 'var(--c-casa)'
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

// anexo salvo junto da despesa
export const TAMANHO_MAX_IMG_PX = 1200;
export const QUALIDADE_JPEG = 0.8;
// imagem enviada para a IA: maior, para o texto do boleto continuar legivel.
// Ainda fica bem abaixo do limite de corpo das funcoes da Vercel (~4,5 MB).
export const TAMANHO_ANALISE_PX = 1600;
export const QUALIDADE_ANALISE = 0.85;
export const MAX_LINHAS_PLANILHA = 120;

// limites do arquivo original; o que sobe para o servidor ja vai comprimido
export const LIMITE_PDF_MB = 9;
export const LIMITE_IMAGEM_MB = 20;
export const LIMITE_PLANILHA_MB = 2;

export const TIMEOUT_CONFIRMACAO_MS = 3500;
export const TIMEOUT_TOAST_MS = 2600;

/* ============================ helpers ============================ */

export const ehPlanilha = (file) => {
  const nome = ((file && file.name) || '').toLowerCase();
  return nome.endsWith('.csv') || nome.endsWith('.xlsx') || nome.endsWith('.xls');
};
