import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

mkdirSync(join(__dirname, 'data'), { recursive: true });
mkdirSync(join(__dirname, 'uploads'), { recursive: true });

const db = new DatabaseSync(join(__dirname, 'data/db.sqlite'));

db.exec(`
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
  CREATE TABLE IF NOT EXISTS categorias (
    id   TEXT PRIMARY KEY,
    nome TEXT NOT NULL,
    cor  TEXT NOT NULL
  );
`);

export default db;
