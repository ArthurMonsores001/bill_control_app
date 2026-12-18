import * as z from 'zod';
import db from './db.js';
import { hojeSaoPaulo, somarDias, diasEntre, faixaDe } from './datas.js';

const FAIXAS = ['atrasada', 'hoje', 'amanha', 'em_breve'];
const DATA_ISO = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'use AAAA-MM-DD');

const COLUNAS = 'id, beneficiario, descricao, parcela, valor, data';

const resposta = (resultado) => ({
  content: [{ type: 'text', text: JSON.stringify(resultado) }],
  structuredContent: resultado
});

const enriquecer = (linhas, hoje, avisadas) =>
  linhas.map((d) => {
    const dias = diasEntre(d.data, hoje);
    const faixa = faixaDe(dias);
    const { data, ...resto } = d;
    return { ...resto, vencimento: data, dias, faixa, ja_avisada: avisadas.has(d.id + '|' + faixa) };
  });

async function avisosGravados() {
  const avisos = await db.prepare('SELECT despesa_id, faixa FROM avisos_mcp').all();
  return new Set(avisos.map((a) => a.despesa_id + '|' + a.faixa));
}

export function registrarFerramentas(server) {
  server.registerTool('listar_alertas', {
    title: 'Contas atrasadas ou vencendo',
    description: 'Contas em aberto atrasadas ou que vencem nos próximos dias, com o que já foi avisado.',
    inputSchema: z.object({
      dias_a_frente: z.number().int().min(0).max(30).default(2),
      incluir_ja_avisadas: z.boolean().default(false)
    }),
    annotations: { readOnlyHint: true, openWorldHint: false }
  }, async ({ dias_a_frente, incluir_ja_avisadas }) => {
    const hoje = hojeSaoPaulo();
    const linhas = await db.prepare(
      `SELECT ${COLUNAS} FROM despesas
       WHERE status = 'pendente' AND data IS NOT NULL AND data <= ? ORDER BY data`
    ).all(somarDias(hoje, dias_a_frente));
    const avisadas = await avisosGravados();
    const contas = enriquecer(linhas, hoje, avisadas)
      .filter((c) => incluir_ja_avisadas || !c.ja_avisada);
    return resposta({
      hoje,
      total: contas.length,
      valor_total: contas.reduce((s, c) => s + (c.valor || 0), 0),
      contas
    });
  });

  server.registerTool('listar_contas_a_vencer', {
    title: 'Contas pendentes por período',
    description: 'Contas em aberto com vencimento entre duas datas (padrão: de hoje até 30 dias à frente), ordenadas por vencimento.',
    inputSchema: z.object({
      de: DATA_ISO.optional(),
      ate: DATA_ISO.optional(),
      limite: z.number().int().min(1).max(200).default(50)
    }),
    annotations: { readOnlyHint: true, openWorldHint: false }
  }, async ({ de, ate, limite }) => {
    const hoje = hojeSaoPaulo();
    const inicio = de ?? hoje;
    const fim = ate ?? somarDias(inicio, 30);
    const linhas = await db.prepare(
      `SELECT ${COLUNAS} FROM despesas
       WHERE status = 'pendente' AND data IS NOT NULL AND data >= ? AND data <= ?
       ORDER BY data LIMIT ?`
    ).all(inicio, fim, limite);
    const contas = enriquecer(linhas, hoje, await avisosGravados());
    return resposta({ hoje, de: inicio, ate: fim, total: contas.length, contas });
  });

  server.registerTool('marcar_como_avisada', {
    title: 'Marcar contas como avisadas',
    description: 'Registra que as contas já foram avisadas nesta faixa, para não repetir o aviso. Só grava na tabela de avisos; não altera a conta.',
    inputSchema: z.object({
      ids: z.array(z.string().min(1).max(100)).min(1).max(100),
      faixa: z.enum(FAIXAS)
    }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }, async ({ ids, faixa }) => {
    const agora = new Date().toISOString();
    let marcadas = 0;
    for (const id of new Set(ids)) {
      const r = await db.prepare(
        `INSERT INTO avisos_mcp (despesa_id, faixa, avisado_em) VALUES (?, ?, ?)
         ON CONFLICT (despesa_id, faixa) DO NOTHING`
      ).run(id, faixa, agora);
      marcadas += r.changes || 0;
    }
    return resposta({ marcadas });
  });
}
