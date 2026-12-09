process.env.NODE_ENV = 'test';
// dotenv (carregado depois, dentro de index.js) nao sobrescreve chave ja
// setada — garante um valor conhecido pro teste sem depender do .env local.
process.env.NFCE_IMPORT_TOKEN = 'testtoken123';
process.env.CRON_SECRET = 'testcron123';
process.env.LOGIN_PASSWORD = 'testpass123';
process.env.SESSION_SECRET = 'segredo-de-teste';
// Testes sempre no SQLite local, nunca no banco do .env. TEST_DATABASE_URL
// aponta para um Postgres descartavel quando se quer testar o modo Postgres.
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || '';
// Storage do Supabase so nos testes que mockam o fetch
process.env.SUPABASE_URL = '';
process.env.SUPABASE_SERVICE_ROLE_KEY = '';