// Julgamento por IA dos casos que a heuristica nao resolve sozinha.
// So recebe os candidatos de baixa confianca: a heuristica ja decidiu os obvios,
// de graca e de forma reproduzivel. A IA opina, o usuario decide — nada aqui
// escreve no banco.
const MODELO = 'openai/gpt-oss-120b';

const SISTEMA = `Voce compara contas a pagar de uma oficina mecanica.
Recebe pares: uma linha vinda de uma planilha e uma despesa ja cadastrada no sistema.
Decida se sao A MESMA conta (a planilha so escreveu diferente) ou contas DIFERENTES.

Considere: fornecedores brasileiros costumam aparecer com grafias variadas
("Jacar Pneus", "Jacare Pneus Ltda ME"). Boletos parcelados repetem valor em meses
diferentes — parcelas distintas sao contas DIFERENTES.

Responda APENAS JSON valido, sem markdown:
{"veredictos":[{"indice":0,"mesma":true,"confianca":"alta","motivo":"texto curto em portugues"}]}
"indice" e o indice do par recebido. "confianca" e "alta" ou "baixa".`;

/** Monta o par no minimo necessario: menos token, menos dado sensivel trafegado. */
const parEmTexto = (s, i) =>
  `[${i}] PLANILHA: ${s.nova.data} | ${s.nova.beneficiario} | R$ ${s.nova.valor} | ${s.nova.descricao || '-'} | parcela ${s.nova.parcela || 'nao'}
    SISTEMA: ${s.existente.data} | ${s.existente.beneficiario} | R$ ${s.existente.valor} | ${s.existente.descricao || '-'}
    heuristica notou: ${s.motivos.join('; ')}`;

export async function julgarSuspeitas(suspeitas) {
  if (!process.env.GROQ_API_KEY) throw Object.assign(new Error('GROQ_API_KEY nao configurada'), { status: 400 });
  if (!suspeitas.length) return [];

  const resp = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + process.env.GROQ_API_KEY
    },
    body: JSON.stringify({
      model: MODELO,
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: SISTEMA },
        { role: 'user', content: suspeitas.map(parEmTexto).join('\n\n') }
      ]
    })
  });

  if (!resp.ok) {
    const corpo = await resp.text().catch(() => '');
    throw Object.assign(new Error(`Groq respondeu ${resp.status}: ${corpo.slice(0, 200)}`), { status: 502 });
  }

  const dados = await resp.json();
  const bruto = dados.choices?.[0]?.message?.content || '{}';

  let veredictos = [];
  try {
    veredictos = JSON.parse(bruto).veredictos || [];
  } catch {
    throw Object.assign(new Error('IA devolveu resposta ilegivel'), { status: 502 });
  }

  // Casa veredicto com o par pelo indice. Par sem veredicto fica sem opiniao em
  // vez de herdar a do vizinho — a IA as vezes devolve a lista incompleta.
  return suspeitas.map((s, i) => {
    const v = veredictos.find((x) => Number(x.indice) === i);
    return {
      ...s,
      ia: v ? { mesma: Boolean(v.mesma), confianca: v.confianca === 'alta' ? 'alta' : 'baixa', motivo: String(v.motivo || '') } : null
    };
  });
}
