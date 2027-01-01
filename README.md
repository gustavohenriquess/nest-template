# NestJS Enterprise Template 🚀

[![CI Fast Integration](https://github.com/gustavohenriquess/nest-template/actions/workflows/integration.yml/badge.svg)](https://github.com/gustavohenriquess/nest-template/actions/workflows/integration.yml)
[![CI Stable Release](https://github.com/gustavohenriquess/nest-template/actions/workflows/production.yml/badge.svg)](https://github.com/gustavohenriquess/nest-template/actions/workflows/production.yml)

[🇧🇷 Leia em Português](README.pt-BR.md)

A highly opinionated, production-ready NestJS template designed for enterprise-scale applications. It features advanced observability, modular CI/CD pipelines, strict validation, and an architecture inspired by Domain-Driven Design (DDD).

## ⚡ Features Overview
- **Observability**: OpenTelemetry tracing, Pino JSON logging with PII redaction.
- **Resilience & Security**: Rate limiting, Helmet, CORS, and Graceful Shutdown.
- **DX & Automation**: Standardized Changelog, Git hooks (Husky), and a comprehensive `Makefile`.
- **API Standardization**: URI Versioning (`/v1`), Zod validation, and generic pagination utilities.
- **Database, Cloud & Cache**: Prisma ORM, Redis integration (caching + health checks), GCP integrations (BigQuery, Pub/Sub, Storage) with active terminus health checks.

## 🚀 Quick Start

Requires Node.js 26+, Docker with Compose and `make`. The stack publishes ports 1888, 3090, 3100, 4317, 4318, 5432, 6379, 9090, 13133, 16686 and 55679 on the host, and the API uses 3000.

> **Running next to another stack (or a second clone):** every service has a fixed `container_name` (`nest-template-db`, `jaeger`, `grafana`...), so changing the ports is not enough: put the new `container_name` values and ports in a `docker-compose.override.yml`. Then update `.env` too: `DATABASE_URL` points at `localhost:5432` whatever `POSTGRES_PORT` says, so with only `POSTGRES_PORT` changed, `make setup` migrates and seeds whatever Postgres answers on 5432. Also set `PORT`, `REDIS_PORT` and the port in `OTEL_EXPORTER_OTLP_ENDPOINT`. The `app` profile container reads the same `REDIS_PORT` to reach `redis`, so a remapped `REDIS_PORT` breaks Redis there.

1. **Clone and Setup**
   ```bash
   git clone https://github.com/gustavohenriquess/nest-template.git my-api
   cd my-api
   cp .env.example .env
   ```

   The `.env.example` values work locally as they are (they are refused with `NODE_ENV=production`).

2. **Automated Setup (Docker + Dependencies + Prisma)**
   ```bash
   make setup
   ```
   Installs the dependencies (`npm ci`), starts the services (Postgres, Redis, observability), generates the Prisma client, applies the migrations and runs the seed (user `admin@admin.com`, password `admin123`).

3. **Start the Application**
   ```bash
   make start
   ```

> The API will be available at `http://localhost:3000/api/v1/health`.  
> Swagger Documentation is available at `http://localhost:3000/docs` (off when `NODE_ENV=production`).

To run the API in a container instead of on the host, use `docker compose --profile app up -d` (not together with `make start`: both use port 3000). `make sys-down` stops the services and keeps the database; `make sys-reset` also deletes the volumes (database included).

To run the checks with only Docker and `make` installed, use `make test-docker` (lint, typecheck, build, unit tests with coverage, then e2e, stopping at the first failure). It builds a test image, starts its own Postgres and Redis with no published ports, prints the test output in the terminal, exits non-zero when a check fails and removes its containers, network, volumes and image at the end; runs in parallel do not collide. Variants: `SUITE=lint|typecheck|build|unit|cov|e2e`, `FILTER=<file>` and `NAME=<test name pattern>`; see the [Testing Strategy](docs/guides/en/testing.md#running-the-tests-in-docker).

## 📚 Detailed Documentation

To understand the core design decisions and learn how to use the advanced features, please refer to our detailed guides:

### Architecture & Standards
* [Architecture & Structure](docs/guides/en/architecture.md)
* [Design System & Conventions](docs/guides/en/design-system.md)
* [Testing Strategy](docs/guides/en/testing.md)
* [Observability & Telemetry](docs/guides/en/observability.md)
* [Elasticsearch, Kibana & ElastAlert 2](docs/guides/en/elasticsearch.md)
* [Authentication & Authorization (IAM)](docs/guides/en/authentication.md)
* [Performance & Optimization](docs/guides/en/performance.md)

### Feature Implementations
* [Validation & Zod (`@UseZodSchema`)](docs/guides/en/validation-zod.md)
* [Pagination Utilities](docs/guides/en/pagination.md)
* [Redis Cache Module](docs/guides/en/cache.md)
* [The Health Module](docs/guides/en/health-module.md)
* [Prisma & Database](docs/guides/en/prisma-database.md)
* [Multi-tenancy & RLS (Prisma)](docs/guides/en/multi-tenancy-prisma.md)
* [GCP Integrations](docs/guides/en/gcp-integrations.md)

### DevOps & Automation
* [CI/CD & Release Automation](docs/guides/en/ci-cd-releases.md)
* [Historical Changelogs (Versions)](docs/changelogs/)

---
*Built with ❤️ for modern Node.js ecosystems.*
