# RepoLens architecture

## Runtime boundary

TanStack Start renders public scaffolding and serves bundled assets. The browser initializes preferences and recent-project metadata, then opens the requested opaque project ID. File paths, symbol names and search queries are held in client state. Routes do not use these values in query strings, server loaders or form submissions. The root error boundary offers retry and home navigation. The old Lovable runtime reporting bridge was removed. The existing Vite integration owns framework plugins and has optional error loggers disabled. Nitro uses the Node server preset for local production runs.

## Import lifecycle

1. The workspace accepts a directory picker, a ZIP file, dropped filesystem entries, a GitHub repository or the bundled demo. Drop traversal drains directory-reader batches and honors cancellation.
2. An AbortController owns each import. The service sends Files or demo strings and a snapshot of analysis settings to a dedicated worker. Completion, failure and abort terminate the worker. Leaving the importer aborts the outstanding job.
3. The scanner rejects absolute paths, parent segments, drive prefixes, control characters and duplicate normalized paths. Paths use forward slashes and Unicode NFC. A shared outer folder is stripped once. ZIP filtering uses fflate's entry metadata before extraction. A ZIP stays in memory and is never unpacked to disk.
4. Default limits are 15,000 file entries, 1,500 KB per source, 100 MB of selected data and 250 MB each for archive input and advertised expanded size. The file count includes skipped file entries encountered during scanning. Units are decimal. Size, ignore, unsupported format, private-key and binary skips produce a summary. The scanner expects UTF-8.
5. Parsed results and source strings return through structured clone. Zustand holds current project state and session projects. Dexie writes analysis, bookmarks and positions when local saving is enabled. A quota or storage failure is surfaced and the project stays available in memory.

The scanner excludes common build outputs, dependency directories, environment files, key formats and minified scripts. No filter can reliably identify secrets inside arbitrary source text. Import limits and ignores apply when opening a new analysis. A new user import creates its own local project ID.

### Public GitHub archives

The browser normalizes the owner, repository and optional branch and discards URL query strings and fragments. It sends the identifier and archive size limit as headers in an empty POST to `/api/github`. The local TanStack server revalidates both headers and builds the archive URL on `codeload.github.com`. It uses HEAD for the default branch, omits credentials, rejects redirects and streams the response with caching disabled. The request has a two-minute timeout.

The server rejects oversized declared lengths. For streams of unknown length it forwards at most one byte beyond the limit so the browser can detect overflow. The browser checks the actual byte count, creates an in-memory ZIP file and hands it to the existing worker. Cancelling the job aborts the download or stops the worker. A GitHub import is a snapshot and has no background sync.

### Authenticated GitHub access and history

Optional read-only access is scoped to a repository slug in a tab-local map. The server accepts the Authorization header only on loopback with a matching Origin. The ZIP endpoint asks the fixed GitHub API host for a download and follows a single redirect to HTTPS on codeload.github.com without the token. The server never stores the token. Project metadata includes the repository, requested ref and an authenticated-import flag. A reload loses the credential.

The history endpoint supports a closed list of operations. It returns up to 100 branches, 30 commits or 50 contributors. File activity samples the first page of changed paths from each of the latest eight commits. A pull request uses the merge base and head SHA. A fork must also be readable. GitHub restrictions, unavailable commits, unrelated histories or a deleted fork can prevent a comparison.

Revision comparison uses normalized paths and non-cryptographic content fingerprints. Renames appear as additions and removals. Existing records without fingerprints can report unverified files. Reverse traversal on the union of both graphs identifies affected consumers, including callers of removed files. Refresh replaces the active snapshot. To keep two records, import twice. Timeline playback keeps sequential module diagrams for up to eight revisions.

### Local analysis and evidence

The assistant uses a multinomial Naive Bayes intent classifier and a TF-IDF style index of names, symbols and up to 6,000 characters per file within a four-million-character source budget. It assembles short answers and learning paths from the scan. There are no external model requests. Local chat is reset on leaving the view. Metadata-only projects have no body search.

