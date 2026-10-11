process.env.NODE_ENV = 'test';
// dotenv (carregado depois, dentro de index.js) nao sobrescreve chave ja
// setada — garante um valor conhecido pro teste sem depender do .env local.
process.env.NFCE_IMPORT_TOKEN = 'testtoken123';