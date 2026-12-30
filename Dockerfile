# Stage 1: Development
FROM node:24-alpine AS development

WORKDIR /app

RUN apk add --no-cache python3 make g++ tzdata

COPY package*.json ./
COPY prisma ./prisma/

# Instala todas as dependências (dev + prod) para o ambiente local
RUN npm ci

COPY . .

# Stage 2: Builder
FROM node:24-alpine AS builder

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
FROM node:24-alpine AS migrate

ENV NODE_ENV=production

WORKDIR /app

COPY --chown=node:node --from=development /app/package*.json ./
COPY --chown=node:node --from=development /app/node_modules ./node_modules
COPY --chown=node:node --from=development /app/prisma ./prisma
COPY --chown=node:node --from=development /app/prisma.config.ts ./

USER node

CMD ["node", "node_modules/prisma/build/index.js", "migrate", "deploy"]

# Stage 4: Production (default target: keep it the last stage)
FROM node:24-alpine AS production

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