Quality assigns 1–4 debt points to each finding. Health starts at 100 and deducts the rounded value of ten times total debt divided by the number of analyzed source files, with a minimum divisor of one. Zero is the score floor. This is a review heuristic. Duplicate detection considers normalized files of at least 30 characters and repeated six-line fragments with at least five populated lines and 110 characters. It indexes up to 100,000 windows. Paths unreachable from selected or inferred entries may include plugins, public exports and test utilities. LCOV coverage is based only on matched line records supplied by the user.

The city projects three-dimensional cuboids with rotation and a height scale relative to the tallest file. The heatmap and city show up to 300 matching files. Calls use matched names and direct imports. The execution diagram follows static imports, the API view links recognized literal requests and handlers, and SQL and Prisma views extract explicit references. The workspace view links local npm package manifests using package names and cross-package imports.

## Analysis model

`src/engine/scanner.ts` defines format support. `parser.ts` uses a script kind appropriate to each JS or TS variant. It collects top-level symbols, named and default exports, named bindings, re-exports, type imports, require calls and dynamic imports with literal targets. Locations are one-based. Syntax diagnostics are counted without retaining diagnostic excerpts. `languages.ts` uses line patterns and a path and namespace index to approximate imports, declarations, calls and branches for Python, Java, Go, Rust, C, C++, C#, PHP and Kotlin. Multiline declarations, build-system conventions, aliases and dynamic dispatch can be missed. The parser estimates complexity from decisions in each named function or enclosing module.

`resolver.ts` indexes paths and reads matching manifests and directory-local tsconfig and jsconfig files. It selects the nearest configuration, prioritizes exact over wildcard patterns and uses baseUrl and configured target fallbacks. It includes a conventional @/ to src/ fallback, explicit JS-to-TS substitution and directory index candidates. Matching is case sensitive. Import sites retain their own lines and resolved paths. Repeated edges from the same source to the same resolved target count once. Unresolved local references and external specifiers are separate edge kinds. Scoped package names keep both scope and package. Manifest comparisons aggregate scanned dependency, dev, peer and optional declarations.

`graph.ts` indexes incoming and outgoing relationships. Iterative Kosaraju traversal detects strongly connected components including self-imports. Evidence lists actual edges within a component. A sorted list of group members does not imply an ordered cycle. Breadth-first traversal from a changed file follows **incoming** edges. Paths from each affected file to the changed file follow **outgoing** edges. The selected file is excluded from affected counts. The percentage denominator is all included files.

`analyze.ts` counts files, lines, functions, classes, languages, top-level folders, internal links, external packages and unresolved targets. Lines are split on CRLF, LF or CR, including an empty trailing line. Coupling counts inbound plus outbound internal links. Default alert thresholds are 500 lines and 12 links. Isolation and export hints are conservative static heuristics. Public API consumers, build tools, built-ins, entry points and dynamic framework loading require human review.

## Views and large projects

React Flow consumes the same typed diagrams for dependency, architecture, overview and impact views. Dagre runs separately from analysis. The layout worker uses Dagre's standalone build with bundled graphlib to avoid browser-global fallbacks in optimized workers. The landing view assigns positions to a connected subset of the actual sample graph. Layout coordinates and colors are presentation only.

Architecture maps each included file to its containing directory, first module segment, or a heuristic role derived from its path. It counts directed edges between distinct groups. Expanding a group restores file nodes. Aggregating before rendering keeps cross-module diagrams smaller.

Graph rendering starts at 120 nodes. Load more adds 120. Beyond 300 nodes or 650 edges in a view, layout uses a bounded grid. Filtering and grouping make dense maps more useful. PNG captures the loaded graph and scales down large canvases. SVG export lays out the selected architecture separately. Complex diagrams can still be expensive. CodeMirror loads on demand, file rows are virtualized and text search is debounced. Search returns at most 200 matches per query or 60 in the palette.

## Storage and export contracts

Dexie database `RepoLens` contains `projects` keyed by ID and `preferences` keyed by settings. The project record holds a RepositoryAnalysis, bookmarks, positions and optional sourceFiles. Only the opt-in write path includes the latter. Reopening a metadata-only record leaves source navigation available and offers another import. Browser deletion or quota eviction can remove local history. Clearing data affects this origin only.

