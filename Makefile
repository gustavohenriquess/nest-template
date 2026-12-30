.PHONY: setup install sys-up sys-down sys-reset prisma-gen prisma-migrate prisma-seed test build start clean help rebuild auth-token

# Default target
help:
	@echo "Usage: make [target]"
	@echo ""
	@echo "Targets:"
	@echo "  setup       Install dependencies, start the services, generate the Prisma client, migrate and seed"
	@echo "  install     Install npm dependencies (npm ci)"
	@echo "  sys-up      Start docker-compose services (not the app) and wait for Postgres"
	@echo "  sys-down    Stop docker-compose services, keeping the data volumes"
	@echo "  sys-reset   Stop docker-compose services and DELETE their volumes (database included)"
	@echo "  rebuild     Rebuild and restart the services and the app container"
	@echo "  prisma-gen  Generate Prisma client"
	@echo "  prisma-migrate Apply pending migrations (prisma migrate deploy)"
	@echo "  prisma-seed Populate database with initial data"
	@echo "  test        Run tests with coverage"
	@echo "  build       Build the application"
	@echo "  start       Start application in development mode"
	@echo "  clean       Remove dist and coverage folders"
	@echo "  auth-token  Generate a JWT token for local development"

setup: install sys-up prisma-gen prisma-migrate prisma-seed

install:
	npm ci

# The app service is in the "app" profile: `make start` runs it on the host
sys-up:
	docker compose up -d
	docker compose up -d --wait postgres

sys-down:
	docker compose --profile app down

# Deletes the database, Grafana, Loki and Prometheus volumes
sys-reset:
	docker compose --profile app down -v

rebuild:
	docker compose --profile app up -d --build --force-recreate

prisma-gen:
	npx prisma generate

prisma-migrate:
	npx prisma migrate deploy

prisma-seed:
	npx prisma db seed

test:
	npm run test:cov -- --no-cache

build:
	npm run build

start:
	npm run start:dev

clean:
	rm -rf dist coverage

auth-token:
	npx ts-node scripts/generate-token.ts
