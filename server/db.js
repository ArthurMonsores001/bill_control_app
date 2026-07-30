import 'dotenv/config';
import initSqlJs from 'sql.js';
import pg from 'pg';
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, unlinkSync, copyFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATABASE_URL = process.env.DATABASE_URL || '';

const isPostgres = DATABASE_URL.startsWith('postgres');

// ─── PostgreSQL ────────────────────────────────────────────────

let pool;

async function initPg() {
  pool = new pg.Pool({ connectionString: DATABASE_URL, max: 5 });
  // test connection
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS despesas (
        id               TEXT PRIMARY KEY,
        data             TEXT,
        descricao        TEXT,
        beneficiario     TEXT,
        tipo_documento   TEXT,
        forma_pagamento  TEXT,
        categoria        TEXT,
        valor            DOUBLE PRECISION,
        observacao       TEXT,
        confianca        TEXT,
        perfil           TEXT,
        tem_imagem       INTEGER DEFAULT 0,
        tipo_arquivo     TEXT,
        criado_em        TEXT DEFAULT TO_CHAR(NOW(), 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
      );
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS categorias (
        id   TEXT PRIMARY KEY,
        nome TEXT NOT NULL,
        cor  TEXT NOT NULL
      );
    `);
  } finally {
    client.release();
  }
}

function pgPrepare(sql) {
  // converte placeholders @nome / ? para $1, $2, ...
  let idx = 0;
  const mapped = sql.replace(/\?|@(\w+)/g, (match, name) => {
    idx++;
    return '$' + idx;
  });

  return {
    run(params) {
      return { then: (cb) => pgRun(mapped, params).then(cb) };
    },
    async get(params) {
      const values = paramsToArray(params);
      const result = await pool.query(mapped + ' LIMIT 1', values);
      return result.rows[0];
    },
    async all(params) {
      const values = paramsToArray(params);
      const result = await pool.query(mapped, values);
      return result.rows;
    },
    // compat: synchronous run for transaction support
    _sql: mapped,
    _paramsBinder: (params) => paramsToArray(params)
  };
}

function paramsToArray(params) {
  if (!params) return [];
  if (Array.isArray(params)) return params;
  if (typeof params === 'object') {
    return Object.values(params);
  }
  return [params];
}

async function pgRun(sql, params) {
  const values = paramsToArray(params);
  const result = await pool.query(sql, values);
  return {
    changes: result.rowCount || 0,
    lastInsertRowid: null
  };
}

const pgWrapper = {
  prepare(sql) {
    return pgPrepare(sql);
  },
  exec(sql) {
    return pool.query(sql);
  },
  transaction(fn) {
    return (async () => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const txDb = {
          prepare: (sql) => ({
            run(params) {
              return client.query(pgPrepare(sql)._sql, paramsToArray(params));
            },
            _sql: pgPrepare(sql)._sql,
            _paramsBinder: (p) => paramsToArray(p)
          })
        };
        // override wrapper temporarily
        const origPrepare = pgWrapper.prepare;
        pgWrapper.prepare = (sql) => txDb.prepare(sql);
        await fn();
        pgWrapper.prepare = origPrepare;
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    })();
  }
};

// ─── SQLite ────────────────────────────────────────────────────

mkdirSync(join(__dirname, 'data'), { recursive: true });
mkdirSync(join(__dirname, 'uploads'), { recursive: true });
mkdirSync(join(__dirname, 'backups'), { recursive: true });

const DB_PATH = join(__dirname, 'data/db.sqlite');
const BACKUPS_DIR = join(__dirname, 'backups');

const SQL = await initSqlJs();

let sqliteDb;
if (existsSync(DB_PATH)) {
  const buffer = readFileSync(DB_PATH);
  sqliteDb = new SQL.Database(buffer);
} else {
  sqliteDb = new SQL.Database();
}

sqliteDb.run(`
  CREATE TABLE IF NOT EXISTS despesas (
    id               TEXT PRIMARY KEY,
    data             TEXT,
    descricao        TEXT,
    beneficiario     TEXT,
    tipo_documento   TEXT,
    forma_pagamento  TEXT,
    categoria        TEXT,
    valor            REAL,
    observacao       TEXT,
    confianca        TEXT,
    perfil           TEXT,
    tem_imagem       INTEGER DEFAULT 0,
    tipo_arquivo     TEXT,
    criado_em        TEXT DEFAULT (datetime('now'))
  );
`);
sqliteDb.run(`
  CREATE TABLE IF NOT EXISTS categorias (
    id   TEXT PRIMARY KEY,
    nome TEXT NOT NULL,
    cor  TEXT NOT NULL
  );
`);

let lastBackupDate = '';

function backup() {
  if (isPostgres) return; // postgres doesn't need file backups
  const today = new Date().toISOString().slice(0, 10);
  if (lastBackupDate === today) return;
  lastBackupDate = today;

  const backupPath = join(BACKUPS_DIR, `db-${today}.sqlite`);
  copyFileSync(DB_PATH, backupPath);

  const files = readdirSync(BACKUPS_DIR)
    .filter(f => f.startsWith('db-') && f.endsWith('.sqlite'))
    .sort()
    .reverse();
  for (const f of files.slice(7)) {
    unlinkSync(join(BACKUPS_DIR, f));
  }
}

function salvar() {
  writeFileSync(DB_PATH, Buffer.from(sqliteDb.export()));
  backup();
}

function sqliteParamsProxy(sql, params) {
  if (Array.isArray(params)) return params;

  if (params && typeof params === 'object' && Object.keys(params).length > 0) {
    const hasNamed = /[@:$]\w/.test(sql);
    if (hasNamed) {
      const prefix = sql.match(/[@:$]/)[0];
      const converted = {};
      for (const [k, v] of Object.entries(params)) {
        converted[k.startsWith(prefix) ? k : prefix + k] = v;
      }
      return converted;
    }
    return params;
  }

  return [params];
}

let _inTransaction = false;

function sqliteWrapStatement(sql) {
  return {
    run(...args) {
      const params = args.length === 1 ? sqliteParamsProxy(sql, args[0]) : args;
      sqliteDb.run(sql, params);
      const rowsModified = sqliteDb.getRowsModified();
      if (!_inTransaction) salvar();
      const lastId = sqliteDb.exec("SELECT last_insert_rowid() AS id")[0]?.values[0][0];
      return {
        changes: rowsModified,
        lastInsertRowid: lastId !== undefined ? lastId : null
      };
    },
    get(...args) {
      const params = args.length === 1 ? sqliteParamsProxy(sql, args[0]) : args;
      const stmt = sqliteDb.prepare(sql);
      stmt.bind(params);
      if (stmt.step()) {
        const cols = stmt.getColumnNames();
        const vals = stmt.get();
        stmt.free();
        const obj = {};
        cols.forEach((c, i) => { obj[c] = vals[i]; });
        return obj;
      }
      stmt.free();
      return undefined;
    },
    all(...args) {
      const params = args.length === 1 ? sqliteParamsProxy(sql, args[0]) : args;
      const results = [];
      const stmt = sqliteDb.prepare(sql);
      stmt.bind(params);
      while (stmt.step()) {
        const cols = stmt.getColumnNames();
        const vals = stmt.get();
        const obj = {};
        cols.forEach((c, i) => { obj[c] = vals[i]; });
        results.push(obj);
      }
      stmt.free();
      return results;
    }
  };
}

const sqliteWrapper = {
  prepare(sql) {
    return sqliteWrapStatement(sql);
  },
  exec(sql) {
    sqliteDb.run(sql);
    if (!_inTransaction) salvar();
  },
  transaction(fn) {
    _inTransaction = true;
    sqliteDb.run('BEGIN');
    try {
      fn();
      sqliteDb.run('COMMIT');
      _inTransaction = false;
      salvar();
    } catch (e) {
      _inTransaction = false;
      try { sqliteDb.run('ROLLBACK'); } catch {}
      salvar();
      throw e;
    }
  }
};

// ─── exports ───────────────────────────────────────────────────

const db = isPostgres ? pgWrapper : sqliteWrapper;

// init pg connection pool if needed
if (isPostgres) {
  await initPg();
  console.log('[db] connected to PostgreSQL');
} else {
  console.log('[db] using SQLite');
}

export default db;
export { backup };