JSON serializes the analysis object. CSV quotes fields and guards leading spreadsheet formula characters. SVG labels are escaped. Mermaid emits generated IDs and sanitized labels. The Markdown and print reports summarize analysis without serializing source files. Exports go through local browser downloads. Temporary blob URLs are revoked.

## Extension points

Add a format to the scanner and choose a parser in `parser.ts`. Return the same one-based symbol and import contracts, provide language-specific resolution where needed and test mixed-language graph behavior. Keep parsers independent of React and do not execute repository code. Let the TanStack plugin update `src/routeTree.gen.ts` when routes change.

## Extended capabilities

- **Incremental reanalysis (`src/engine/incremental.ts`)**: Computes a synchronous 128-bit `contentHash()` per file and caches parsed `AnalyzedFile` objects. Unchanged files are reused; only edited or new files are reparsed. Changes to resolution configs (`package.json`, `tsconfig.json`, `jsconfig.json`, `go.mod`, `composer.json`) trigger full graph rebuilds.
- **Security & taint tracing (`src/engine/security.ts`)**: Local static pattern checks for likely secrets (redacted in output), unsafe deserialization, SQL/shell/XSS/path/SSRF risks, weak crypto, disabled TLS verification, JWT `none`, and prototype pollution. Includes intraprocedural and direct 1-hop cross-file heuristic source-to-sink taint paths. All findings carry `needsReview: true` and are labeled as heuristic indicators, not confirmed vulnerabilities.
- **Dependencies & SBOM (`src/engine/dependencies.ts`)**: Parses npm, yarn, PyPI, Cargo, Go, and Composer manifests/lockfiles into direct and transitive records with purls, SPDX license classification (`allowed`, `review-unknown`, `review-compound`, `review-incompatible`, `review-disallowed`), offline JSON advisory matching, and SPDX 2.3 / CycloneDX 1.5 JSON exports.
- **SARIF 2.1.0 (`src/engine/sarif.ts`)**: Validates version `2.1.0` and schema with Zod, normalizes paths (stripping `file://`, drive prefixes, URI decoding, rejecting control chars and `..` traversal), deduplicates repeated entries, displays `codeFlows`/`relatedLocations` evidence, and exports RepoLens findings with line-shift-stable `partialFingerprints["repolens/v1"]`.
- **Quality history & thresholds (`src/engine/history.ts`)**: Snapshots metrics and stable finding identities across scans/commits; classifies introduced, fixed, reopened, and changed findings (with rename mapping); enforces configurable CLI/Action thresholds returning exit code `2` on miss; exports JSON and formula-safe CSV.
- **PR review & opt-in writes (`src/services/diff.ts`, `src/services/githubWrite.server.ts`, `src/routes/api.github-write.ts`)**: Line-by-line bounded LCS diff, exact fingerprint and Jaccard/symbol rename detection, elevated dependency risk scoring, review summary Markdown generation, and strictly opt-in loopback-only same-origin GitHub PR comment/check-run relay requiring `confirmed: true` and an explicit user confirmation per write.
- **Architecture, tests & queries (`src/engine/boundaries.ts`, `src/engine/testMap.ts`, `src/services/graphQuery.ts`, `src/services/diagrams.ts`)**: Dependency matrix heatmap with cycle/violation indicators, editable `forbid`/`allow-only` boundary rules, Entry → API → DB unified flow map, test-to-source map supporting LCOV, Cobertura XML, Istanbul JSON, JUnit XML, and Vitest/Jest JSON (never executing tests), and saved/shareable base64url graph queries.
- **Portable reports & indexed search (`src/engine/publication.ts`, `src/services/searchService.ts`)**: `portableHtmlReport()` supports configurable redaction of snippets (on by default), paths, authors, and metadata, plus optional CSP-scoped client-side filtering. `htmlReport()` remains script-free. `search()` caches a `WeakMap`-scoped lowercase metadata and line index per project.
- **VS Code LSP (`integrations/vscode/server.ts`, `integrations/vscode/extension.ts`)**: Self-contained stdio JSON-RPC 2.0 Language Server (`LspEngine`) supporting diagnostics, hover, go to definition, find references, code actions, custom dependency/dependent previews, multi-root workspaces, incremental `didChange` updates, `$/cancelRequest` cancellation, and workspace trust enforcement.
