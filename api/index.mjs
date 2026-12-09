// Funcao serverless da Vercel: o app Express inteiro responde por /api/*.
// O vercel.json reescreve /api/(.*) para ca; req.url continua o caminho original.
export { app as default } from '../server/index.js';
