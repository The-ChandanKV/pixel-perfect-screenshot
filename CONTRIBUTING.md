# Contributing to RepoLens

Thank you for helping improve RepoLens! This guide covers how the project works, how to run and verify changes locally, and how to submit contributions.

## What RepoLens Does

RepoLens is a local-first codebase analysis and visualization tool built with React, TypeScript, TanStack Start, Vite, and Bun. It lets developers explore a local folder, ZIP archive, or GitHub repository in the browser (plus via CLI, GitHub Action, and VS Code LSP extension) without accounts, API keys, or cloud databases.

Key capabilities include:

- Interactive dependency graphs, architecture diagrams, dependency matrices, and custom boundary rules
- AST analysis for JS/TS (TypeScript compiler) and token-aware structured parsing for Python, Java, Go, Rust, C, C++, C#, PHP, and Kotlin
- Pull request review with line-by-line diffs, rename detection, elevated dependency risk, and review summaries
- Quality scoring, debt tracking, history trends, configurable CI thresholds, and SARIF 2.1.0 import/export
- Local heuristic security checks with source-to-sink taint paths, multi-ecosystem dependency inventories, offline advisories, and SPDX 2.3 / CycloneDX 1.5 SBOM exports
- Test-to-source mapping from LCOV, Cobertura XML, Istanbul/V8 JSON, JUnit XML, and Vitest/Jest JSON reports
- Portable, optionally redacted HTML reports, local extractive assistant, folder watching, CLI, and a VS Code Language Server Protocol extension

> **Privacy boundary:** RepoLens never executes imported project code or installs imported dependencies. Analysis runs locally by default. Keep source code, secrets, and tokens out of commits, issues, and browser persistence.

## Local Setup

Use **Bun** and a current **Node.js** release (this repo was verified with Bun 1.4.5 and Node 26.14.0). Install dependencies in the RepoLens checkout only:

```sh
git clone https://github.com/The-ChandanKV/Repolens.git RepoLens
cd RepoLens
bun install --frozen-lockfile
```

On Windows PowerShell:

```powershell
bun --version
node --version
Set-Location -LiteralPath 'C:\path\to\RepoLens'
bun install --frozen-lockfile
```

## Running the Development Server

Start the Vite + TanStack Start dev server:

```sh
bun run dev --host 127.0.0.1 --port 5173
```

Open `http://127.0.0.1:5173/` in your browser. Use a loopback origin (`127.0.0.1` or `localhost`) so clipboard and local browser APIs work properly.

To test the production build locally:

```sh
bun run build
HOST=127.0.0.1 PORT=4317 bun run start
```

In PowerShell:

```powershell
$env:HOST = '127.0.0.1'
$env:PORT = '4317'
bun run start
```

## Running Tests, Lint, and Checks

Run these checks before opening a pull request:

```sh
bunx tsc --noEmit     # Strict TypeScript check (app, scripts, tests, VS Code extension)
bun run lint          # ESLint + Prettier checks
bun run format        # Auto-format with Prettier
bun run test          # Vitest & Testing Library unit/component tests
bun run benchmark     # Synthetic engine, incremental, search & report benchmarks
bun run build         # Production build (client, workers, SSR, Nitro Node server)
bun run extension     # Bundle VS Code extension & LSP server to dist/repolens.vsix
bun run analyze ./src # Smoke-test the CLI analyzer
```

### End-to-End Tests (Playwright)

Install Playwright's Chromium browser once if needed, then run the suite:

```sh
bunx playwright install chromium
bun run test:e2e
```

On Windows, you can run against an installed Chrome binary and a running production server instead:

```powershell
$env:HOST = '127.0.0.1'
$env:PORT = '4317'
bun run start
```

In a second terminal:

```powershell
$env:BASE_URL = 'http://127.0.0.1:4317'
$env:CHROME_CHANNEL = 'chrome'
bun run test:e2e --reporter=list
```

See [TESTING.md](TESTING.md) for current verification coverage and known environment limits.

## Reporting Bugs

Before opening an issue, check existing issues to avoid duplicates. When filing a bug report, include:

1. **Summary** — a clear, short title describing the problem.
2. **Environment** — OS, browser (or VS Code version), Bun version, and Node version.
3. **Steps to reproduce** — minimal steps or a small **synthetic** sample snippet (do **not** upload private source code, credentials, or tokens).
4. **Expected vs. actual behavior** — what should have happened and what happened instead.
5. **Logs or screenshots** — relevant console errors, CLI exit codes, or redacted screenshots.

For security issues, please report them responsibly without posting live secrets, tokens, or exploit details in public issues.

## Creating a Pull Request

1. Fork or clone the repository and create a branch from `main` (see branch naming below).
2. Keep each PR focused on a single feature, fix, or docs update.
3. Add or update unit/E2E tests covering your changes.
4. Run `bunx tsc --noEmit`, `bun run lint`, `bun run test`, and `bun run build` (plus `bun run test:e2e` and `bun run extension` if you touched UI flows or the VS Code extension).
5. Update documentation (`README.md`, `ARCHITECTURE.md`, `TESTING.md`, `IMPLEMENTATION_STATUS.md`) when behavior, CLI flags, permissions, or limitations change.
6. Push your branch and open a pull request against `main` with:
   - A concise summary of what changed and why
   - Test commands executed and their actual results
   - Any known limitations or flows that were not live-tested
   - Screenshots for visible UI changes
7. Do **not** force-push, rebase, amend, or squash already-published commits on `main` (see `AGENTS.md` for Lovable sync rules).

## Coding Conventions & Branch Naming

### Code Style & TypeScript

- **Strict TypeScript:** `strict`, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, `noPropertyAccessFromIndexSignature`, `noImplicitReturns`, and `noImplicitOverride` are enabled in `tsconfig.json`.
  - Avoid passing explicit `undefined` to optional properties; omit them with conditional spread (`...(value !== undefined ? { key: value } : {})`).
  - Use bracket notation for index-signature properties.
- **Formatting & linting:** Follow ESLint and Prettier rules (`bun run format` / `bun run lint`).
- **Generated files:** Never manually edit `src/routeTree.gen.ts` or other auto-generated files; let the TanStack Vite plugin regenerate them.
- **Architecture boundaries:**
  - Keep parsers and analysis modules under `src/engine/` free of React imports.
  - Run heavy analysis and graph layout in workers (`src/workers/`).
  - Never execute imported code, install imported dependencies, or send source code externally without explicit opt-in and user confirmation.
  - Label heuristic findings clearly as estimates requiring manual review.
  - Follow `AGENTS.md`: do not modify database migrations, expose secrets, or commit `.env`/token values.
- **Dependencies:** Avoid adding new runtime dependencies unless clearly necessary and justified; keep `bun install --frozen-lockfile` passing.

### Branch Naming

Use short, descriptive kebab-case names with a type prefix:

- `feat/<short-name>` — new features (e.g., `feat/sarif-export`)
- `fix/<short-name>` — bug fixes (e.g., `fix/coverage-decimal-format`)
- `docs/<short-name>` — documentation updates (e.g., `docs/contributing-guide`)
- `perf/<short-name>` — performance improvements (e.g., `perf/incremental-cache`)
- `refactor/<short-name>` — code cleanup without behavior changes
- `test/<short-name>` — test coverage additions or fixes
- `ci/<short-name>` — CLI, GitHub Action, or workflow template updates

### Commit Messages

Follow Conventional Commits style matching the existing repository history:

- `feat(scope): short imperative summary`
- `fix(scope): short imperative summary`
- `docs: short imperative summary`
- `test(scope): short imperative summary`
- `perf(scope): short imperative summary`
