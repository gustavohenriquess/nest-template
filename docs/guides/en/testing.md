# Testing Strategy

Quality is non-negotiable in an Enterprise application. This template is configured to reject any PR or commit that drops unit test coverage below 100% (statements, branches, functions and lines).

## 1. Unit Tests (`*.spec.ts`)
Unit tests are co-located with their implementation files. We use [Vitest](https://vitest.dev) for mocking and assertions (`vi.fn()`, `vi.spyOn`, `vi.mock`). `describe`, `it`, `expect` and `vi` are globals; import the types (`Mock`, `Mocked`, `MockInstance`) from `vitest`.
- Focus on testing isolated business logic in the `domain` and `application` layers.
- Avoid testing framework specifics (like controllers) in unit tests; leave that for E2E.

**Run Unit Tests:**
```bash
npm run test
```

## 2. End-to-End (E2E) Tests (`test/*.e2e-spec.ts`)
E2E tests simulate real HTTP requests against the fully compiled NestJS application. 

### Database Isolation
E2E tests should NEVER run against the development database.
1. `test/.env.e2e` points the suite at the disposable `postgres-test` service (`postgres:18-alpine`, port 5433, database `nest_test`) and, for the cache suite, the disposable `redis-test` service (port 6390); CI runs the same services, and the dev database (`postgres` in `docker-compose.yml`) is the same PostgreSQL major, 18.
2. We clean the tables before every suite to prevent state leakage between tests.

### Mocking External Providers (GCP)
We don't want tests failing because Google Cloud is down or credentials expired. 
Check `test/utils/e2e-helper.ts`. The `E2EHelper` intercepts the dependency injection tree and swaps real instances of `PubSubService`, `BigQueryService`, and `StorageService` with `vi.fn()` mocks.

**Run E2E Tests:**
```bash
npm run test:e2e:db   # starts postgres-test and redis-test and applies migrations
npm run test:e2e
```

`test/global-setup.ts` clones the migrated database once per Vitest worker and returns the teardown that drops the clones. `test/setup-env.ts` points each worker at its clone through `VITEST_POOL_ID`. Before any SQL runs, `assertSafeTemplateDatabase` refuses a database whose name does not end in `_test`, and port 5432 outside CI.

### Running the Tests in Docker
```bash
make test-docker                                   # lint, typecheck, build, unit with coverage, then e2e
make test-docker SUITE=unit                        # lint | typecheck | build | unit | cov | e2e | all (default)
make test-docker SUITE=e2e FILTER=test/health NAME=correlation
```
It builds `Dockerfile.test` and runs it with `docker-compose.test.yml`: a new compose project per run (`nest-template-test-<pid>`, or `TEST_PROJECT=<name>`) with its own Postgres (listening on 5433 inside the network) and Redis, no published ports and no `container_name`, so it runs next to the dev stack, `postgres-test` and other `make test-docker` runs, from this or another worktree. The output goes to the terminal in color, `all` stops at the first failing step and `make` exits non-zero when a check fails (lint only checks, without `--fix`, inside the image), and a trap runs `docker compose down -v --rmi local` for that project at the end, on failure, Ctrl-C or SIGTERM too (the BuildKit cache stays, so the next build is quick). `FILTER` narrows to files matching it and `NAME` to tests matching the pattern (`vitest -t`); with `FILTER` the coverage run usually misses the 100% gate, so use `SUITE=unit` or `SUITE=e2e` for it.

## 3. Coverage Gate
To view the coverage report locally:
```bash
npm run test:cov
```
This generates an HTML report in the `coverage/` folder. The GitHub Actions pipeline runs this command automatically and fails the build if the global threshold is missed.

Both suites (`vitest.config.mts` and `vitest.e2e.config.mts`) compile with SWC through `unplugin-swc`, which emits the decorator metadata Nest needs to inject classes. Vitest's default transform (oxc) emits it too, but its metadata adds ternaries that show up as uncovered branches on every decorated class, so it would break the 100% gate. Coverage uses the `v8` provider and the files run in the `forks` pool, one process per worker.

Vitest does not typecheck. `npm run typecheck` covers the specs, `test/` and the Vitest configs, and runs in CI.

### Branches that cannot be tested
The gate is 100%, so a branch that no test can reach has to be dealt with explicitly:
1. First, remove the dead code. A defensive check that can never run is not worth keeping.
2. Coverage ignore comments (`/* v8 ignore */`, `/* istanbul ignore */`) are not used. If the branch cannot be removed, move it where a test can reach it.

### Files excluded from coverage hold only wiring
`coverage.exclude` in `vitest.config.mts` excludes `main.ts`, `tracing.ts`, `load-env.ts` and the `*.module.ts` files. They run on import or at boot and are exercised by the E2E suite and a real start, so the unit suite does not load them. That exclusion only holds while they contain nothing but wiring: imports, fixed providers, `useClass`, `useExisting` and calls into other code.

Any real logic (an `if`, a ternary, `??`, a loop, a `try/catch`, a factory function) goes into its own tested file, and the excluded file only calls it. For example: `src/core/bootstrap/` holds the boot helpers that `main.ts` and `load-env.ts` call, `src/core/infrastructure/telemetry/otel-sdk.ts` holds what `tracing.ts` builds, and factory providers live next to their module's code (`auth.providers.ts`, `gcp-service.provider.ts`, `prisma-service.provider.ts`, `throttler.config.ts`).
