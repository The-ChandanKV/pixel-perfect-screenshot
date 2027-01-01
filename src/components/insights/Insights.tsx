import { useState } from "react";
import { useProject, useWorkspace } from "@/stores/workspace";
import { useDebounced, useProjectNav } from "@/hooks/useProjectNav";
import { Title } from "../common/Common";
export function Insights() {
  const a = useProject().analysis,
    go = useProjectNav(),
    path = useWorkspace((s) => s.path);
  const [term, search] = useState(""),
    [category, filter] = useState(""),
    [severity, level] = useState(""),
    [sort, order] = useState("severity"),
    [limit, more] = useState(50);
  const q = useDebounced(term).toLowerCase(),
    rank = { high: 0, medium: 1, low: 2 };
  const issues = a.issues
    .filter(
      (i) =>
        (!category || category === i.category) &&
        (!severity || severity === i.severity) &&
        [i.file, i.title, i.evidence, i.explanation].join(" ").toLowerCase().includes(q),
    )
    .sort((x, y) =>
      sort === "file"
        ? x.file.localeCompare(y.file)
        : rank[x.severity] - rank[y.severity] || Number(y.file === path) - Number(x.file === path),
    );
  const declared = new Set(a.packageDependencies),
    imported = new Set(a.externalPackages);
  return (
    <div className="page stack">
      <Title
        title="Code Insights"
        description="Review static evidence before making changes. Framework and runtime behavior may differ."
      />
      <details className="panel">
        <summary>
          External dependencies · {imported.size} imported · {declared.size} declared
        </summary>
        <p>Imported without a matching declaration (may include built-ins)</p>
        <code>{[...imported].filter((n) => !declared.has(n)).join(", ") || "None"}</code>
        <p>Declared without detected imports (may include build tools)</p>
        <code>{[...declared].filter((n) => !imported.has(n)).join(", ") || "None"}</code>
      </details>
      <div className="row">
        <input placeholder="Search issues…" value={term} onChange={(e) => search(e.target.value)} />
        <select aria-label="Category" onChange={(e) => filter(e.target.value)}>
          <option value="">All categories</option>
          {[...new Set(a.issues.map((i) => i.category))].map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <select aria-label="Severity" onChange={(e) => level(e.target.value)}>
          <option value="">All levels</option>
          {Object.keys(rank).map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
        <select aria-label="Sort" onChange={(e) => order(e.target.value)}>
          <option value="severity">By severity</option>
          <option value="file">By file</option>
        </select>
        <small>{issues.length} issues</small>
      </div>
      {!issues.length && <p>No matching issues.</p>}
      {issues.slice(0, limit).map((i) => (
        <article className="panel stack" key={i.id}>
          <div className="row">
            <small className={i.severity === "high" ? "red" : "violet"}>
              {i.severity.toUpperCase()} · {i.category}
            </small>
            <strong>{i.title}</strong>
          </div>
          <code>{i.file}</code>
          <p>{i.explanation}</p>
          <code className="notice">{i.evidence}</code>
          <div>{i.recommendation}</div>
          <div className="row">
            <button
              className="btn"
              onClick={() => go("code", i.file, Number(i.evidence.match(/line (\d+)$/)?.[1] ?? 1))}
            >
              View source
            </button>
            <button className="btn" onClick={() => go("graph", i.file)}>
              View graph
            </button>
          </div>
        </article>
      ))}
      {limit < issues.length && (
        <button className="btn" onClick={() => more(limit + 50)}>
          Show more
        </button>
      )}
    </div>
  );
}
