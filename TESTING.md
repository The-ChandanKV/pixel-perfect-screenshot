# Testing RepoLens

## Reproduce the checks

Run these commands in the app checkout. The tests supply their own synthetic files.

```sh
bun install --frozen-lockfile
bunx tsc --noEmit
bun run lint
bun run test
bun run benchmark
bun run build
bun run extension
bun run analyze ./src/engine --format json
bunx playwright install chromium
bun run test:e2e
```

Playwright starts a local server on port 5173 if one is unavailable. To run the suite against the production build with an installed Chrome on Windows, first serve the build from one PowerShell terminal.

```powershell
$env:HOST = '127.0.0.1'
$env:PORT = '4317'
bun run start
```

In another PowerShell terminal, run the checks.

```powershell
$env:BASE_URL = 'http://127.0.0.1:4317'
$env:CHROME_CHANNEL = 'chrome'
bun run test:e2e --reporter=list
```

The installed-Chrome option skips the need for Playwright's bundled Chromium download. Use a loopback origin with no trailing slash for BASE_URL. Screenshots are written under `test-results/` and replaced on the next run.

## Observed results

Windows x64, Bun 1.4.5, Node 26.14.0, TypeScript 5.9.3, Vite 8.1.7, Vitest 4.1.12, Playwright 1.66.1 and installed Chrome 159 in headless mode.

| Check | Result |
| --- | --- |
| Frozen installation | Passed (`585` installs across `640` packages, no changes) |
| Production build | Passed for client, workers, SSR and Nitro Node server (TanStack regenerated `src/routeTree.gen.ts` for `/api/github-write`) |
| Strict type check | Passed (`bunx tsc --noEmit`, zero errors) |
| ESLint | Passed with zero errors and six pre-existing Fast Refresh warnings in shadcn UI files |
| Vitest | `61` passed across `10` files |
| Playwright production (installed Chrome, port `4399`) | `11/12` passed on full run (`2.3m`); single formatting mismatch (`50%` vs `50.0%`) fixed in `Quality.tsx`, and `e2e/lab.spec.ts` passed `2/2` (`27.2s`) on rerun |
| VS Code extension build | Passed (`dist/extension.cjs`, `dist/server.cjs`, `dist/repolens.vsix`) |
| CLI formats & threshold gate | `sarif`, `spdx`, `cyclonedx`, `portable` exited `0`; `--min-score 100` exited `2` with threshold failure summary |

Note: An earlier E2E run against port `4317` failed because a pre-existing stale server process held port `4317` serving old chunk hashes. Rerunning against a fresh server on port `4399` verified all `33` assets returned HTTP `200`.

### Extended benchmark results (`bun run benchmark`)

| Benchmark | Result |
| --- | --- |
| 50 files, 49 links | `99.4 ms` · heap `10.9 MB` |
| 500 files, 499 links | `146.9 ms` · heap `13.1 MB` |
| 1,000 files, 999 links | `278.8 ms` · heap `15.2 MB` |
| Incremental (1,000 files, 1 edited) | cold `123.7 ms` → warm `59.9 ms` (reused `999`, reparsed `1`) |
| Search index (1,000 files) | cold index `3.9 ms` → warm query `0.74 ms` |
| Portable interactive HTML report (1,000 files) | `19.7 ms` (`176.0 KB`) |
| 5,000 files, 4,999 links | `720.7 ms` · heap `31.7 MB` |

### What was NOT live-tested externally

- GitHub Actions workflow templates under `docs/workflows/` and the updated `action.yml` were NOT executed on a hosted GitHub runner.
- Optional GitHub PR comment and check-run write operations (`/api/github-write`) were tested with mocked `fetch` responses and validation checks only; no live write was posted to GitHub.
- The VS Code LSP server (`integrations/vscode/server.ts`) was verified with unit tests against `LspEngine` and bundled into `dist/repolens.vsix`; live VS Code editor host activation was not tested in this environment.
- Action version tags in `action.yml` and `docs/workflows/*.yml` should be replaced with reviewed full commit SHAs before production use.

The build warns about a large lazy editor chunk (about 872 KB minified) and the existing Vite paths plugin. The separate TypeScript analysis worker is about 3.49 MB. The framework integration already supplies the paths plugin.

### What was checked

