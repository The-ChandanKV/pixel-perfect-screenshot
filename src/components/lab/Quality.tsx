import { useMemo, useState } from "react";
import { Title, FileLink } from "../common/Common";
import { useProject, patchProject } from "../../stores/workspace";
import { coverage, evaluate, standard } from "../../engine/quality";
import { Cards, Rows, Switcher } from "./Shared";
import { toast } from "sonner";
export function Quality() {
  const p = useProject(),
    a = p.analysis,
    rules = p.rules ?? standard;
  const [tab, show] = useState("Technical debt"),
    [category, choose] = useState(""),
    [input, set] = useState(rules),
    [lcov, load] = useState<ReturnType<typeof coverage>>([]);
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
  const total = lcov.reduce((n, x) => n + x.total, 0),
    covered = lcov.reduce((n, x) => n + x.covered, 0);
  return (
    <div className="page stack lab">
      <Title
        title="Quality"
        description="Review maintainability, reachability, test evidence and package policy."
      />
      {!a.detail && (
        <div className="notice">
          Re-import this older snapshot for function and package metrics.
        </div>
      )}
      <Cards
        items={[
          ["Health", q.score + "/100"],
          ["Debt points", q.debt],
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
        items={["Technical debt", "Complexity", "Coverage", "Packages", "Rules"]}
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
          <h2>Line coverage</h2>
          <p>
            Open an existing LCOV report locally. RepoLens never runs the test suite of an imported
            project. Only matched files count.
          </p>
          <input
            aria-label="Open LCOV"
            type="file"
            accept=".info,.lcov,.txt"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try {
                if (f.size > 25e6) throw Error("Choose a report under 25 MB.");
                const rows = coverage(await f.text(), a);
                load(rows);
                if (!rows.length) toast.error("No matching LCOV line records.");
              } catch (err) {
                toast.error((err as Error).message);
              }
            }}
          />
          {total > 0 && (
            <>
              <h2>
                {((covered * 100) / total).toFixed(1)}% · {covered} of {total} lines
              </h2>
              <Rows
                data={lcov}
                render={(r) => (
                  <>
                    <FileLink path={r.file} line={r.miss[0] ?? 1} />
                    <progress aria-label={r.file} value={r.covered} max={r.total} />
                    <span>{Math.round((r.covered * 100) / r.total)}%</span>
                    <small>{r.miss.length ? "First miss L" + r.miss[0] : "Covered"}</small>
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
