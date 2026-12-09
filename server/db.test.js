import { describe, it, expect, afterAll } from 'vitest';
import db from './db.js';

const ts = Date.now();

describe('db.prepare().all()', () => {
  it('deve retornar array de categorias', () => {
    const rows = db.prepare('SELECT * FROM categorias ORDER BY rowid ASC').all();
    expect(Array.isArray(rows)).toBe(true);
    if (rows.length > 0) {
      const row = rows[0];
      expect(row).toHaveProperty('id');
      expect(row).toHaveProperty('nome');
      expect(row).toHaveProperty('cor');
    }
  });
});

describe('INSERT e SELECT', () => {
  const ID = 'db-insert-' + ts;

  afterAll(() => {
    db.prepare('DELETE FROM despesas WHERE id=?').run(ID);
  });

  it('deve inserir e ler de volta', () => {
    db.prepare(`
      INSERT INTO despesas (id, data, descricao, beneficiario, categoria, valor)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(ID, '2026-07-29', 'Teste insert', 'Vitest', 'teste', 50.00);

    const row = db.prepare('SELECT * FROM despesas WHERE id=?').get(ID);
    expect(row).toBeDefined();
    expect(row.descricao).toBe('Teste insert');
    expect(row.beneficiario).toBe('Vitest');
    expect(row.valor).toBe(50.00);
  });
});

describe('UPDATE', () => {
  const ID = 'db-update-' + ts;

  afterAll(() => {
    db.prepare('DELETE FROM despesas WHERE id=?').run(ID);
  });

  it('deve atualizar uma despesa', () => {
    db.prepare(`
      INSERT INTO despesas (id, data, descricao, beneficiario, categoria, valor)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(ID, '2026-07-29', 'Antes update', 'Vitest', 'teste', 50.00);

    db.prepare('UPDATE despesas SET valor=? WHERE id=?').run(75.00, ID);
    const row = db.prepare('SELECT * FROM despesas WHERE id=?').get(ID);
    expect(row.valor).toBe(75.00);
  });
});

describe('DELETE', () => {
  const ID = 'db-delete-' + ts;

  it('deve deletar uma despesa', () => {
    db.prepare(`
      INSERT INTO despesas (id, data, descricao, beneficiario, categoria, valor)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(ID, '2026-07-29', 'Para deletar', 'Vitest', 'teste', 100.00);

    const antes = db.prepare('SELECT * FROM despesas WHERE id=?').get(ID);
    expect(antes).toBeDefined();

    db.prepare('DELETE FROM despesas WHERE id=?').run(ID);

    const depois = db.prepare('SELECT * FROM despesas WHERE id=?').get(ID);
    expect(depois).toBeUndefined();
  });
});

describe('TRANSACTION', () => {
  const ID_A = 'db-tx-a-' + ts;
  const ID_B = 'db-tx-b-' + ts;

  afterAll(() => {
    db.prepare('DELETE FROM despesas WHERE id IN (?, ?)').run(ID_A, ID_B);
  });

  it('deve executar múltiplos inserts em uma transação', async () => {
    await db.transaction(() => {
      db.prepare(`
        INSERT INTO despesas (id, data, descricao, beneficiario, categoria, valor)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(ID_A, '2026-07-29', 'Transação A', 'Vitest', 'teste', 10.00);

      db.prepare(`
        INSERT INTO despesas (id, data, descricao, beneficiario, categoria, valor)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(ID_B, '2026-07-30', 'Transação B', 'Vitest', 'teste', 20.00);
    });

    const a = db.prepare('SELECT * FROM despesas WHERE id=?').get(ID_A);
    const b = db.prepare('SELECT * FROM despesas WHERE id=?').get(ID_B);
    expect(a).toBeDefined();
    expect(b).toBeDefined();
    expect(a.valor).toBe(10.00);
    expect(b.valor).toBe(20.00);
  });
});