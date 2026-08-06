import { describe, it, expect } from 'vitest';
import { pgPrepare } from './db.js';

// Os testes de db.test.js rodam em SQLite, entao nao cobrem o wrapper do
// Postgres. Estes cobrem: sao os bugs que zeravam a lista no reload e
// corrompiam o UPDATE.
const bind = (sql, ...args) => pgPrepare(sql)._paramsBinder(args);

describe('pgPrepare — conversao de placeholder', () => {
  it('converte ? posicional para $1..$n', () => {
    const { _sql } = pgPrepare('SELECT * FROM despesas LIMIT ? OFFSET ?');
    expect(_sql).toBe('SELECT * FROM despesas LIMIT $1 OFFSET $2');
  });

  it('converte @nome para $1..$n', () => {
    const { _sql } = pgPrepare('UPDATE despesas SET valor=@valor WHERE id=@id');
    expect(_sql).toBe('UPDATE despesas SET valor=$1 WHERE id=$2');
  });
});

describe('pgPrepare — ligacao de parametros', () => {
  it('aceita varargs posicionais: .all(limit, offset)', () => {
    // Regressao: o wrapper aceitava um argumento so e descartava o offset,
    // fazendo o Postgres recusar a query e o GET /api/despesas devolver 500.
    expect(bind('SELECT * FROM despesas LIMIT ? OFFSET ?', 10000, 0)).toEqual([10000, 0]);
  });

  it('aceita varargs de 3: .run(id, nome, cor)', () => {
    expect(bind('INSERT INTO categorias (id, nome, cor) VALUES (?, ?, ?)', 'c1', 'Mercado', '#fff'))
      .toEqual(['c1', 'Mercado', '#fff']);
  });

  it('liga objeto pela ordem do SQL, nao pela ordem das chaves', () => {
    // Regressao: com Object.values, o `id` (primeira chave) ia para $1, que no
    // SQL e o `data`. Tudo deslocava e `valor` (DOUBLE) recebia a categoria.
    const sql = 'UPDATE despesas SET data=@data, categoria=@categoria, valor=@valor WHERE id=@id';
    const params = { id: 'abc', data: '2026-08-06', categoria: 'pontual', valor: 99.5 };
    expect(bind(sql, params)).toEqual(['2026-08-06', 'pontual', 99.5, 'abc']);
  });

  it('aceita um parametro escalar solto', () => {
    expect(bind('DELETE FROM despesas WHERE id=?', 'abc')).toEqual(['abc']);
  });

  it('aceita array explicito', () => {
    expect(bind('SELECT * FROM despesas LIMIT ? OFFSET ?', [50, 10])).toEqual([50, 10]);
  });

  it('sem argumentos devolve lista vazia', () => {
    expect(bind('SELECT COUNT(*) AS total FROM despesas')).toEqual([]);
  });
});
