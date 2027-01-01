import { useMemo, useState } from "react";
import { useProject, useWorkspace, selectFile } from "@/stores/workspace";
import { useProjectNav } from "@/hooks/useProjectNav";
import { reverseImpact, dependencyPath } from "@/engine/graph";
import { fileGraph, subset } from "@/services/graphService";
import { directory } from "@/engine/scanner";
import { Canvas } from "../graph/Canvas";
import { Title, FileLink } from "../common/Common";
export function Impact() {
  const a = useProject().analysis,
    path = useWorkspace((s) => s.path),
    go = useProjectNav();
  const [q, set] = useState(""),
    [depth, limit] = useState(Infinity),
    [target, trace] = useState(""),
    [count, more] = useState(100);
  const affected = useMemo(() => reverseImpact(path, a.edges), [path, a]);
  const max = affected.at(-1)?.depth ?? 0;
  const rows = useMemo(() => affected.filter((r) => r.depth <= depth), [affected, depth]);
  const direct = rows.filter((r) => r.depth === 1).length;
  const graph = useMemo(() => {
    const d = fileGraph(a),
      distances = new Map(rows.map((r) => [r.path, r.depth]));
    const all = new Set(affected.map((r) => r.path));
    const items = d.items
      .filter(
        (i) => i.id === path || distances.has(i.id) || (!all.has(i.id) && d.items.length < 60),
      )
      .map((i) => ({
        ...i,
        color:
          i.id === path
            ? "#a78bfa"
            : distances.get(i.id) === 1
              ? "#f97316"
              : distances.has(i.id)
                ? "#facc15"
                : "#737784",
      }));
    return subset(
      d,
      items.sort((x, y) => Number(y.id === path) - Number(x.id === path)),
    );
  }, [a, path, rows, affected]);
  const filtered = rows.filter((r) => r.path.toLowerCase().includes(q.toLowerCase()));
  function choose(p: string) {
    selectFile(p);
    limit(Infinity);
    trace("");
  }
  return (
    <div className="page stack">
      <Title
        title="What happens if I change this file?"
        description="Static imports show potential impact. They cannot predict runtime failures."
      />
      <div className="row">
        <select aria-label="Change file" value={path} onChange={(e) => choose(e.target.value)}>
          {a.files.map((f) => (
            <option key={f.path}>{f.path}</option>
          ))}
        </select>
        <label className="row">
          Depth{" "}
          <input
            type="range"
            min={1}
            max={max || 1}
            value={Math.min(depth, max || 1)}
            disabled={!max}
            onChange={(e) => limit(+e.target.value)}
          />
          {Math.min(depth, max)} of {max}
        </label>
      </div>
      <div className="stats">
        {Object.entries({
          Direct: direct,
          Indirect: rows.length - direct,
          Affected: rows.length,
          Repository: ((100 * rows.length) / a.files.length).toFixed(1) + "%",
          Directories: new Set(rows.map((r) => directory(r.path))).size,
          "Max depth": rows.at(-1)?.depth ?? 0,
        }).map(([key, n]) => (
          <div key={key}>
            <small>{key}</small>
            <strong>{n}</strong>
          </div>
        ))}
      </div>
      <div className="panel">
        <div className="row mb-3">
          <small className="violet">● Changed</small>
          <small style={{ color: "#f97316" }}>● Direct</small>
          <small style={{ color: "#cca608" }}>● Indirect</small>
          <small>● Unrelated</small>
        </div>
        <div style={{ height: 320 }}>
          <Canvas
            diagram={graph}
            select={choose}
            open={(p) => go("code", p)}
            impact
            active={path}
          />
        </div>
      </div>
      <div className="row justify-between">
        <h2>Affected files</h2>
        <input
          placeholder="Filter affected files…"
          value={q}
          onChange={(e) => set(e.target.value)}
        />
      </div>
      {!filtered.length && <p>No matching dependents detected.</p>}
      <div>
        {filtered.slice(0, count).map((r) => (
          <div key={r.path}>
            <div className="listrow">
              <FileLink path={r.path} />
              <button onClick={() => trace(target === r.path ? "" : r.path)}>
                Distance {r.depth} · {target === r.path ? "Hide" : "Show"} path
              </button>
            </div>
            {target === r.path && (
              <div className="notice">
                {dependencyPath(target, path, a.edges).map((s, i) => (
                  <span key={s}>
                    {i > 0 && " → "}
                    <FileLink path={s} />
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
      {filtered.length > count && (
        <button className="btn" onClick={() => more(count + 100)}>
          Show more
        </button>
      )}
    </div>
  );
}
