<div align="center">

# 🔍 RepoLens

### Understand your codebase. Visually.

[![CI](https://github.com/The-ChandanKV/Repolens/actions/workflows/ci.yml/badge.svg)](https://github.com/The-ChandanKV/Repolens/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind-v4-06B6D4?logo=tailwindcss&logoColor=white)
![Bun](https://img.shields.io/badge/Bun-1.4.5-000000?logo=bun&logoColor=white)
![Local first](https://img.shields.io/badge/Local--first-no_API_keys-7C3AED)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-22C55E)](CONTRIBUTING.md)

**Explore any repository in your browser. No account, no API key, no cloud database.**

[🚀 Quick start](#-quick-start) &nbsp;•&nbsp;
[✨ Features](#-explore-a-project) &nbsp;•&nbsp;
[📸 Screenshots](#-screenshots) &nbsp;•&nbsp;
[🔒 Privacy](#-privacy-and-retention) &nbsp;•&nbsp;
[💻 CLI & CI](#-cli-vs-code-and-ci) &nbsp;•&nbsp;
[🤝 Contribute](#-contributing)

</div>

<br>

<table>
<tr>
<td width="33%" align="center" valign="top"><h3>📂 Bring any code</h3>A folder, a ZIP, a public GitHub repo or the bundled demo storefront.</td>
<td width="33%" align="center" valign="top"><h3>🕸️ See connections</h3>Follow a dependency to its source and see which modules rely on it.</td>
<td width="33%" align="center" valign="top"><h3>💥 Predict impact</h3>Trace reverse dependencies before you change a file.</td>
</tr>
<tr>
<td align="center" valign="top"><h3>🛡️ Check quality</h3>Health, debt, duplicates, complexity and heuristic security checks.</td>
<td align="center" valign="top"><h3>📤 Export findings</h3>HTML, SARIF, SBOM, JSON, CSV, Markdown, Mermaid and SVG.</td>
<td align="center" valign="top"><h3>🔒 Stay private</h3>Imported code is never executed, and analysis runs on your machine.</td>
</tr>
</table>

## 📸 Screenshots

<div align="center">
<img src="docs/screenshots/landing.png" alt="RepoLens landing page with the live storefront graph" width="100%">
<sub><b>Landing page</b> with the live storefront graph</sub>
</div>

<br>

<table>
<tr>
<td width="33%" align="center"><a href="docs/screenshots/graph.png"><img src="docs/screenshots/graph.png" alt="Dependency map and file inspector"></a><br><sub><b>Dependency map</b> and inspector</sub></td>
<td width="33%" align="center"><a href="docs/screenshots/code-city.png"><img src="docs/screenshots/code-city.png" alt="Code city visualization"></a><br><sub><b>Code city</b></sub></td>
<td width="33%" align="center"><a href="docs/screenshots/quality.png"><img src="docs/screenshots/quality.png" alt="Quality dashboard"></a><br><sub><b>Quality</b> dashboard</sub></td>
</tr>
</table>

## 🚀 Quick start

> [!NOTE]
> You need [Bun](https://bun.sh) and a current [Node.js](https://nodejs.org) release (exercised with Bun 1.4.5 and Node 26.14.0 on Windows). Install dependencies in the **RepoLens checkout only**. Imported projects need no installation.

```sh
git clone https://github.com/The-ChandanKV/Repolens.git
cd Repolens
bun install --frozen-lockfile
bun run dev
```

Then open **http://127.0.0.1:5173/** and choose:

| Button | What happens |
| --- | --- |
| **▶ Explore Live Demo** | Try the sample storefront |
| **📂 Open a Repository** | Select a folder, ZIP or GitHub project |

<details>
<summary><b>🐙 Import from GitHub (public and private)</b></summary>
<br>

In the [workspace](http://127.0.0.1:5173/workspace), paste a public URL such as `https://github.com/sindresorhus/is`, or type `sindresorhus/is` under **Import from GitHub**. Select **Import repository** or press <kbd>Enter</kbd>.

- A repository link opens a snapshot of the default branch.
- To choose a branch, paste its link, such as `https://github.com/sindresorhus/is/tree/main`.
- Downloads require internet access. The archive size limit in Settings applies, and you can cancel during download or analysis.
- For private repositories, select a local folder or ZIP, or expand **Private repository access** on localhost and supply a fine-grained read-only token for the selected repository.
- The local server uses the token to request GitHub data. **Changes → GitHub access** lets you clear or replace it. Reloading the page clears tokens, while saved analysis can remain in the browser.

> [!WARNING]
> Keep tokens out of URLs.

Open **Changes** after importing to refresh the snapshot, compare branches and commit IDs, analyze a pull request by number, explore contributors or play the architecture timeline. Each revision requires a download. The timeline processes up to eight commits sequentially. **Compare projects** also works offline with two saved analyses.

</details>

<details>
<summary><b>🪟 Windows PowerShell</b></summary>
<br>

After installing Bun and Node, open a fresh terminal and check that both are on PATH.

```powershell
bun --version
node --version
Set-Location -LiteralPath 'C:\path\to\RepoLens'
bun install --frozen-lockfile
bun run dev --host 127.0.0.1 --port 5173
```

Use localhost or loopback so browser APIs such as the clipboard are available. Folder selection depends on the browser's directory picker. Use ZIP if directory selection or drag and drop is unavailable.

</details>

<details>
<summary><b>📦 Local production build</b></summary>
<br>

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

Keep the local server running. After installation, local folders, ZIPs and the demo work offline. The build includes fonts, editor languages, the TypeScript parser, worker scripts and visualization libraries. A local HTTP server still serves lazy chunks and routes. There is no standalone file-URL mode or service worker.

</details>

## ✨ Explore a project

| View | What you can do |
| :--- | :--- |
| 📊 **Overview** | Inspect file and line counts, languages, charts, packages, warnings and connected modules. |
| 🕸️ **Dependency Graph** | Drag nodes, pan, zoom, <kbd>Shift</kbd>-select, filter, switch direction, inspect a file or right-click for actions. Arrows point from importer to target. Double-click opens source. |
| 🏛️ **Architecture** | Group by folder, module or inferred layer. Expand groups, inspect cross-group counts and download SVG or Mermaid. |
| 🧭 **Code Explorer** | Search the virtual file tree, pin bookmarks, open tabs and select symbols or imports. The editor is read-only. |
| 💥 **Impact Analysis** | Follow reverse dependencies by depth. Expand a row to see its import path to the changed file. |
| 💡 **Code Insights** | Review cycles, coupling, large files, missing imports and possible isolation or unused exports. Inspect the evidence before acting. |
| 🔀 **Changes** | Compare snapshots with a color-coded dependency map. Filter by change type. Inspect new cycles and dependency version changes. |
| ✅ **Quality** | Health, debt, duplicates, complexity, security, SBOMs, SARIF and coverage. [Details below](#-quality-toolkit). |
| 🏙️ **Visualizations** | Rotate the file city, inspect complexity, follow function calls and entry paths, and view API, database, Entry → API → DB flow and workspace connections. |
| 🤖 **Assistant** | Ask about a file, its consumers or cycles. Generate a reading guide, refactoring suggestions and a README locally, using a small intent classifier with ranked evidence and templates. |
| 🔍 **Search** | Find files, directories, top-level declarations, exports and text with cached indexing. <kbd>Ctrl</kbd>+<kbd>K</kbd> or <kbd>Cmd</kbd>+<kbd>K</kbd> for commands and navigation. |
| 📑 **Reports** | Standalone HTML, portable interactive redacted HTML, SARIF 2.1.0, SPDX 2.3 / CycloneDX 1.5 SBOM, quality history JSON, JSON, CSV, Markdown, Mermaid, SVG, or browser print to PDF. For PNG, open the graph and use **Download PNG**. |
| ⚙️ **Settings** | Appearance, motion, editor size, layout defaults, thresholds, import limits and local retention. |

### 🔬 Quality toolkit

- **Score and trends:** health, debt, duplicate code and complexity, with history tracked across snapshots and commits.
- **Security:** local heuristic checks with source-to-sink taint paths. These are indicators that require review.
- **Supply chain:** direct and transitive dependencies, offline advisory import, SPDX 2.3 and CycloneDX 1.5 SBOM export.
- **Interchange:** SARIF 2.1.0 import and export with stable fingerprints.
- **Tests:** import LCOV, Cobertura XML, Istanbul JSON, JUnit XML or Vitest/Jest JSON reports.

> [!TIP]
> Use **Dependency Graph → Filters → Save view** to name the current filters, direction, focus and saved positions. Use **Save layout** first to include manual node moves. In the graph or editor inspector, expand **Add annotation** to write a file note (save an empty note to remove it). Notes and views follow the project storage preference.

> [!TIP]
> On browsers offering a directory handle, **Workspace → Watch folder** checks names, modification times and sizes every five seconds while the project is open. Use **Stop** in the status bar to release the handle. Reloading also ends monitoring. Use the regular folder picker for a single snapshot.

## 🌐 Language coverage

| Level | Formats |
| :--- | :--- |
| 🟢 **AST, symbols and static imports** | `JS` `JSX` `TS` `TSX` `MJS` `CJS` `MTS` `CTS` (TypeScript compiler) |
| 🔵 **Token-aware structured parser** (imports, multiline trees, aliases, visibility, complexity, calls) | `Python` `Java` `C` `C++` `Go` `Rust` `C#` `PHP` `Kotlin` |
| 🟣 **Schema relationships** | SQL `CREATE TABLE` and Prisma models with explicit relations |
| 🟠 **Manifests and lockfiles** | `package.json` `package-lock.json` `yarn.lock` `requirements.txt` `pyproject.toml` `Cargo.toml` `Cargo.lock` `go.mod` `composer.json` `composer.lock` |
| ⚪ **Source, search and metadata** | HTML, CSS, SCSS, JSON, Markdown, YAML, Go module descriptors |

The TypeScript compiler parses syntax without executing project code. Resolution checks relative paths, extension and index candidates, and nearby JSONC `tsconfig` or `jsconfig` mappings. An iterative graph traversal finds strongly connected groups. Breadth-first search computes reverse reachability and shortest directed paths. See [Architecture](ARCHITECTURE.md) for counting rules and limitations.

## 🏗️ How the app fits together

```mermaid
flowchart LR
  Picker([📂 Folder or ZIP]) --> Worker
  GitHub([🐙 GitHub archive]) --> Relay[Local server] --> Worker
  Demo([🛍️ Bundled demo]) --> Worker
  subgraph Browser[🌐 Your browser]
    Worker[Browser worker] --> Scanner[Validate and decode]
    Scanner --> Parser[TypeScript AST]
    Parser --> Graph[Resolve imports and compute metrics]
    Graph --> State[Zustand]
    State <--> DB[(Dexie / IndexedDB)]
    State --> Views[React / TanStack Router]
    Views <--> Layout[Dagre worker]
  end
  Views --> Files([📤 Local downloads])
  classDef input fill:#0c222b,stroke:#22d3ee,color:#fff
  classDef core fill:#1c1533,stroke:#a78bfa,color:#fff
  classDef output fill:#0d2422,stroke:#2dd4bf,color:#fff
  class Picker,GitHub,Demo input
  class Relay,Worker,Scanner,Parser,Graph,State,DB,Views,Layout core
  class Files output
```

**Stack:** React 19, TypeScript, TanStack Start, Vite, Tailwind v4, shadcn/ui and Lucide for the interface. React Flow and Recharts for graphs and charts. CodeMirror, TanStack Virtual, fflate and html-to-image for source browsing, large lists, ZIPs and PNG export.

<details>
<summary><b>🗂️ Project structure</b></summary>
<br>

| Location | Responsibility |
| --- | --- |
| `src/routes` | File-based routes and root boundary |
| `src/components`, `src/styles` | Product views, shared controls and theme styles |
| `src/engine` | Scanner, syntax analysis, resolver, graph algorithms and metrics |
| `src/workers` | Analysis and layout worker entry points |
| `src/services`, `src/stores` | Import, search, storage, exports and client state |
| `src/types`, `src/fixtures` | Contracts and the storefront fixture |
| `src/test`, `e2e`, `scripts` | Tests and benchmark |

</details>

## 🔒 Privacy and retention

> [!IMPORTANT]
> Imported files go to a dedicated browser worker. **RepoLens never runs imported code or installs its dependencies.** There are no analysis requests, cloud logins, remote fonts or application analytics.

| Data | What happens to it |
| :--- | :--- |
| **Analysis metadata** | Saved in IndexedDB by default: repository names, paths, symbols, import strings, issue evidence, bookmarks, graph positions, content fingerprints, call names, API routes, database table names, license information, notes and custom rules. Treat it as sensitive. |
| **Raw source** | Stays in the current tab's memory by default. After refresh, metadata remains and the code view offers re-import. **Remember source files** opts into local persistence; turning it off removes stored copies. The bundled demo is always reconstructable. |
| **GitHub requests** | The local server reads the requested snapshot or history. It discards link queries and fragments. No login is required for local or public projects. |
| **Private tokens** | Held in tab memory per repository and sent to the local server for GitHub API requests. |
| **Reports** | Omit source bodies. Paths and names can still reveal private information, so review before sharing. |

Settings, projects and storage quotas are scoped to the browser profile and origin, so development and production ports have separate stores. Use **Clear all application data** on a shared computer. Browser storage is not an encrypted vault. Do not put secrets in annotations.

## 💻 CLI, VS Code and CI

### Command line

Run from this trusted RepoLens checkout and pass the target folder as an argument. The CLI reads files without following symbolic links, and uses the same analysis, scoring and report logic as the web app.

```sh
bun run analyze ./src                      # quick scan
bun run analyze ./src --format json
bun run analyze ./src --format sarif --out repolens.sarif
```

<details>
<summary><b>More CLI recipes: SBOMs, thresholds, coverage, redaction</b></summary>
<br>

```sh
bun run analyze ./src --format spdx --out sbom.spdx.json
bun run analyze ./src --format cyclonedx --out sbom.cdx.json
bun run analyze ./src --format portable --redact-paths --redact-metadata --interactive --out share.html
bun run analyze ./src --rules rules.json --min-score 70 --max-cycles 2 --max-security-high 0
bun run analyze ./src --cache .repolens-cache.json --history history.json --history-out history.json
bun run analyze ./src --advisories advisories.json --coverage lcov.info --sarif external.sarif
```

Output files must be new. Thresholds are `--min-score`, `--max-debt`, `--max-cycles`, `--max-security-high`, `--max-complexity`, `--max-unresolved` and `--min-coverage`.

| Exit code | Meaning |
| :---: | :--- |
| `1` | Other errors |
| `2` | A threshold was missed (a report is still produced) |

</details>

### VS Code extension

```sh
bun run extension   # builds dist/repolens.vsix
```

Choose **Extensions → Install from VSIX** and select `dist/repolens.vsix`. In a **trusted** local workspace, RepoLens starts a local stdio Language Server Protocol server (`server.cjs`) providing diagnostics, hover details, go to definition, find references, code actions, multi-root support, incremental updates, request cancellation, **RepoLens: Preview Dependencies & Dependents** and **RepoLens: Analyze Workspace**. Untrusted workspaces disable both the server and commands.

### Continuous integration

Copy-paste, opt-in workflow templates live in [`docs/workflows/`](docs/workflows):

| Template | Purpose |
| :--- | :--- |
| [`pr-check.yml`](docs/workflows/pr-check.yml) | PR quality threshold gate (`contents: read`) |
| [`sarif-upload.yml`](docs/workflows/sarif-upload.yml) | Opt-in SARIF 2.1.0 upload to GitHub Code Scanning (`security-events: write`) |
| [`scheduled-refresh.yml`](docs/workflows/scheduled-refresh.yml) | Manual or scheduled SBOM and quality history refresh |

Replace action version tags with reviewed full commit SHAs before enabling in production. Posting a GitHub PR comment or check run is strictly opt-in, behind same-origin loopback checks and explicit confirmation per write.

<details>
<summary><b>Use the composite GitHub Action</b></summary>
<br>

The [composite GitHub Action](action.yml) works with a trusted checkout of this analyzer and a separate source checkout. Put these steps in a Linux job with read-only repository access. Check out the analyzer at a trusted revision under `tools/repolens` and the repository to analyze under `source`. The action installs the analyzer's locked dependencies with lifecycle scripts disabled. The HTML stays on the runner unless you add an artifact upload.

```yaml
- name: Check project health
  uses: ./tools/repolens
  with:
    directory: source
    min-score: '70'
    report: repolens.html
```

</details>

## 🧪 Development and tests

| Command | Purpose |
| :--- | :--- |
| `bun run dev` | Start Vite with TanStack Start and file route generation |
| `bun run build` | Build client, workers and local Nitro Node server |
| `bun run start` | Serve an existing production build |
| `bunx tsc --noEmit` | Strict type checks for application, tests and scripts |
| `bun run lint` | ESLint and Prettier checks |
| `bun run test` | Vitest and Testing Library |
| `bunx playwright install chromium` | Install the browser for end-to-end tests |
| `bun run test:e2e` | Run Playwright against the local dev server |
| `bun run benchmark` | Analyze the four synthetic repositories |
| `bun run analyze ./src` | Run the command-line scanner on a folder |
| `bun run extension` | Bundle the VS Code extension |

See [Testing](TESTING.md) for the installed-Chrome alternative and measured results.

## 🚧 Limits and roadmap

**Current limits:** computed imports, package export conditions, inherited TypeScript configurations and framework conventions may need manual review. The graph progressively reveals large result sets. Browser memory, storage quotas and canvas sizes limit very large imports and exports. Static impact is an estimate: it cannot establish runtime behavior or prove an export is unused.

**Future work:**

- [ ] Compiler-backed resolution for more languages
- [ ] Incremental reanalysis
- [ ] Broader cross-browser profiling

## 🤝 Contributing

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) before submitting a pull request.

| 🐛 Found a bug? | 💡 Have an idea? | 🌱 Want to contribute? |
| :---: | :---: | :---: |
| [Open an issue](https://github.com/The-ChandanKV/Repolens/issues/new/choose) | [Request a feature](https://github.com/The-ChandanKV/Repolens/issues/new/choose) | [Good first issues](https://github.com/The-ChandanKV/Repolens/labels/good%20first%20issue) |

---

<div align="center">

**If RepoLens helps you understand a codebase, give it a ⭐**

Made by [Chandan K V](https://github.com/The-ChandanKV)

[⬆ Back to top](#-quick-start)

</div>
