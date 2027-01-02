# RepoLens

**Understand your codebase. Visually.**

Explore a repository in your browser without an account, API key or cloud database. Start with a folder, a ZIP, a public GitHub repository or the bundled storefront. Follow a dependency to its source, see which modules rely on it, and export the findings.

![RepoLens landing page with the live storefront graph](docs/screenshots/landing.png)
![RepoLens CI](https://github.com/The-ChandanKV/Repolens/actions/workflows/ci.yml/badge.svg)

## Run locally

Use Bun and a current Node.js release. This checkout was exercised with Bun 1.4.5 and Node 26.14.0 on Windows. Install dependencies in the **RepoLens checkout only**. Imported projects need no installation.

```sh
git clone https://github.com/The-ChandanKV/Repolens.git
cd Repolens
bun install --frozen-lockfile
bun run dev
```

Open [the local app](http://127.0.0.1:5173/). Select **Explore Live Demo** to try the sample, or **Open a Repository** to select a folder, ZIP or GitHub project. For an existing checkout, skip the clone and change into that directory. The new implementation must be present in your checkout.

### Import from GitHub

In the [workspace](http://127.0.0.1:5173/workspace), paste a public URL such as `https://github.com/sindresorhus/is` or type `sindresorhus/is` under **Import from GitHub**. Select **Import repository** or press Enter. A repository link opens a snapshot of the default branch. To choose a branch, paste its link, such as `https://github.com/sindresorhus/is/tree/main`.

Downloads require internet access. The archive size limit in Settings applies, and you can cancel during download or analysis. For private repositories, select a local folder or ZIP, or expand **Private repository access** on localhost and supply a fine-grained read-only token for the selected repository. Keep tokens out of URLs. The local server uses the token to request GitHub data. **Changes → GitHub access** lets you clear or replace it. Reloading the page clears tokens, while saved analysis can remain in the browser.

Open **Changes** after importing a GitHub project to refresh its snapshot, compare branches and commit IDs, analyze a pull request by number, explore contributors or play the architecture timeline. Each revision requires a download. The timeline processes up to eight commits sequentially. **Compare projects** also works offline with two saved analyses.

### Windows PowerShell

After installing Bun and Node, open a fresh terminal and check that both are on PATH.

```powershell
bun --version
node --version
Set-Location -LiteralPath 'C:\Users\User\Desktop\RepoLens'
bun install --frozen-lockfile
bun run dev --host 127.0.0.1 --port 5173
```

Use localhost or loopback so browser APIs such as the clipboard are available. Folder selection depends on the browser's directory picker. Use ZIP if directory selection or drag and drop is unavailable.

### Local production build

```sh
bun run build
HOST=127.0.0.1 PORT=4317 bun run start
```

In PowerShell, set the two variables for the process before starting the server.

```powershell
$env:HOST = '127.0.0.1'
$env:PORT = '4317'
bun run start
```

Keep the local server running. After installation, local folders, ZIPs and the demo work offline. The build includes fonts, editor languages, the TypeScript parser, worker scripts and visualization libraries. A local HTTP server still serves lazy chunks and routes. There is no standalone file-URL mode or service worker.

## Explore a project

| View | What you can do |
| --- | --- |
| Overview | Inspect file and line counts, languages, charts, packages, warnings and connected modules. |
| Dependency Graph | Drag nodes, pan, zoom, Shift-select, filter, switch direction, inspect a file or right-click for actions. Arrows point from importer to target. Double-click opens source. |
| Architecture | Group by folder, module or inferred layer. Expand groups, inspect cross-group counts and download SVG or Mermaid. |
| Code Explorer | Search the virtual file tree, pin bookmarks, open tabs and select symbols or imports. The editor is read-only. |
| Impact Analysis | Follow reverse dependencies by depth. Expand a row to see its import path to the changed file. |
| Code Insights | Review cycles, coupling, large files, missing imports and possible isolation or unused exports. Inspect the evidence before acting. |
| Changes | Compare snapshots with a color-coded dependency map. Select a change type to filter the file list. Inspect new cycles and dependency version changes. |
| Quality | Review health, debt, duplicate code and complexity. Run local security checks (heuristic indicators requiring review) with source-to-sink taint paths. Inspect direct/transitive dependencies, import offline advisories, export SPDX 2.3 and CycloneDX 1.5 SBOMs. Import/export SARIF 2.1.0 with stable fingerprints. Track quality history trends across snapshots/commits. Import LCOV, Cobertura XML, Istanbul JSON, JUnit XML, or Vitest/Jest JSON test/coverage reports. |
| Visualizations | Rotate the file city, inspect complexity, follow function calls and entry paths, and view API, database, Entry → API → DB flow and workspace connections. |
| Assistant | Ask about a file, its consumers or cycles. Generate a reading guide, refactoring suggestions and a README locally. The assistant combines a small intent classifier with ranked evidence and templates. |
| Search | Find files, directories, top-level declarations, exports and text with cached indexing. Use Ctrl+K or Cmd+K for commands and navigation. |
| Reports | Download a standalone HTML report, portable interactive redacted HTML report, SARIF 2.1.0, SPDX 2.3 / CycloneDX 1.5 SBOM, quality history JSON, JSON, CSV, Markdown, Mermaid and SVG or use browser printing for PDF. For a PNG, open the graph and use **Download PNG**. |
| Settings | Choose appearance, motion, editor size, layout defaults, thresholds, import limits and local retention. |

![Dependency map and file inspector](docs/screenshots/graph.png)

[Explore the code city screenshot](docs/screenshots/code-city.png) · [Review the quality dashboard screenshot](docs/screenshots/quality.png)

Use **Dependency Graph → Filters → Save view** to name the current filters, direction, focus and previously saved positions. Use **Save layout** before saving a view to include manual node moves. In the graph or editor inspector, expand **Add annotation** to write a file note. Save an empty note to remove it. Notes and views follow the project storage preference.

On browsers offering a directory handle, **Workspace → Watch folder** checks names, modification times and sizes every five seconds while the project is open. Use **Stop** in the status bar to release the handle. Reloading also ends monitoring. Use the regular folder picker for a single snapshot.

## Language coverage

| Level | Formats |
| --- | --- |
| AST, symbols and static imports | JS, JSX, TS, TSX, MJS, CJS, MTS, CTS (TypeScript compiler) |
| Token-aware structured parser (imports, multiline trees, aliases, visibility, complexity, calls) | Python, Java, C, C++, Go, Rust, C#, PHP, Kotlin |
| Schema relationships | SQL CREATE TABLE and Prisma models with explicit relations |
| Manifests & lockfiles | `package.json`, `package-lock.json`, `yarn.lock`, `requirements.txt`, `pyproject.toml`, `Cargo.toml`, `Cargo.lock`, `go.mod`, `composer.json`, `composer.lock` |
| Source, search and metadata | HTML, CSS, SCSS, JSON, Markdown, YAML, Go module descriptors |

The TypeScript compiler parses syntax without executing project code. Resolution checks relative paths, extension and index candidates, and nearby JSONC tsconfig or jsconfig mappings. An iterative graph traversal finds strongly connected groups. Breadth-first search computes reverse reachability and shortest directed paths. See [Architecture](ARCHITECTURE.md) for counting rules and limitations.

## Privacy and retention

- Imported files go to a dedicated browser worker. RepoLens never runs imported code or installs its dependencies. There are no analysis requests, cloud logins, remote fonts or application analytics.
- Analysis metadata is saved in IndexedDB by default. It includes repository names, paths, symbols, import strings, issue evidence, bookmarks and saved graph positions. Treat it as sensitive.
- Raw source stays in the current tab's memory by default. After refresh, metadata remains available and the code view offers re-import. **Remember source files** opts into local source persistence. Turning it off removes stored source copies. The bundled demo is always reconstructable.
- Settings, projects and storage quotas are scoped to the browser profile and origin. The development and production ports have separate stores. Use **Clear all application data** on a shared computer. Browser storage is not an encrypted vault.
- When you request a GitHub operation, the local server reads the requested snapshot or history from GitHub. It discards link queries and fragments. Private tokens are held in tab memory per repository and sent to the local server for GitHub API requests. No login is required for local or public projects.
- Analysis metadata also includes content fingerprints, call names, detected API routes, database table names, license information, notes and custom rules. Do not put secrets in annotations. Check reports before sharing.
- Reports omit source bodies. Paths and names can still reveal private information. Review downloads before sharing.

## Development and tests

| Command | Purpose |
| --- | --- |
| `bun run dev` | Start Vite with TanStack Start and file route generation |
| `bun run build` | Build client, workers and local Nitro Node server |
| `bun run start` | Serve an existing production build |
| `bunx tsc --noEmit` | Strict type checks for application, tests and scripts |
| `bun run lint` | ESLint and Prettier checks |
| `bun run test` | Vitest and Testing Library |
| `bunx playwright install chromium` | Install the browser for end-to-end tests if needed |
| `bun run test:e2e` | Run Playwright against the local dev server |
| `bun run benchmark` | Analyze the four synthetic repositories |
| `bun run analyze ./src` | Run the command-line scanner on a folder |
| `bun run extension` | Bundle the VS Code extension to `dist/repolens.vsix` |

See [Testing](TESTING.md) for the installed-Chrome alternative and measured results.

## CLI, VS Code and continuous integration

Run from this trusted RepoLens checkout. Pass the target folder as an argument. The CLI reads files without following symbolic links. It uses the same analysis, scoring and report logic as the web app.

```sh
bun run analyze ./src
bun run analyze ./src --format json
bun run analyze ./src --format sarif --out repolens.sarif
bun run analyze ./src --format spdx --out sbom.spdx.json
bun run analyze ./src --format cyclonedx --out sbom.cdx.json
bun run analyze ./src --format portable --redact-paths --redact-metadata --interactive --out share.html
bun run analyze ./src --rules rules.json --min-score 70 --max-cycles 2 --max-security-high 0
bun run analyze ./src --cache .repolens-cache.json --history history.json --history-out history.json
bun run analyze ./src --advisories advisories.json --coverage lcov.info --sarif external.sarif
bun run extension
```

Output files must be new. Any missed threshold (`--min-score`, `--max-debt`, `--max-cycles`, `--max-security-high`, `--max-complexity`, `--max-unresolved`, `--min-coverage`) returns exit code 2 and still produces a report. Other errors return 1.

In VS Code choose **Extensions → Install from VSIX**, select `dist/repolens.vsix`. In a **trusted** local workspace, RepoLens starts a local stdio Language Server Protocol (`server.cjs`) providing diagnostics, hover details, go to definition, find references, code actions, multi-root workspace support, incremental updates, request cancellation, **RepoLens: Preview Dependencies & Dependents**, and **RepoLens: Analyze Workspace**. Untrusted workspaces disable both the LSP server and commands.

Copy-paste opt-in CI workflow templates live under `docs/workflows/`:
- `pr-check.yml`: PR quality threshold gate (`permissions: contents: read`)
- `sarif-upload.yml`: Opt-in SARIF 2.1.0 upload to GitHub Code Scanning (`security-events: write`)
- `scheduled-refresh.yml`: Manual/scheduled SBOM and quality history snapshot refresh

Replace action version tags with reviewed full commit SHAs before enabling in production. Optional GitHub PR comment / check-run posting is strictly opt-in behind same-origin loopback checks and explicit confirmation per write.

The [composite GitHub Action](action.yml) works with a trusted checkout of this analyzer and a separate source checkout. For a manual run, put the following steps in a Linux job with read-only repository access. Check out the analyzer at a trusted revision under `tools/repolens` and the repository to analyze under `source`. The action installs the analyzer's locked dependencies with lifecycle scripts disabled. The HTML stays on the runner unless you explicitly add an artifact upload.

```yaml
- name: Check project health
  uses: ./tools/repolens
  with:
    directory: source
    min-score: '70'
    report: repolens.html
```

## How the app fits together

```mermaid
flowchart LR
  Picker[Folder or ZIP] --> Worker[Browser worker]
  GitHub[GitHub archive] --> Relay[Local server] --> Worker
  Demo[Bundled demo] --> Worker
  Worker --> Scanner[Validate and decode]
  Scanner --> Parser[TypeScript AST]
  Parser --> Graph[Resolve imports and compute metrics]
  Graph --> State[Zustand]
  State <--> DB[(Dexie / IndexedDB)]
  State --> Views[React / TanStack Router]
  Views <--> Layout[Dagre worker]
  Views --> Files[Local downloads]
```

React 19, TypeScript, TanStack Start, Vite, Tailwind v4, shadcn/ui and Lucide provide the interface. React Flow and Recharts render graphs and charts. CodeMirror, TanStack Virtual, fflate and html-to-image handle source browsing, large lists, ZIPs and PNG export.

| Location | Responsibility |
| --- | --- |
| `src/routes` | File-based routes and root boundary |
| `src/components`, `src/styles` | Product views, shared controls and theme styles |
| `src/engine` | Scanner, syntax analysis, resolver, graph algorithms and metrics |
| `src/workers` | Analysis and layout worker entry points |
| `src/services`, `src/stores` | Import, search, storage, exports and client state |
| `src/types`, `src/fixtures` | Contracts and the storefront fixture |
| `src/test`, `e2e`, `scripts` | Tests and benchmark |

## Limits and roadmap

Computed imports, package export conditions, inherited TypeScript configurations and framework conventions may need manual review. The graph progressively reveals large result sets. Browser memory, storage quotas and canvas sizes limit very large imports and exports. Static impact is an estimate. It cannot establish runtime behavior or prove an export is unused.

Future work includes compiler-backed resolution for more languages, incremental reanalysis and broader cross-browser profiling.

## Contributing

Contributions are welcome!

- Found a bug? Open an issue.
- Have an idea? Submit a feature request.
- Want to contribute? Check issues labelled `good first issue`.

Please read [CONTRIBUTING.md](CONTRIBUTING.md) before submitting a pull request.
