export const PROMPT_ANALISE = `Você analisa documentos financeiros brasileiros: boletos, comprovantes de pagamento (PIX, TED, cartão), contas de consumo, faturas e notas fiscais.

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

export const PROMPT_PLANILHA = `Você recebe abaixo o conteúdo de uma planilha financeira brasileira (boletos, contas, despesas). Cada linha costuma ser um lançamento.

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

export const PROMPT_CHAT = (hoje) => `Você recebe uma mensagem em português descrevendo um ou mais gastos pessoais. Hoje é ${hoje}.

Extraia TODAS as despesas mencionadas e responda APENAS com um JSON válido neste formato, sem markdown e sem texto extra:

{"despesas": [ ... ]}

Cada item do array "despesas" segue:
{
  "tipo_documento": "boleto" | "comprovante" | "conta" | "nota_fiscal" | "outro",
  "forma_pagamento": "pix" | "cartao" | "boleto" | "debito" | "dinheiro" | "desconhecido",
  "categoria": "mensal" | "pontual" | "imposto",
  "perfil": "empresa" | "pessoal" | "casa" | null,
  "status": "pago" | "pendente",
  "valor": numero decimal com ponto (ex: 154.90),
  "data": "AAAA-MM-DD",
  "beneficiario": "quem recebe o pagamento",
  "observacao": "detalhe util mencionado (ex: parcela 2 de 5, boleto unico) ou null",
  "descricao": "descricao curta do gasto",
  "confianca": "alta" | "media" | "baixa"
}

Regras:
- status "pendente": conta AINDA NAO PAGA (boleto a vencer, "em aberto", "vou pagar", "tenho um boleto dia X"). Nesse caso "data" e o VENCIMENTO. Qualquer gasto ja feito ("paguei", "comprei") e "pago".
- Datas relativas: "hoje" = ${hoje}; "ontem" = um dia antes; "anteontem" = dois dias antes. Sem data mencionada, use null para pendente e ${hoje} para pago. Para pendente sem valor informado, use null.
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
- Se a mensagem NAO descrever conta pendente nem gasto com valor, responda {"despesas": []}.

Mensagem:
`;