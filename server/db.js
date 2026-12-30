import 'dotenv/config';
import initSqlJs from 'sql.js';
import pg from 'pg';
import { AsyncLocalStorage } from 'async_hooks';
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, unlinkSync, copyFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATABASE_URL = process.env.DATABASE_URL || '';

const isPostgres = DATABASE_URL.startsWith('postgres');

// Na Vercel o disco e efemero: SQLite ali perderia os dados sem avisar.
if (process.env.VERCEL && !isPostgres) {
  throw new Error('DATABASE_URL do Postgres e obrigatoria na Vercel (SQLite nao persiste)');
}

// ─── PostgreSQL ────────────────────────────────────────────────

let pool;

// Tabelas com dado do app. RLS ligado sem policy fecha a API REST publica do
// Supabase (chave anon); o backend conecta como dono das tabelas e passa.
const TABELAS = ['despesas', 'categorias', 'planilhas', 'rate_limit', 'avisos_mcp', 'integracoes_status'];

function configSsl() {
  // CA do Supabase (PEM). Com ela o certificado do banco e verificado de verdade.
  const ca = process.env.DATABASE_SSL_CA;
  return ca ? { ca: ca.replace(/\\n/g, '\n') } : undefined;
}

async function initPg() {
  pool = new pg.Pool({ connectionString: DATABASE_URL, max: 5, ssl: configSsl() });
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
    // Integracao Google Sheets. DEFAULT 'pago' mantem as despesas ja existentes
    // se comportando como antes, sem backfill.
    await client.query(`ALTER TABLE despesas ADD COLUMN IF NOT EXISTS status       TEXT DEFAULT 'pago'`);
    await client.query(`ALTER TABLE despesas ADD COLUMN IF NOT EXISTS origem       TEXT DEFAULT 'manual'`);
    await client.query(`ALTER TABLE despesas ADD COLUMN IF NOT EXISTS origem_chave TEXT`);
    await client.query(`ALTER TABLE despesas ADD COLUMN IF NOT EXISTS parcela      TEXT`);
    // Historico: quando um valor de fato muda (ex.: status vira 'pago'), a rota
    // grava aqui explicitamente (sem default de coluna: SQLite nao aceita
    // default nao-constante em ADD COLUMN). Sync que nao mudou nada nao toca,
    // entao isso marca "mudou agora de verdade", nao "ultima vez que sincronizei".
    await client.query(`ALTER TABLE despesas ADD COLUMN IF NOT EXISTS atualizado_em TEXT`);
    await client.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS despesas_origem_chave_uniq
        ON despesas (origem_chave) WHERE origem = 'sheets'
    `);
    // Uma linha por planilha ligada. Nao guarda segredo: a credencial continua
    // so no ambiente. Perfil/categoria aqui poupam escolher a cada import.
    await client.query(`
      CREATE TABLE IF NOT EXISTS planilhas (
        id                TEXT PRIMARY KEY,
        nome              TEXT NOT NULL,
        sheet_id          TEXT NOT NULL UNIQUE,
        perfil            TEXT DEFAULT 'empresa',
        categoria         TEXT DEFAULT 'pontual',
        sincronizado_em   TEXT
      );
    `);
    await client.query('ALTER TABLE planilhas ADD COLUMN IF NOT EXISTS cabecalho TEXT');
    await client.query(`ALTER TABLE despesas ADD COLUMN IF NOT EXISTS origem_planilha TEXT`);
    // Contadores do rate limit. Em serverless cada instancia tem memoria propria,
    // entao o limite de tentativas de login precisa morar no banco.
    await client.query(`
      CREATE TABLE IF NOT EXISTS rate_limit (
        chave     TEXT PRIMARY KEY,
        contador  INTEGER NOT NULL,
        expira_em TIMESTAMPTZ NOT NULL
      );
    `);
    // Quais contas o MCP ja avisou, por faixa (atrasada/hoje/amanha/em_breve).
    await client.query(`
      CREATE TABLE IF NOT EXISTS avisos_mcp (
        despesa_id TEXT NOT NULL,
        faixa      TEXT NOT NULL,
        avisado_em TEXT NOT NULL,
        PRIMARY KEY (despesa_id, faixa)
      );
    `);
    // Chave/valor para o que a tela de Integracoes mostra (ex.: ultimo acesso do MCP).
    await client.query(`
      CREATE TABLE IF NOT EXISTS integracoes_status (
        chave TEXT PRIMARY KEY,
        valor TEXT NOT NULL
      );
    `);
    for (const t of TABELAS) {
      await client.query(`ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY`);
    }
  } finally {
    client.release();
  }
}

// Client da transacao em andamento, por cadeia assincrona. Cada requisicao ve
// so a propria transacao: outra requisicao simultanea continua no pool.
const txAtual = new AsyncLocalStorage();
const conexao = () => txAtual.getStore() || pool;

function pgPrepare(sql) {
  // converte placeholders @nome / ? para $1, $2, ... guardando os nomes na
  // ordem em que aparecem no SQL, para ligar objeto por nome (nao por posicao)
  const nomes = [];
  let idx = 0;
  const mapped = sql.replace(/\?|@(\w+)/g, (match, name) => {
    idx++;
    if (name) nomes.push(name);
    return '$' + idx;
  });

  const bind = (args) => paramsToArray(args, nomes);

  return {
    async run(...args) {
      return pgRun(mapped, bind(args));
    },
    // A conexao e escolhida na execucao, nao no prepare: statement criado antes
    // de db.transaction() tambem roda dentro dela.
    async get(...args) {
      const result = await conexao().query(mapped + ' LIMIT 1', bind(args));
      return result.rows[0];
    },
    async all(...args) {
      const result = await conexao().query(mapped, bind(args));
      return result.rows;
    },
    // compat: synchronous run for transaction support
    _sql: mapped,
    _paramsBinder: bind
  };
}

// Recebe os argumentos crus de run/get/all. Duas convencoes convivem no codigo:
// varargs posicionais (`.run(id, nome, cor)`) e um objeto/array unico
// (`.run({ id, data, ... })`). Com objeto, liga por NOME do placeholder — a
// ordem das chaves nao bate com a ordem no SQL (ex.: UPDATE ... WHERE id=@id).
function paramsToArray(args, nomes = []) {
  if (args.length > 1) return args;

  const params = args[0];
  if (params == null) return [];
  if (Array.isArray(params)) return params;
  if (typeof params === 'object') {
    return nomes.length ? nomes.map((n) => params[n]) : Object.values(params);
  }
  return [params];
}

async function pgRun(sql, values) {
  const result = await conexao().query(sql, values);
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
    return conexao().query(sql);
  },
  async transaction(fn) {
    // transacao aninhada reaproveita a de fora
    if (txAtual.getStore()) return fn();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await txAtual.run(client, fn);
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }
};

/** Consulta crua no Postgres (para quem precisa de RETURNING, ex.: rate limit). */
async function pgQuery(text, values) {
  return conexao().query(text, values);
}

// ─── SQLite ────────────────────────────────────────────────────
// So inicializa sem Postgres: criar pasta em disco quebraria na Vercel.

const DB_PATH = join(__dirname, 'data/db.sqlite');
const BACKUPS_DIR = join(__dirname, 'backups');

let sqliteDb;

async function initSqlite() {
mkdirSync(join(__dirname, 'data'), { recursive: true });
mkdirSync(BACKUPS_DIR, { recursive: true });

const SQL = await initSqlJs();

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

// Integracao Google Sheets. SQLite nao tem ADD COLUMN IF NOT EXISTS, entao
// consulta o PRAGMA antes de cada ALTER.
{
  const existentes = new Set(
    (sqliteDb.exec('PRAGMA table_info(despesas)')[0]?.values || []).map((linha) => linha[1])
  );
  const novasColunas = {
    status: "TEXT DEFAULT 'pago'",
    origem: "TEXT DEFAULT 'manual'",
    origem_chave: 'TEXT',
    parcela: 'TEXT',
    origem_planilha: 'TEXT',
    atualizado_em: 'TEXT'
  };
  for (const [nome, tipo] of Object.entries(novasColunas)) {
    if (!existentes.has(nome)) sqliteDb.run(`ALTER TABLE despesas ADD COLUMN ${nome} ${tipo}`);
  }
  sqliteDb.run(`
    CREATE UNIQUE INDEX IF NOT EXISTS despesas_origem_chave_uniq
      ON despesas (origem_chave) WHERE origem = 'sheets'
  `);
  sqliteDb.run(`
    CREATE TABLE IF NOT EXISTS planilhas (
      id              TEXT PRIMARY KEY,
      nome            TEXT NOT NULL,
      sheet_id        TEXT NOT NULL UNIQUE,
      perfil          TEXT DEFAULT 'empresa',
      categoria       TEXT DEFAULT 'pontual',
      sincronizado_em TEXT
    );
  `);
  const colunas = sqliteDb.exec('PRAGMA table_info(planilhas)')[0].values;
  if (!colunas.some((c) => c[1] === 'cabecalho')) {
    sqliteDb.run('ALTER TABLE planilhas ADD COLUMN cabecalho TEXT');
  }
  sqliteDb.run(`
    CREATE TABLE IF NOT EXISTS integracoes_status (
      chave TEXT PRIMARY KEY,
      valor TEXT NOT NULL
    );
  `);
  sqliteDb.run(`
    CREATE TABLE IF NOT EXISTS avisos_mcp (
      despesa_id TEXT NOT NULL,
      faixa      TEXT NOT NULL,
      avisado_em TEXT NOT NULL,
      PRIMARY KEY (despesa_id, faixa)
    );
  `);
}
}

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
  // Aguarda o callback: sem isso, com callback async o COMMIT saia antes dos
  // inserts seguintes e o ROLLBACK nao desfazia nada.
  // ponytail: conexao unica, outra requisicao durante o await cai na mesma
  // transacao. Aceitavel no SQLite local; producao usa Postgres.
  async transaction(fn) {
    if (_inTransaction) return fn();
    _inTransaction = true;
    sqliteDb.run('BEGIN');
    try {
      await fn();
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
  await initSqlite();
  console.log('[db] using SQLite');
}

export default db;
// pgPrepare e exportado para teste: _sql e _paramsBinder nao tocam no pool,
// entao da para cobrir a conversao de placeholder e a ligacao sem um Postgres.
export { backup, pgPrepare, pgQuery, isPostgres };