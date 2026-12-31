import { describe, it, expect, afterAll } from 'vitest';
import { randomUUID } from 'crypto';
import db, { isPostgres } from './db.js';

// Roda so com TEST_DATABASE_URL apontando para um Postgres descartavel.
// Garante que uma transacao nao captura consultas de outra requisicao.

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const existe = async (id) => Boolean(await db.prepare('SELECT id FROM despesas WHERE id=?').get(id));

describe.skipIf(!isPostgres)('transacao no Postgres', () => {
  const ids = [];
  const novoId = () => { const id = 'tx-' + randomUUID(); ids.push(id); return id; };
  const inserir = (id) => db.prepare('INSERT INTO despesas (id, data, valor) VALUES (?, ?, ?)').run(id, '2026-12-01', 1);

  afterAll(async () => {
    for (const id of ids) await db.prepare('DELETE FROM despesas WHERE id=?').run(id);
  });

  it('escrita concorrente fora da transacao nao e desfeita pelo rollback', async () => {
    const dentro = novoId(), fora = novoId();
    const tx = db.transaction(async () => {
      await inserir(dentro);
      await espera(50); // outra "requisicao" roda neste meio tempo
      throw new Error('falha proposital');
    });
    // Observe a rejeição antes de aguardar a segunda conexão do Postgres.
    const rollback = expect(tx).rejects.toThrow('falha proposital');
    await espera(10);
    await inserir(fora);
    await rollback;

    expect(await existe(dentro)).toBe(false);
    expect(await existe(fora)).toBe(true);
  });

  it('statement preparado antes da transacao roda dentro dela', async () => {
    const id = novoId();
    const stmt = db.prepare('INSERT INTO despesas (id, data, valor) VALUES (?, ?, ?)');
    await expect(db.transaction(async () => {
      await stmt.run(id, '2026-12-01', 1);
      throw new Error('desfaz');
    })).rejects.toThrow();
    expect(await existe(id)).toBe(false);
  });

  it('commit grava tudo', async () => {
    const a = novoId(), b = novoId();
    await db.transaction(async () => { await inserir(a); await inserir(b); });
    expect(await existe(a)).toBe(true);
    expect(await existe(b)).toBe(true);
  });
});
