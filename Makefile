.PHONY: setup install sys-up sys-down sys-reset prisma-gen prisma-migrate prisma-seed test build start clean help rebuild auth-token test-docker observability-up observability-down test-observability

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
	@echo "  test-docker Run lint, typecheck, build and the tests in Docker with their own Postgres and Redis, then remove them"
	@echo "              SUITE=lint|typecheck|build|unit|cov|e2e|all (default all), FILTER=<file>, NAME=<test name pattern>"
	@echo "  observability-up   Start the stack plus Elasticsearch, Kibana and ElastAlert 2 (profile observability)"
	@echo "  observability-down Stop the observability profile, keeping its data volume"
	@echo "  test-observability Run the observability e2e in a throwaway compose project, then remove it"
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

# SUITE picks the run: lint, typecheck, build, unit, cov (unit with
# coverage), e2e or all (lint, typecheck, build, cov and e2e in that order,
# stopping at the first failure). Lint only checks, it never runs --fix and
# writes nothing on the host (the source is copied into the image). FILTER narrows to files matching it, NAME to tests matching the
# pattern. Each run is its own compose project (TEST_PROJECT, default
# nest-template-test-<pid>), so runs in parallel never share or remove each
# other's stack. The EXIT trap removes this project's containers, network,
# volumes and image, on failure, Ctrl-C or SIGTERM too; compose runs in the
# background so a TERM to make reaches the trap at once. The recipe exits with
# the tests' exit code
TEST_COMPOSE := docker compose -f docker-compose.test.yml
SUITE ?= all
VITEST_ARGS = $(FILTER) $(if $(NAME),-t '$(NAME)')
E2E_RUN := npm run test:e2e:migrate && npm run test:e2e -- $(VITEST_ARGS)
TEST_CMD_lint := npm run lint
TEST_CMD_typecheck := npm run typecheck
TEST_CMD_build := npm run build
TEST_CMD_unit := npm run test -- $(VITEST_ARGS)
TEST_CMD_cov := npm run test:cov -- $(VITEST_ARGS)
TEST_CMD_e2e := $(E2E_RUN)
TEST_CMD_all := npm run lint && npm run typecheck && npm run build && npm run test:cov -- $(VITEST_ARGS) && $(E2E_RUN)

test-docker:
	@test -n "$(TEST_CMD_$(SUITE))" || { echo "SUITE must be lint, typecheck, build, unit, cov, e2e or all" >&2; exit 2; }
	@compose="$(TEST_COMPOSE) -p $(or $(TEST_PROJECT),nest-template-test-$$$$)"; \
	trap "$$compose down -v --remove-orphans --rmi local >/dev/null 2>&1" EXIT; \
	trap 'exit 130' INT; trap 'exit 143' TERM; \
	$$compose run --rm --build tests sh -c "$(TEST_CMD_$(SUITE))" & wait $$!

# The overlay makes the Collector send logs, traces and metrics to
# Elasticsearch too; without it the Collector runs the base config only
OBSERVABILITY_COMPOSE := OTEL_COLLECTOR_OVERLAY=/etc/otelcol/overlays/elasticsearch.yml docker compose --profile observability

observability-up:
	$(OBSERVABILITY_COMPOSE) up -d

# Recreates the Collector without the overlay
observability-down:
	docker compose --profile observability stop elasticsearch kibana elastalert
	docker compose --profile observability rm -f elasticsearch es-setup kibana kibana-setup elastalert
	docker compose up -d otel-collector

test-observability:
	./scripts/test-observability.sh

build:
	npm run build

start:
	npm run start:dev

clean:
	rm -rf dist coverage

auth-token:
	npx ts-node scripts/generate-token.ts
