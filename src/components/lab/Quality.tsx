import { useMemo, useState } from "react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from "recharts";
import { Title, FileLink } from "../common/Common";
import { useProject, patchProject } from "../../stores/workspace";
import { evaluate, standard } from "../../engine/quality";
import { importCoverageOrTestReport } from "../../engine/testMap";
import {
  buildDependencyInventory,
  exportCycloneDX,
  exportSPDX,
  parseOfflineAdvisories,
} from "../../engine/dependencies";
import { exportSarif, importSarif } from "../../engine/sarif";
import {
  diffSnapshots,
  exportHistoryCsv,
  exportHistoryJson,
  snapshotFromAnalysis,
} from "../../engine/history";
import { download } from "../../services/exportService";
import { Cards, Rows, Switcher } from "./Shared";
import { toast } from "sonner";

export function Quality() {
  const p = useProject(),
    a = p.analysis,
    rules = p.rules ?? standard;
  const [tab, show] = useState("Technical debt"),
    [category, choose] = useState(""),
    [input, set] = useState(rules),
    [snapLabel, setSnapLabel] = useState(""),
    [snapCommit, setSnapCommit] = useState(""),
    [secFilter, setSecFilter] = useState("");
  const q = useMemo(() => evaluate(a, rules), [a, rules]);
  const ranked = useMemo(
    () =>
      a.files
        .flatMap((f) => (f.functions ?? []).map((fn) => ({ ...fn, file: f.path })))
        .sort((a, b) => b.cost - a.cost),
    [a],
  );
  const deps = a.detail?.packages ?? [];
  const versions = new Map<string, Set<string>>();
  for (const dep of deps) {
    const v = versions.get(dep.name) ?? new Set<string>();
    v.add(dep.version || dep.requested);
    versions.set(dep.name, v);
  }
  const testMap = p.testMap;
  const sarif = p.sarif;
  const history = useMemo(() => p.history ?? [], [p.history]);
  const security = a.security;
  const inventory = useMemo(() => {
    const base = a.inventory;
    if (base && (!p.advisories?.length || base.advisoryMatches.length > 0)) return base;
    if (p.sourceFiles?.length) {
      return buildDependencyInventory(
        a.files,
        p.sourceFiles,
        rules.licenses
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        p.advisories ?? [],
      );
    }
    return base;
  }, [a, p.advisories, p.sourceFiles, rules.licenses]);

  const currentSnap = useMemo(
    () =>
      snapshotFromAnalysis(a, rules, {
        ...(snapLabel.trim() ? { label: snapLabel.trim() } : {}),
        ...(snapCommit.trim() ? { commit: snapCommit.trim() } : {}),
        ...(testMap?.totalLines ? { coveragePct: testMap.coveragePct } : {}),
      }),
    [a, rules, snapLabel, snapCommit, testMap],
  );

  const historyDiff = useMemo(() => {
    const prev = history.at(-1);
    if (!prev) return undefined;
    return diffSnapshots(prev, currentSnap, { priorSnapshots: history.slice(0, -1) });
  }, [history, currentSnap]);

  return (
    <div className="page stack lab">
      <Title
        title="Quality"
        description="Review maintainability, security indicators, SARIF findings, dependency SBOMs, coverage maps, and history."
      />
      {!a.detail && (
        <div className="notice">
          Re-import this older snapshot for function, security, and package metrics.
        </div>
      )}
      <Cards
        items={[
          ["Health", q.score + "/100"],
          ["Debt points", q.debt],
          ["Security (review)", security?.summary.total ?? "—"],
          ["Highest complexity", ranked[0]?.cost ?? "—"],
          [
            "Duplicate matches",
            a.detail
              ? a.detail.duplicates.reduce((n, g) => n + g.length - 1, 0) +
                (a.detail.blocks?.length ?? 0)
              : "—",
          ],
        ]}
      />
      <Switcher
        items={[
          "Technical debt",
          "Security",
          "SBOM & Advisories",
          "SARIF",
          "History",
          "Complexity",
          "Coverage",
          "Packages",
          "Rules",
        ]}
        active={tab}
        change={show}
      />
      {tab === "Technical debt" && (
        <section className="panel">
          <div className="row">
            <h2 className="grow">Review queue · {q.issues.length}</h2>
            <select
              aria-label="Finding type"
              value={category}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="">All findings</option>
              {[...new Set(q.issues.map((i) => i.category))].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
          <p>
            Each finding adds 1, 2, 3 or 4 points by severity. Health subtracts 10 × points per
            analyzed source from 100, rounded and bounded at zero.
          </p>
          <details>
            <summary>Dead code analysis · {q.roots.length} entry points</summary>
            <p>
              {q.roots.join(", ") || "Set entry paths under Rules to enable reachability checks."}
            </p>
            <p>
              Unreachable files and unused exports are candidates. Dynamic imports, framework
              discovery and external callers can hide usage.
            </p>
          </details>
          <Rows
            data={q.issues.filter((i) => !category || i.category === category)}
            empty="No findings under the current rules."
            render={(i) => (
              <>
                <strong className="violet">
                  {i.category} · {i.points}
                </strong>
                <div className="grow">
                  <FileLink path={i.file} line={i.line} />
                  <p>{i.message}</p>
                </div>
              </>
            )}
          />
        </section>
      )}
      {tab === "Security" && (
        <section className="panel stack">
          <div className="row">
            <h2 className="grow">
              Local security checks · {security?.summary.total ?? 0} indicator(s)
            </h2>
            <select
              aria-label="Security severity filter"
              value={secFilter}
              onChange={(e) => setSecFilter(e.target.value)}
            >
              <option value="">All severities</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </div>
          <div className="notice">
            {security?.disclaimer ??
              "Local static security checks are heuristic indicators requiring manual review — not confirmed vulnerabilities."}{" "}
            No source code leaves your device.
          </div>
          <Rows
            data={(security?.findings ?? []).filter((f) => !secFilter || f.severity === secFilter)}
            empty="No security heuristic indicators triggered in this snapshot."
            render={(f) => (
              <div className="grow stack">
                <div className="row">
                  <strong className={f.severity === "high" ? "red" : "violet"}>
                    {f.severity.toUpperCase()} · {f.ruleId}
                  </strong>
                  <code>{f.confidence} — review required</code>
                  <FileLink path={f.file} line={f.line} />
                </div>
                <strong>{f.title}</strong>
                <p>{f.why}</p>
                <code>{f.evidence}</code>
                {f.taintPath?.length ? (
                  <details>
                    <summary>Source-to-sink path ({f.taintPath.length} steps)</summary>
                    {f.taintPath.map((step, idx) => (
                      <p key={idx}>
                        <strong>{step.role}</strong>: {step.label} ·{" "}
                        <FileLink path={step.file} line={step.line} />
                      </p>
                    ))}
                  </details>
                ) : null}
                <small>{f.recommendation}</small>
              </div>
            )}
          />
        </section>
      )}
      {tab === "SBOM & Advisories" && (
        <section className="panel stack">
          <div className="row">
            <h2 className="grow">
              Dependencies & SBOM · {inventory?.packages.length ?? 0} packages
            </h2>
            <button
              className="btn"
              disabled={!inventory}
              onClick={() =>
                inventory &&
                download(
                  "repolens-sbom.spdx.json",
                  exportSPDX(a.name, a.analyzedAt, inventory),
                  "application/json",
                )
              }
            >
              Export SPDX 2.3
            </button>
            <button
              className="btn"
              disabled={!inventory}
              onClick={() =>
                inventory &&
                download(
                  "repolens-sbom.cdx.json",
                  exportCycloneDX(a.name, a.analyzedAt, inventory),
                  "application/json",
                )
              }
            >
              Export CycloneDX 1.5
            </button>
          </div>
          <p>
            Parsed from local manifests and lockfiles (npm, yarn, PyPI, Cargo, Go, Composer).{" "}
            {inventory?.directCount ?? 0} direct · {inventory?.transitiveCount ?? 0} transitive ·{" "}
            {inventory?.reviewLicenses.length ?? 0} license(s) needing manual review.
          </p>
          <div className="row">
            <label>
              Import offline advisory JSON (stays local)
              <input
                aria-label="Import offline advisories"
                type="file"
                accept=".json"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  try {
                    const list = parseOfflineAdvisories(await file.text());
                    patchProject({ advisories: list });
                    toast.success(`Loaded ${list.length} offline advisory record(s).`);
                  } catch (err) {
                    toast.error((err as Error).message);
                  }
                }}
              />
            </label>
          </div>
          {inventory?.advisoryMatches.length ? (
            <div className="notice">
              <strong>{inventory.advisoryMatches.length} offline advisory match(es):</strong>{" "}
              {inventory.advisoryMatches
                .map((m) => `${m.advisory.id} (${m.pkg.name}@${m.pkg.version || m.pkg.requested})`)
                .join(" · ")}
            </div>
          ) : null}
          <Rows
            data={inventory?.packages ?? []}
            empty="No manifest or lockfile packages detected in this snapshot."
            render={(pkg) => (
              <>
                <div className="grow">
                  <strong>{pkg.name}</strong> · <code>{pkg.ecosystem}</code>{" "}
                  <small>{pkg.direct ? "direct" : "transitive"}</small>
                  <p>
                    <FileLink path={pkg.file} /> · <code>{pkg.purl}</code>
                  </p>
                </div>
                <code>{pkg.version || pkg.requested}</code>
                <span className={pkg.licenseStatus === "allowed" ? "" : "red"}>
                  {pkg.license || "Unknown"} · {pkg.licenseStatus}
                </span>
              </>
            )}
          />
        </section>
      )}
      {tab === "SARIF" && (
        <section className="panel stack">
          <div className="row">
            <h2 className="grow">SARIF 2.1.0 Integration</h2>
            <button
              className="btn primary"
              onClick={() =>
                download("repolens.sarif", exportSarif(a, rules), "application/sarif+json")
              }
            >
              Export SARIF 2.1.0
            </button>
          </div>
          <p>
            Import external SARIF 2.1.0 reports locally. RepoLens validates version, normalizes
            paths safely, rejects traversal attempts, deduplicates repeated findings, and matches
            file paths & evidence flows against the current scan.
          </p>
          <input
            aria-label="Import SARIF 2.1.0"
            type="file"
            accept=".sarif,.json"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              try {
                if (file.size > 30e6) throw Error("Choose a SARIF file under 30 MB.");
                const res = importSarif(await file.text(), a);
                patchProject({ sarif: res });
                toast.success(
                  `Imported ${res.findings.length} finding(s): ${res.matchedCount} matched, ${res.duplicateCount} deduplicated.`,
                );
              } catch (err) {
                toast.error((err as Error).message);
              }
            }}
          />
          {sarif && (
            <>
              <div className="notice">
                Tools: {sarif.tools.join(", ")} · Matched: {sarif.matchedCount} · Unmatched:{" "}
                {sarif.unmatchedCount} · Deduplicated: {sarif.duplicateCount}
              </div>
              {sarif.warnings.map((w, i) => (
                <small key={i} className="red">
                  {w}
                </small>
              ))}
              <Rows
                data={sarif.findings}
                empty="No findings in SARIF document."
                render={(f) => (
                  <div className="grow stack">
                    <div className="row">
                      <strong className={f.level === "error" ? "red" : "violet"}>
                        {f.level.toUpperCase()} · {f.ruleId}
                      </strong>
                      <code>{f.tool}</code>
                      {f.matchedFile ? (
                        <FileLink path={f.matchedFile} line={f.line} />
                      ) : (
                        <small>
                          {f.rawPath} ({f.unmatchedReason})
                        </small>
                      )}
                    </div>
                    <p>{f.message}</p>
                    {f.evidencePaths.length > 0 && (
                      <details>
                        <summary>Evidence path ({f.evidencePaths.length})</summary>
                        {f.evidencePaths.map((step, idx) => (
                          <p key={idx}>
                            {step.message} ·{" "}
                            {step.matched ? (
                              <FileLink path={step.file} line={step.line} />
                            ) : (
                              <code>
                                {step.file}:{step.line}
                              </code>
                            )}
                          </p>
                        ))}
                      </details>
                    )}
                  </div>
                )}
              />
            </>
          )}
        </section>
      )}
      {tab === "History" && (
        <section className="panel stack">
          <div className="row">
            <h2 className="grow">Quality History · {history.length} snapshot(s)</h2>
            <button
              className="btn"
              disabled={!history.length}
              onClick={() =>
                download("quality-history.json", exportHistoryJson(history), "application/json")
              }
            >
              Export JSON
            </button>
            <button
              className="btn"
              disabled={!history.length}
              onClick={() => download("quality-history.csv", exportHistoryCsv(history), "text/csv")}
            >
              Export CSV
            </button>
          </div>
          <div className="row">
            <input
              aria-label="Snapshot label"
              placeholder="Snapshot label (e.g. Sprint 12)"
              value={snapLabel}
              onChange={(e) => setSnapLabel(e.target.value)}
            />
            <input
              aria-label="Commit SHA"
              placeholder="Optional commit SHA"
              value={snapCommit}
              onChange={(e) => setSnapCommit(e.target.value)}
            />
            <button
              className="btn primary"
              onClick={() => {
                patchProject({ history: [...history, currentSnap] });
                toast.success("Quality snapshot recorded locally.");
              }}
            >
              Record snapshot
            </button>
          </div>
          {history.length > 0 && (
            <div style={{ width: "100%", height: 240 }}>
              <ResponsiveContainer>
                <LineChart data={history}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                  <XAxis dataKey="label" />
                  <YAxis />
                  <Tooltip />
                  <Legend />
                  <Line
                    type="monotone"
                    dataKey="score"
                    name="Health"
                    stroke="#36cc97"
                    strokeWidth={2}
                  />
                  <Line
                    type="monotone"
                    dataKey="debt"
                    name="Debt"
                    stroke="#f59e0b"
                    strokeWidth={2}
                  />
                  <Line
                    type="monotone"
                    dataKey="cycles"
                    name="Cycles"
                    stroke="#ef4444"
                    strokeWidth={2}
                  />
                  <Line
                    type="monotone"
                    dataKey="securityTotal"
                    name="Security"
                    stroke="#a78bfa"
                    strokeWidth={2}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
          {historyDiff && (
            <div className="notice stack">
              <strong>Compared with last recorded snapshot:</strong>
              <span>
                Introduced: {historyDiff.introduced.length} · Fixed: {historyDiff.fixed.length} ·
                Reopened: {historyDiff.reopened.length} · Changed: {historyDiff.changed.length} ·
                Persisting: {historyDiff.persisting}
              </span>
            </div>
          )}
          <Rows
            data={[...history].reverse()}
            empty="Record a snapshot to begin tracking trends across commits or scans."
            render={(h) => (
              <>
                <strong>{h.label}</strong>
                <code>{h.commit?.slice(0, 8) || new Date(h.timestamp).toLocaleDateString()}</code>
                <span>Health {h.score}</span>
                <span>Debt {h.debt}</span>
                <span>Cycles {h.cycles}</span>
                <span>Security {h.securityTotal}</span>
                <span>{h.coveragePct !== undefined ? `Cov ${h.coveragePct}%` : "No cov"}</span>
              </>
            )}
          />
        </section>
      )}
      {tab === "Complexity" && (
        <section className="panel">
          <h2>Cyclomatic complexity</h2>
          <p>
            Estimated per function from a baseline of one plus decisions and logical branches.
            Anonymous callbacks count toward the enclosing scope.
          </p>
          <Rows
            data={ranked}
            render={(f) => (
              <>
                <code>{f.name}</code>
                <FileLink path={f.file} line={f.line} />
                <strong className={f.cost > rules.complexity ? "red" : "violet"}>
                  {f.cost} paths
                </strong>
              </>
            )}
          />
        </section>
      )}
      {tab === "Coverage" && (
        <section className="panel stack">
          <h2>Test-to-source map & coverage</h2>
          <p>
            Open an existing LCOV, Cobertura XML, Istanbul/V8 JSON, JUnit XML, or Vitest/Jest JSON
            report locally. RepoLens never runs the test suite of an imported project.
          </p>
          <input
            aria-label="Open LCOV or test report"
            type="file"
            accept=".info,.lcov,.txt,.xml,.json"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try {
                if (f.size > 25e6) throw Error("Choose a report under 25 MB.");
                const summary = importCoverageOrTestReport(await f.text(), f.name, a);
                patchProject({ testMap: summary });
                if (!summary.entries.length && !summary.totalLines) {
                  toast.error("No matching coverage or test records.");
                } else {
                  toast.success(`Imported ${summary.format} report.`);
                }
              } catch (err) {
                toast.error((err as Error).message);
              }
            }}
          />
          {testMap && (
            <>
              <h2>
                {testMap.format} ·{" "}
                {testMap.totalLines > 0
                  ? `${testMap.coveragePct.toFixed(1)}% (${testMap.coveredLines}/${testMap.totalLines} lines)`
                  : `${testMap.passedTests} passed, ${testMap.failedTests} failed, ${testMap.skippedTests} skipped`}
              </h2>
              <Rows
                data={testMap.entries}
                render={(r) => (
                  <>
                    <div className="grow">
                      <FileLink path={r.sourceFile} line={r.coverage?.miss[0] ?? 1} />
                      {r.testFiles.length > 0 && (
                        <p>
                          <small>Tests: {r.testFiles.join(", ")}</small>
                        </p>
                      )}
                    </div>
                    {r.coverage && (
                      <>
                        <progress
                          aria-label={r.sourceFile}
                          value={r.coverage.covered}
                          max={r.coverage.total}
                        />
                        <span>{Math.round((r.coverage.covered * 100) / r.coverage.total)}%</span>
                        <small>
                          {r.coverage.miss.length ? "First miss L" + r.coverage.miss[0] : "Covered"}
                        </small>
                      </>
                    )}
                    {r.tests.length > 0 && (
                      <small>
                        {r.tests.filter((t) => t.status === "passed").length}✓{" "}
                        {r.tests.filter((t) => t.status === "failed").length}✗
                      </small>
                    )}
                  </>
                )}
              />
            </>
          )}
        </section>
      )}
      {tab === "Packages" && (
        <section className="panel">
          <h2>Workspace packages · {a.detail?.workspaces.length ?? 0}</h2>
          <Rows
            data={a.detail?.workspaces ?? []}
            empty="No package.json found."
            render={(w) => (
              <>
                <strong>{w.name}</strong>
                <FileLink path={w.file} />
                <small>{w.license || "No license declared"}</small>
              </>
            )}
          />
          <h2>Versions and license compatibility</h2>
          <p>
            Direct dependency ranges and npm lockfile versions. Policy checks compare declared
            licenses to your allowlist. Unknown licenses need review. Compare snapshots in Changes
            for version history.
          </p>
          <Rows
            data={deps}
            render={(d) => (
              <>
                <strong>{d.name}</strong>
                <FileLink path={d.file} />
                <code>
                  {d.requested} {d.version && "→ " + d.version}
                </code>
                {(versions.get(d.name)?.size ?? 0) > 1 && (
                  <span className="red">Multiple versions</span>
                )}
                <span>
                  {d.license
                    ? (rules.licenses.trim()
                        ? rules.licenses.split(",").some((v) => v.trim() === d.license)
                          ? "Allowed · "
                          : "Review · "
                        : "") + d.license
                    : "Unknown license"}
                </span>
              </>
            )}
          />
        </section>
      )}
      {tab === "Rules" && (
        <form
          className="panel stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (
              input.boundary
                .split("\n")
                .some(
                  (l) =>
                    l.trim() &&
                    (l.split("->").length !== 2 || l.split("->").some((t) => !t.trim())),
                )
            ) {
              toast.error("Enter one source -> target rule per line.");
              return;
            }
            if (
              input.entries.trim() &&
              input.entries
                .split(",")
                .some((v) => !a.files.some((f) => f.fullyAnalyzed && f.path === v.trim()))
            ) {
              toast.error("Use exact analyzed file paths for entry points.");
              return;
            }
            patchProject({ rules: input });
            choose("");
            show("Technical debt");
            toast.success("Project rules applied.");
          }}
        >
          <h2>Project rules</h2>
          <div className="row">
            {(["complexity", "lines"] as const).map((k) => (
              <label key={k}>
                Maximum {k}{" "}
                <input
                  type="number"
                  min={1}
                  max={999999}
                  required
                  value={input[k] || ""}
                  onChange={(e) => set({ ...input, [k]: Number(e.target.value) })}
                />
              </label>
            ))}
          </div>
          <label>
            Forbidden imports · one pair of path fragments per line
            <textarea
              rows={4}
              placeholder="services/ -> components/"
              maxLength={2000}
              value={input.boundary}
              onChange={(e) => set({ ...input, boundary: e.target.value })}
            />
          </label>
          <label>
            Entry paths, comma separated
            <input
              placeholder="Auto-detect"
              value={input.entries}
              onChange={(e) => set({ ...input, entries: e.target.value })}
            />
          </label>
          <label>
            Allowed licenses, comma separated
            <input
              value={input.licenses}
              onChange={(e) => set({ ...input, licenses: e.target.value })}
            />
          </label>
          <div className="row">
            <button className="btn primary">Apply rules</button>
            <button type="button" className="btn" onClick={() => set(standard)}>
              Restore defaults
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