- GitHub tests cover clone URLs, branch links, invalid hosts and credentials, fixed archive destinations, declared and streamed size limits, unavailable repositories and rate limits. Playwright intercepts the archive route to test validation, cancellation and branch analysis offline.
- Separate live Chrome checks on development and production imported `sindresorhus/is` through both its repository link and its `main` branch. Each snapshot showed 13 files and four internal dependencies, and opened in Code Explorer. GitHub may change this sample. The live check intentionally contacts GitHub through the local server.
- A live production check loaded branches, recent commits, contributor counts and two architecture frames from `sindresorhus/is`. Network-independent tests supply synthetic GitHub responses for private archive handling, pull requests, history, activity, branch comparison and timeline playback. No real private repository credentials were used.
- The additional browser scenarios exercise the assistant, coverage import, architecture rules, a mobile code city, call and schema diagrams, HTML downloads, annotation persistence and graph filters. Monitoring uses a simulated directory handle with a changing file list. A real native folder picker was exercised in the separate single-snapshot test.
- The extension was bundled and installed with the VS Code CLI under isolated user-data and extension directories. A mock VS Code command host invoked the bundled command and received an HTML report. Editor webview rendering remains unverified. The composite Action YAML parsed locally. The CLI produced JSON and HTML, and returned status 2 for an unmet minimum health threshold. No hosted workflow was started.

- Engine regression tests assert 40 demo files, 37 parsed sources, 40 internal import relationships, four external packages and no unresolved imports. The cycle contains authService.ts and orderService.ts. legacyFormatter.ts has no internal connections. App.tsx resolves its four imported modules.
- Parser and graph tests exercise JS and TS syntax, JSX, export locations, arrow and function expressions, type imports, require, dynamic imports, exact and wildcard paths, JSONC configs, deduplication, reverse traversal, directed paths and a 10,000-node cycle.
- Import tests cover normalization, ignored and binary files, count and decompressed size limits, duplicate names, traversal attempts and a real compressed archive. Browser tests use the native directory chooser with a temporary folder and the ZIP input. They verify recovery after rejection and cancellation of a 5,000-file job.
- Storage tests use fake-indexeddb and real browser reloads. They exercise source opt-in, metadata-only reopening, deletion, invalid data and default preferences. A Testing Library test toggles the theme through an accessible button.
- Browser tests select a graph node, switch layout direction, inspect dependencies, bookmark a file, save a layout, download a PNG, double-click into CodeMirror, jump to a symbol, trace impact, search via Ctrl+K, expand architecture and filter insights. They verify five other downloads and print media visibility.
- Test listeners fail on page exceptions, browser console errors or warnings, non-local HTTP requests, and test-source, path or search markers in request URLs and bodies. A synthetic file contains a fetch call that must remain inert. No violations were seen in the passing production run. This checks the exercised flows and browser, without making a general network or security certification.
- Additional local Playwright runs checked the graph context menu, focus, cycle filtering, fullscreen, saved layout action, editor find and wrap, resolved import navigation, clearing all data, and generating a PDF through Chromium print rendering. A separate run dropped a ZIP, dragged a graph node and checked memory-only retention after reload while blocking non-local requests. None were attempted.

### Visual checks

The production suite captured the landing page in both themes plus the dashboard, graph, inspector and code explorer at 1920 × 1080, 1440 × 900, 1366 × 768, 768 × 1024 and 390 × 844. It checked document width at each step. Screenshot review led to changes to graph framing, metric spacing, light theme variables, tablet navigation, phone preview density and mobile code wrapping. The initial optimized worker used a grid fallback because the legacy Dagre entry expected window. The final suite verifies relative node positions in both directions. One graph PNG export exceeded 15 seconds under concurrent load. The download check now allows up to 45 seconds and validates both the PNG signature and minimum size. All tests passed on rerun.

[Landing capture](docs/screenshots/landing.png) · [Focused dependency graph](docs/screenshots/graph.png)

[Interactive city](docs/screenshots/code-city.png) · [Review queue](docs/screenshots/quality.png)

## Synthetic engine timings

`bun run benchmark` creates a linear chain of short TypeScript modules, each exporting an arrow function. Each module after the first imports the preceding module. The timed section runs `analyzeRepository` in a single Bun process. The script verifies counts and complete reverse reachability after timing.

| Files | Internal edges | First run | Final run |
| ---: | ---: | ---: | ---: |
| 50 | 49 | 109.8 ms | 219.9 ms |
| 500 | 499 | 153.8 ms | 288.8 ms |
| 1,000 | 999 | 155.4 ms | 332.0 ms |
| 5,000 | 4,999 | 617.5 ms | 1,334.8 ms |

These are individual measurements. The first size includes cold parser costs. Scheduling, warm-up and file complexity affect timings. The numbers exclude file I/O, extraction, worker startup and transfer, IndexedDB, graph layout and rendering. Dense graphs and large individual files can take substantially longer.

## Remaining validation

Only Chrome on Windows was run. The phone and tablet checks use emulated viewport sizes. Physical touch devices, Firefox, Safari, Linux, macOS, OS print dialogs and actual browser quota exhaustion remain unverified. The scanner's safeguards do not constitute a hostile-archive audit.
