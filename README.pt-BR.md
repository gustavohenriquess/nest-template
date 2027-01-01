# NestJS Enterprise Template 🚀

[![CI Fast Integration](https://github.com/gustavohenriquess/nest-template/actions/workflows/integration.yml/badge.svg)](https://github.com/gustavohenriquess/nest-template/actions/workflows/integration.yml)
[![CI Stable Release](https://github.com/gustavohenriquess/nest-template/actions/workflows/production.yml/badge.svg)](https://github.com/gustavohenriquess/nest-template/actions/workflows/production.yml)

[🇺🇸 Read in English](README.md)

Um template NestJS altamente opinativo e pronto para produção, projetado para aplicações de escala corporativa. Ele conta com observabilidade avançada, pipelines CI/CD modulares, validação estrita e uma arquitetura inspirada em Domain-Driven Design (DDD).

## ⚡ Visão Geral das Funcionalidades
- **Observabilidade**: Tracing com OpenTelemetry e logs JSON via Pino com ocultação de dados sensíveis (PII).
- **Resiliência e Segurança**: Rate limiting, Helmet, CORS e Graceful Shutdown.
- **DX e Automação**: Changelog padronizado, Git hooks (Husky) e um `Makefile` completo.
- **Padronização de API**: Versionamento nativo (`/v1`), validação com Zod e utilitários genéricos de paginação.
- **Banco de Dados, Nuvem e Cache**: Prisma ORM, integração com Redis (caching + health checks), integrações nativas GCP (BigQuery, Pub/Sub, Storage) com testes de vida ativos via terminus.

## 🚀 Como Iniciar (Quick Start)

Requer Node.js 26+, Docker com Compose e `make`. A stack publica as portas 1888, 3090, 3100, 4317, 4318, 5432, 6379, 9090, 13133, 16686 e 55679 no host, e a API usa a 3000.

> **Rodando ao lado de outra stack (ou de um segundo clone):** todo serviço tem `container_name` fixo (`nest-template-db`, `jaeger`, `grafana`...), então trocar as portas não basta: coloque os novos `container_name` e as portas num `docker-compose.override.yml`. Depois ajuste também o `.env`: o `DATABASE_URL` aponta para `localhost:5432` independente do `POSTGRES_PORT`, então, trocando só o `POSTGRES_PORT`, o `make setup` migra e roda o seed no Postgres que responder na 5432. Ajuste também `PORT`, `REDIS_PORT` e a porta do `OTEL_EXPORTER_OTLP_ENDPOINT`. O contêiner do profile `app` usa o mesmo `REDIS_PORT` para falar com o `redis`, então um `REDIS_PORT` remapeado quebra o Redis nele.

1. **Clonar e Configurar**
   ```bash
   git clone https://github.com/gustavohenriquess/nest-template.git my-api
   cd my-api
   cp .env.example .env
   ```

   Os valores do `.env.example` funcionam localmente como estão (com `NODE_ENV=production` eles são recusados).

2. **Setup Automatizado (Docker + Dependências + Prisma)**
   ```bash
   make setup
   ```
   Instala as dependências (`npm ci`), sobe os serviços (Postgres, Redis, observabilidade), gera o client do Prisma, aplica as migrations e roda o seed (usuário `admin@admin.com`, senha `admin123`).

3. **Iniciar a Aplicação**
   ```bash
   make start
   ```

> A API estará disponível em `http://localhost:3000/api/v1/health`.  
> A documentação Swagger estará disponível em `http://localhost:3000/docs` (desligada quando `NODE_ENV=production`).

Para rodar a API num contêiner em vez do host, use `docker compose --profile app up -d` (não junto com o `make start`: os dois usam a porta 3000). `make sys-down` para os serviços e mantém o banco; `make sys-reset` também apaga os volumes (banco incluído).

Para rodar as verificações só com o Docker e o `make` instalados, use `make test-docker` (lint, typecheck, build, testes unitários com cobertura e depois e2e, parando na primeira falha). Ele builda uma imagem de teste, sobe Postgres e Redis próprios sem portas publicadas, mostra a saída dos testes no terminal, sai com código diferente de zero quando uma verificação falha e remove os containers, a rede, os volumes e a imagem no final; execuções em paralelo não colidem. Variantes: `SUITE=lint|typecheck|build|unit|cov|e2e`, `FILTER=<arquivo>` e `NAME=<padrão do nome do teste>`; veja a [Estratégia de Testes](docs/guides/pt-br/testing.md#rodando-os-testes-no-docker).

## 📚 Documentação Detalhada

Para entender as decisões de design e aprender como usar as funcionalidades avançadas, consulte nossos guias detalhados:

### Arquitetura e Padrões
* [Arquitetura e Estrutura](docs/guides/pt-br/architecture.md)
* [Design System e Convenções](docs/guides/pt-br/design-system.md)
* [Estratégia de Testes](docs/guides/pt-br/testing.md)
* [Observabilidade e Telemetria](docs/guides/pt-br/observability.md)
* [Elasticsearch, Kibana e ElastAlert 2](docs/guides/pt-br/elasticsearch.md)
* [Autenticação e Autorização (IAM)](docs/guides/pt-br/authentication.md)
* [Performance e Otimização](docs/guides/pt-br/performance.md)

### Implementação de Módulos
* [Validação e Zod (`@UseZodSchema`)](docs/guides/pt-br/validation-zod.md)
* [Utilitários de Paginação](docs/guides/pt-br/pagination.md)
* [Módulo de Cache com Redis](docs/guides/pt-br/cache.md)
* [O Módulo de Health](docs/guides/pt-br/health-module.md)
* [Prisma e Banco de Dados](docs/guides/pt-br/prisma-database.md)
* [Multi-tenancy e RLS (Prisma)](docs/guides/pt-br/multi-tenancy-prisma.md)
* [Integrações GCP](docs/guides/pt-br/gcp-integrations.md)

### DevOps e Automação
* [Pipelines CI/CD e Releases](docs/guides/pt-br/ci-cd-releases.md)
* [Changelogs Históricos (Versões)](docs/changelogs/)

---
*Construído com ❤️ para ecossistemas Node.js modernos.*
