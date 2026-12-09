import { pgQuery } from './db.js';

/**
 * Store do express-rate-limit no Postgres. Em serverless cada instancia tem
 * memoria propria: com o store padrao, o limite de tentativas de login seria
 * por instancia e nao protegeria nada. O UPSERT e atomico, entao instancias
 * concorrentes somam no mesmo contador.
 */
export class PgStore {
  constructor(prefixo) {
    this.prefixo = prefixo + ':';
    this.localKeys = false;
  }

  init(opcoes) {
    this.janelaSeg = opcoes.windowMs / 1000;
  }

  async increment(key) {
    const { rows } = await pgQuery(
      `INSERT INTO rate_limit (chave, contador, expira_em)
         VALUES ($1, 1, now() + make_interval(secs => $2))
       ON CONFLICT (chave) DO UPDATE SET
         contador  = CASE WHEN rate_limit.expira_em <= now() THEN 1 ELSE rate_limit.contador + 1 END,
         expira_em = CASE WHEN rate_limit.expira_em <= now() THEN EXCLUDED.expira_em ELSE rate_limit.expira_em END
       RETURNING contador, expira_em`,
      [this.prefixo + key, this.janelaSeg]
    );
    return { totalHits: rows[0].contador, resetTime: new Date(rows[0].expira_em) };
  }

  async decrement(key) {
    await pgQuery(
      'UPDATE rate_limit SET contador = GREATEST(contador - 1, 0) WHERE chave = $1',
      [this.prefixo + key]
    );
  }

  async resetKey(key) {
    await pgQuery('DELETE FROM rate_limit WHERE chave = $1', [this.prefixo + key]);
  }
}

/** Remove janelas vencidas. Roda no cron diario para a tabela nao crescer. */
export async function limparRateLimitVencido() {
  await pgQuery('DELETE FROM rate_limit WHERE expira_em <= now()');
}
