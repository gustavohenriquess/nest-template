# CI/CD & Release Automation

This project avoids manual DevOps tasks. Everything from code quality enforcement to versioning and releasing is fully automated via GitHub Actions and [release-please](https://github.com/googleapis/release-please).

## 1. Modular Pipelines
Instead of one massive YAML file, our workflows are modular and reusable (`.github/workflows/`):

- `integration.yml` (pushes to `develop` and every PR) and `production.yml` (pushes and PRs to `main`): the orchestrators. Both call the reusable workflows below, so a PR to `develop` runs one pipeline. Each job restores the `node_modules` cache filled by `_setup.yml` and runs `npm ci && npx prisma generate` itself when the cache is missing.
- `_setup.yml`: Installs Node.js and caches `npm` modules.
- `_quality.yml`: Runs `npm audit`, ESLint (`npm run lint`), typecheck and build.
- `_tests.yml`: Runs the unit suite with coverage (`npm run test:cov`; thresholds in `package.json`, 100% on all four metrics).
- `_e2e-tests.yml`: Spins up Postgres and runs the E2E suite.
- `release-please.yml`: Runs on every push to `main` and keeps the release PR up to date; merging it creates the tag and the GitHub Release.

Every workflow declares `permissions:` (`contents: read` for CI, which runs code from pull requests), and actions are pinned by commit SHA with the version in a comment (`uses: actions/checkout@<sha> # v7.0.1`); Renovate (`helpers:pinGitHubActionDigests`) updates the SHA and the comment together.

## 2. Generating a Release

We use [release-please](https://github.com/googleapis/release-please) and Conventional Commits (`feat:`, `fix:`, `feat!:` / `BREAKING CHANGE:`) to calculate SemVer version bumps. Releases come from `main`; nobody bumps the version or tags by hand.

1. Merge into `main` as usual (`develop` -> `main`).
2. `release-please.yml` opens (or updates) a release PR named `chore(main): release X.Y.Z`. It bumps `version` in `package.json` and `package-lock.json`, updates the root `CHANGELOG.md` and `.release-please-manifest.json`.
3. Review and merge that PR. release-please then creates the `vX.Y.Z` tag and the GitHub Release with the same notes.

While the version is below `1.0.0` (`bump-minor-pre-major` in `release-please-config.json`), a breaking change bumps the minor version instead of jumping to `1.0.0`.

The root `CHANGELOG.md` does not exist yet: release-please creates it with the first release PR.

**Repository setup and limits (the workflow uses the default `GITHUB_TOKEN`):**
- Enable *Settings > Actions > General > Allow GitHub Actions to create and approve pull requests*. Without it release-please cannot open the release PR.
- A PR opened with `GITHUB_TOKEN` does not trigger `pull_request` workflows, so `integration.yml`/`production.yml` (CI) do not run on the release PR (GitHub blocks it to avoid recursive runs). The same goes for the tag it creates.
- Alternative: pass a GitHub App installation token or a fine-grained PAT (with `contents` and `pull-requests` write) through the action's `token:` input. PRs and tags created with it trigger CI as usual.

### Deploy: migrations first
The workflows do not deploy. In your deploy pipeline, apply the migrations before rolling out the new image, with the `migrate` target of the `Dockerfile` (`docker build --target migrate`, then run it with `DATABASE_URL`). The production image cannot migrate. Details in [prisma-database.md](./prisma-database.md#migrations). The reusable `_docker.yml` (called by `integration.yml` and `production.yml`) builds both targets without pushing and runs the `migrate` image twice against the job's Postgres, so an image that cannot build or migrate fails the PR instead of the deploy.

## 3. Dependency Management
This template integrates with [Renovate Bot](https://docs.renovatebot.com/) to automatically scan and create Pull Requests for outdated npm dependencies, ensuring the project never rots over time.

## 4. Scaling Tips

As the project grows in testing volume, consider these strategies:

### Coverage Separation
If CI execution time exceeds 5 minutes, separate unit tests from coverage calculation to save execution minutes (Fail-Fast):
```yaml
coverage:
  needs: unit-tests # Only runs if unit tests pass
  uses: ./.github/workflows/_tests.yml
```

### Optimization with `--changed`
For huge Pull Requests, you can make Vitest run only the tests affected by what changed:
```bash
npx vitest run --changed origin/develop
```
The pre-commit hook already does this for staged files with `vitest related --run`.

### Node.js Matrix
To ensure future stability across multiple Node versions:
```yaml
strategy:
  matrix:
    node-version: [24, 26]
```
