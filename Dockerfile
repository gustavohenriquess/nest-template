# Stage 1: Development
FROM node:26-alpine AS development

WORKDIR /app

RUN apk add --no-cache python3 make g++ tzdata

COPY package*.json ./
COPY prisma ./prisma/

# Instala todas as dependências (dev + prod) para o ambiente local
RUN npm ci

COPY . .

# Stage 2: Builder
FROM node:26-alpine AS builder

WORKDIR /app
COPY --from=development /app ./

# Gera Prisma e builda
RUN npx prisma generate
RUN npm run build

# Otimização: Remover pacotes de desenvolvimento ANTES de copiar para prod
RUN npm prune --omit=dev

# Stage 3: Migrate (docker build --target migrate)
# Applies prisma/migrations with `prisma migrate deploy` and exits. The
# production image has no prisma.config.ts (schema path and datasource URL),
# so it cannot migrate; its prisma CLI and dotenv are only transitive
# dependencies (of @prisma/client and @nestjs/config). Run it with DATABASE_URL before
# rolling out a new production image; see docs/guides/en/prisma-database.md
# Only the prisma CLI and dotenv (read by prisma.config.ts), at the versions in
# package-lock.json and with the same overrides, instead of every dependency
FROM node:26-alpine AS migrate-deps

WORKDIR /deps

COPY package.json package-lock.json ./

RUN node -e "const lock = require('./package-lock.json').packages; \
  const version = (name) => lock['node_modules/' + name].version; \
  require('fs').writeFileSync('package.json', JSON.stringify({ private: true, \
    dependencies: { prisma: version('prisma'), dotenv: version('dotenv') }, \
    overrides: require('./package.json').overrides }));" \
  && rm package-lock.json \
  && npm install --omit=dev --no-audit --no-fund

FROM node:26-alpine AS migrate

ENV NODE_ENV=production

WORKDIR /app

COPY --chown=node:node --from=migrate-deps /deps/node_modules ./node_modules
COPY --chown=node:node prisma ./prisma
COPY --chown=node:node prisma.config.ts ./

USER node

CMD ["node", "node_modules/prisma/build/index.js", "migrate", "deploy"]

# Stage 4: Production (default target: keep it the last stage)
FROM node:26-alpine AS production

# Setar modo de produção 
ENV NODE_ENV=production

WORKDIR /app

RUN apk add --no-cache tzdata

# Copiar arquivos necessários com as permissões corretas
COPY --chown=node:node --from=builder /app/package*.json ./
COPY --chown=node:node --from=builder /app/node_modules ./node_modules
COPY --chown=node:node --from=builder /app/dist ./dist
COPY --chown=node:node --from=builder /app/prisma ./prisma

# Mudar para o usuário não-root 'node'
USER node

# Expor a porta
EXPOSE 3000

# Comando para rodar a aplicação em produção
CMD ["node", "dist/main"]
