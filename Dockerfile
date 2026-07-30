# ── Build frontend ──
FROM node:22-alpine AS frontend-build
WORKDIR /app/controle-comprovantes
COPY controle-comprovantes/package.json controle-comprovantes/package-lock.json* ./
RUN npm ci
COPY controle-comprovantes/ ./
RUN npm run build

# ── Server ──
FROM node:22-alpine
WORKDIR /app

# Dependências do servidor
COPY server/package.json server/package-lock.json* ./
RUN npm ci --omit=dev

# Copia o código do servidor
COPY server/ ./

# Copia o build do frontend
COPY --from=frontend-build /app/controle-comprovantes/dist ../controle-comprovantes/dist

# Diretórios de runtime
RUN mkdir -p uploads data backups
VOLUME ["/app/uploads", "/app/data"]

EXPOSE 3000

CMD ["node", "index.js"]