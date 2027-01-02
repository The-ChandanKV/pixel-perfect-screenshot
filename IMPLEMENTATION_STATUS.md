# RepoLens implementation checklist

## Baseline
- [x] Audited the clean main checkout, Lovable instructions, routes, components, styles, server and reporting, Bun lock and configs, engine, demo and test setup.
- [x] Frozen install succeeded (535 packages). The baseline Vite/Nitro build passed because neither the broken demo fixture nor the engine was reachable from the sole placeholder route.
- [x] Identified unquoted lucide-react, unsupported compiler property access, incomplete symbol and alias resolution, recursive traversal, quadratic issue scans, metadata isolation false positives and Lovable client error forwarding.

## Implementation
- [x] Local JS/TS/JSX/TSX AST analysis, metadata languages, resolution, graphs, metrics, insights and cancellation
- [x] ZIP and folder picker/drop, validation, bounds, skips, progress and warnings
- [x] Public GitHub repository and branch import, streamed size limits, cancellation and local analysis
- [x] Private worker pipeline, Dexie storage, preferences, source opt-in, cleanup and recovery
- [x] RepoLens identity, local fonts, responsive themes, landing, live preview, features, FAQ and privacy
- [x] Workspace, recent projects, IDE navigation, resizable panels, status and shortcuts
- [x] Dashboard charts, summaries, lists and quick actions
- [x] File graph, layouts, navigation, filters, groups, inspector, context menu and persistence
- [x] Folder, module and heuristic architecture, expansion and exports
- [x] Read-only editor, file tree, tabs, bookmarks, import and symbol navigation
- [x] Change impact, depth, paths and affected file search
- [x] Insights, package comparison, evidence and recommendations
- [x] Global search, command palette and line navigation
- [x] Reports, JSON, CSV, SVG, PNG, Markdown, Mermaid and print
- [x] Appearance, graph, analysis, storage and privacy settings
- [x] Performance, lazy loading, virtualization and error states
- [x] Vitest, Testing Library, Playwright, network and console checks, five viewport reviews
- [x] Synthetic benchmarks at 50, 500, 1,000 and 5,000 files
- [x] Final frozen install, strict TypeScript, build, lint, test and documentation
- [x] GitHub history, contributors, sampled file authorship, branch and PR comparisons, snapshot refresh, private access and architecture playback
- [x] Local repository comparisons, multiple npm workspaces, monitored folder snapshots, saved graph filters and file notes
- [x] Quality score, debt queue, complexity, normalized duplication, reachability, project rules, LCOV import, version changes and license allowlist
- [x] Rotatable code city, complexity heatmap, calls, entry paths, database references, API routes and workspaces
- [x] Pattern-based language support for Python, Java, Go, Rust, C++, C#, PHP and Kotlin
- [x] Local extractive chat, file explanations, refactoring suggestions, README generation and onboarding guide
- [x] Standalone HTML reports, CLI, packaged VS Code extension and composite GitHub Action
- [x] Pull request review: line-by-line diff, rename detection (exact fingerprint & similarity), elevated dependency risk, review summary Markdown, and strictly opt-in confirmed GitHub write relay (`/api/github-write`)
- [x] SARIF 2.1.0 import/validation (path normalization, traversal rejection, evidence paths, dedupe) and export with line-shift-stable fingerprints
- [x] Quality history: metric/finding snapshots across commits, introduced/fixed/reopened/changed lifecycle diff (rename-aware), Recharts trend view, JSON/CSV export, and CLI/Action configurable thresholds (exit code `2`)
- [x] Local security checks (secrets with redaction, deserialization, injection, weak crypto, TLS bypass, JWT `none`, prototype pollution, SSRF), 1-hop cross-file heuristic taint tracing, multi-ecosystem manifest/lockfile inventory (npm, yarn, PyPI, Cargo, Go, Composer), offline advisory matching, SPDX 2.3 / CycloneDX 1.5 SBOM export, and SPDX license review classification
- [x] Upgraded token-aware structured parsers for Python, Java, Go, Rust, C, C++, C#, PHP, and Kotlin (multiline imports, aliases, PSR-4, visibility, match/control complexity, qualified calls) + monorepo `tsconfig.json` `extends` & workspace `exports` resolution, with explicit `analysisMode`/`confidence` labeling
- [x] Real stdio JSON-RPC 2.0 VS Code LSP integration (diagnostics, hover, definition, references, code actions, dependency previews, multi-root, incremental updates, cancellation, workspace trust enforcement) bundled into `dist/repolens.vsix`
- [x] Test-to-source map (LCOV, Cobertura XML, Istanbul/V8 JSON, JUnit XML, Vitest/Jest JSON), architecture dependency matrix heatmap, editable `forbid`/`allow-only` boundary rules, Entry → API → DB flow map, and saved/shareable base64url graph queries
- [x] Updated `action.yml` with multi-format outputs and threshold gates, plus opt-in workflow templates under `docs/workflows/` (`pr-check.yml`, `sarif-upload.yml`, `scheduled-refresh.yml`)
- [x] Content-hash incremental reanalysis (`src/engine/incremental.ts`), `WeakMap`-indexed search, portable interactive HTML report with configurable redaction (`src/engine/publication.ts`), and expanded benchmark profiling

## Verification log

The extended verification run completed with:
- `bun install --frozen-lockfile`: passed (`585` installs across `640` packages, no changes)
- `bunx tsc --noEmit`: passed with zero errors
- `bun run lint`: passed with zero errors and 6 pre-existing Fast Refresh warnings in shadcn UI files
- `bun run test`: `61/61` passed across `10` files (`engine`, `lab`, `github`, `storage`, `app-routing`, `languages`, `security`, `sarif`, `features`, `lsp`)
- `bun run benchmark`: `5000` files in `720.7 ms` (`31.7 MB` heap); incremental `1000` files (1 edited) improved from `123.7 ms` cold to `59.9 ms` warm; search warm query `0.74 ms`; portable report `19.7 ms`
- `bun run build`: passed (client, workers, SSR, Nitro Node server)
- `bun run extension`: bundled `extension.cjs`, `server.cjs`, and `dist/repolens.vsix`
- CLI smoke checks: `sarif`, `spdx`, `cyclonedx`, and `portable` exited `0`; `--min-score 100` exited `2`
- Playwright production (`http://127.0.0.1:4399`, installed Chrome): `11/12` passed on full run, single `50%` vs `50.0%` formatting mismatch fixed in `Quality.tsx`, and `e2e/lab.spec.ts` passed `2/2` on rerun

See [TESTING.md](TESTING.md) for details. No hosted GitHub Actions workflow, live GitHub write operation, or live VS Code editor host activation was performed.

## Release considerations

- Browser validation was limited to Chrome on Windows, with emulated phone and tablet sizes.
- Static analysis uses the TypeScript compiler for JS and TS families. Additional code languages use heuristic extraction. Layer labels, impact, matching routes, reachability and unused export suggestions are estimates.
- Layout uses batches of 120 nodes and a grid for very dense views. Large editor and analysis worker bundles are local.
- Source persistence is optional and scoped to the local browser origin. Offline use requires the local app server running.
- GitHub downloads need internet access. Optional private tokens are scoped to the tab and repository on loopback. Private access was exercised with mocks. The GitHub Action was checked locally and has not been run on a hosted runner.
- The assistant ranks local evidence with a small classifier and search index. It has no external or generative model dependency. Coverage requires LCOV data. License checks compare identifiers against an explicit policy.
- No push, deployment or database changes were performed.
