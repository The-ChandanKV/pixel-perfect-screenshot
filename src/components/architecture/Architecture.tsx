import { useMemo, useState } from "react";
import { toast } from "sonner";
import { patchProject, useProject, useWorkspace } from "@/stores/workspace";
import { useProjectNav } from "@/hooks/useProjectNav";
import { architecture, type Mode } from "@/services/graphService";
import {
  dependencyMatrix,
  evaluateBoundaries,
  parseLegacyBoundaries,
  serializeBoundaries,
  type BoundaryRule,
} from "@/engine/boundaries";
import { standard } from "@/engine/quality";
import { mermaid, svg, download } from "@/services/exportService";
import { Title, FileLink } from "../common/Common";
import { Canvas } from "../graph/Canvas";

export function Architecture() {
  const project = useProject(),
    a = project.analysis,
    go = useProjectNav();
  const [mode, set] = useState<Mode>("folder"),
    [expanded, expand] = useState<string[]>([]),
    [active, select] = useState(""),
    [viewMode, setViewMode] = useState<"diagram" | "matrix" | "boundaries">("diagram"),
    [selectedCell, setSelectedCell] = useState<{ from: string; to: string } | null>(null),
    [direction, orient] = useState(useWorkspace((s) => s.settings.direction));

  const boundaries: BoundaryRule[] = useMemo(
    () => project.boundaries ?? parseLegacyBoundaries(project.rules?.boundary ?? standard.boundary),
    [project.boundaries, project.rules?.boundary],
  );
  const [newRule, setNewRule] = useState<{
    name: string;
    from: string;
    to: string;
    mode: "forbid" | "allow-only";
    severity: "high" | "medium" | "low";
  }>({ name: "", from: "", to: "", mode: "forbid", severity: "high" });

  const diagram = useMemo(() => architecture(a, mode, expanded), [a, mode, expanded]);
  const matrix = useMemo(() => dependencyMatrix(a, mode, boundaries), [a, mode, boundaries]);
  const violations = useMemo(() => evaluateBoundaries(a, boundaries), [a, boundaries]);
  const item = diagram.items.find((i) => i.id === active);
  const byId = new Map(diagram.items.map((i) => [i.id, i.label]));

  const saveBoundaries = (next: BoundaryRule[]) => {
    const baseRules = project.rules ?? standard;
    patchProject({
      boundaries: next,
      rules: { ...baseRules, boundary: serializeBoundaries(next) },
    });
  };

  async function exportSvg() {
    try {
      download("architecture.svg", await svg(diagram, direction), "image/svg+xml");
    } catch {
      toast.error("Diagram too large. Collapse modules or export Mermaid.");
    }
  }

  const activeCell =
    selectedCell &&
    matrix.cells[matrix.groups.indexOf(selectedCell.from)]?.[
      matrix.groups.indexOf(selectedCell.to)
    ];

  return (
    <div className="page stack">
      <Title
        title="Architecture"
        description="Directed links count imports between groups. Explore diagrams, dependency matrices, and custom boundaries."
      />
      <div className="row" style={{ flexWrap: "wrap" }}>
        <select
          aria-label="Architecture grouping"
          value={mode}
          onChange={(e) => {
            set(e.target.value as Mode);
            expand([]);
            select("");
            setSelectedCell(null);
          }}
        >
          <option value="folder">Folders</option>
          <option value="module">Modules</option>
          <option value="layer">Layers (heuristic)</option>
        </select>
        <button
          className={viewMode === "diagram" ? "btn primary" : "btn"}
          onClick={() => setViewMode("diagram")}
        >
          Diagram
        </button>
        <button
          className={viewMode === "matrix" ? "btn primary" : "btn"}
          onClick={() => setViewMode("matrix")}
        >
          Dependency Matrix
        </button>
        <button
          className={viewMode === "boundaries" ? "btn primary" : "btn"}
          onClick={() => setViewMode("boundaries")}
        >
          Boundaries ({violations.length})
        </button>
        <button className="btn" onClick={() => orient(direction === "LR" ? "TB" : "LR")}>
          {direction === "LR" ? "Vertical" : "Horizontal"}
        </button>
        <button className="btn" onClick={exportSvg}>
          Export SVG
        </button>
        <button
          className="btn"
          onClick={() => download("architecture.mmd", mermaid(diagram, direction))}
        >
          Mermaid
        </button>
        {expanded.map((g) => (
          <button className="btn" key={g} onClick={() => expand(expanded.filter((e) => e !== g))}>
            Collapse {g} ×
          </button>
        ))}
      </div>

      {viewMode === "diagram" && (
        <>
          <div className="panel" style={{ height: "52vh" }}>
            <Canvas
              diagram={diagram}
              direction={direction}
              active={active}
              select={select}
              open={(id) =>
                id.startsWith("group:") ? expand([...expanded, id.slice(6)]) : go("code", id)
              }
            />
          </div>
          {item ? (
            <div className="panel stack">
              <strong>
                {item.label} · {item.sub}
              </strong>
              {item.members ? (
                <button
                  className="btn self-start"
                  onClick={() => expand([...expanded, item.label])}
                >
                  Expand module
                </button>
              ) : (
                <FileLink path={item.id} />
              )}
              <div className="row">
                {diagram.wires
                  .filter((w) => w.source === active || w.target === active)
                  .map((w, i) => (
                    <button
                      key={i}
                      className="btn"
                      onClick={() => select(w.source === active ? w.target : w.source)}
                    >
                      {byId.get(w.source)} → {byId.get(w.target)} ({w.count})
                    </button>
                  ))}
              </div>
              {item.members?.map((p) => (
                <FileLink key={p} path={p} />
              ))}
            </div>
          ) : (
            <p>Select a group to explore its files and relationships. Double-click to expand.</p>
          )}
          <details className="panel">
            <summary>Mermaid source</summary>
            <pre className="mt-4 overflow-auto">{mermaid(diagram, direction)}</pre>
          </details>
        </>
      )}

      {viewMode === "matrix" && (
        <section className="panel stack" style={{ overflowX: "auto" }}>
          <p>
            Rows import columns. Red outline indicates bidirectional (circular) relationships;
            orange indicates boundary rule violations.
          </p>
          <table style={{ borderCollapse: "collapse", fontSize: 12 }}>
            <thead>
              <tr>
                <th style={{ textAlign: "left", padding: 6 }}>from \ to</th>
                {matrix.groups.map((g) => (
                  <th
                    key={g}
                    style={{
                      padding: 6,
                      maxWidth: 96,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                    title={g}
                  >
                    {g.split("/").at(-1)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {matrix.groups.map((rowGroup, r) => (
                <tr key={rowGroup}>
                  <th style={{ textAlign: "left", padding: 6, whiteSpace: "nowrap" }}>
                    {rowGroup}
                  </th>
                  {matrix.cells[r]!.map((cell, c) => {
                    const intensity =
                      matrix.maxCount > 0 ? Math.min(1, cell.count / matrix.maxCount) : 0;
                    const bg =
                      cell.count > 0
                        ? `rgba(139, 92, 246, ${(0.18 + intensity * 0.65).toFixed(2)})`
                        : "transparent";
                    return (
                      <td key={c} style={{ padding: 2 }}>
                        <button
                          title={`${cell.from} → ${cell.to}: ${cell.count} edge(s)`}
                          onClick={() =>
                            cell.count > 0 && setSelectedCell({ from: cell.from, to: cell.to })
                          }
                          style={{
                            width: 34,
                            height: 28,
                            borderRadius: 4,
                            background: bg,
                            border: cell.violationCount
                              ? "2px solid #f59e0b"
                              : cell.circular
                                ? "2px solid #ef4444"
                                : "1px solid var(--border)",
                            fontSize: 11,
                          }}
                        >
                          {cell.count || "·"}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          {activeCell && (
            <div className="notice stack">
              <strong>
                {activeCell.from} → {activeCell.to} ({activeCell.count} edge(s))
                {activeCell.circular ? " · Circular" : ""}
                {activeCell.violationCount ? ` · ${activeCell.violationCount} violation(s)` : ""}
              </strong>
              {activeCell.edges.map((e, i) => (
                <div key={i} className="row">
                  <FileLink path={e.source} line={e.line} /> → <FileLink path={e.target} />
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {viewMode === "boundaries" && (
        <section className="panel stack">
          <h2>Custom Architecture Boundaries</h2>
          <p>
            Define <strong>forbid</strong> rules to block unwanted imports or{" "}
            <strong>allow-only</strong> rules (comma-separated target fragments) to restrict a
            layer's dependencies.
          </p>
          <div className="row" style={{ flexWrap: "wrap" }}>
            <input
              placeholder="Rule name"
              value={newRule.name}
              onChange={(e) => setNewRule({ ...newRule, name: e.target.value })}
            />
            <input
              placeholder="From fragment (e.g. components/)"
              value={newRule.from}
              onChange={(e) => setNewRule({ ...newRule, from: e.target.value })}
            />
            <input
              placeholder="To fragment(s) (e.g. services/)"
              value={newRule.to}
              onChange={(e) => setNewRule({ ...newRule, to: e.target.value })}
            />
            <select
              value={newRule.mode}
              onChange={(e) =>
                setNewRule({ ...newRule, mode: e.target.value as "forbid" | "allow-only" })
              }
            >
              <option value="forbid">Forbid</option>
              <option value="allow-only">Allow only</option>
            </select>
            <select
              value={newRule.severity}
              onChange={(e) =>
                setNewRule({
                  ...newRule,
                  severity: e.target.value as "high" | "medium" | "low",
                })
              }
            >
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
            <button
              className="btn primary"
              onClick={() => {
                if (!newRule.from.trim() || !newRule.to.trim()) {
                  toast.error("Enter both source and target fragments.");
                  return;
                }
                const next: BoundaryRule[] = [
                  ...boundaries,
                  {
                    id: String(Date.now()),
                    name: newRule.name.trim() || `${newRule.from} → ${newRule.to}`,
                    from: newRule.from.trim(),
                    to: newRule.to.trim(),
                    mode: newRule.mode,
                    severity: newRule.severity,
                    enabled: true,
                  },
                ];
                saveBoundaries(next);
                setNewRule({ name: "", from: "", to: "", mode: "forbid", severity: "high" });
                toast.success("Boundary rule added.");
              }}
            >
              Add rule
            </button>
          </div>
          {boundaries.map((rule) => (
            <div
              key={rule.id}
              className="row"
              style={{ borderBottom: "1px solid var(--border)", paddingBottom: 8 }}
            >
              <input
                type="checkbox"
                checked={rule.enabled}
                aria-label={`Toggle ${rule.name}`}
                onChange={(e) =>
                  saveBoundaries(
                    boundaries.map((r) =>
                      r.id === rule.id ? { ...r, enabled: e.target.checked } : r,
                    ),
                  )
                }
              />
              <div className="grow">
                <strong>{rule.name}</strong> · <code>{rule.mode}</code> ·{" "}
                <code>
                  {rule.from} → {rule.to}
                </code>
              </div>
              <small>{rule.severity}</small>
              <button
                className="btn"
                onClick={() => saveBoundaries(boundaries.filter((r) => r.id !== rule.id))}
              >
                Delete
              </button>
            </div>
          ))}
          <h3>Violations · {violations.length}</h3>
          {violations.length === 0 ? (
            <p>No boundary violations detected.</p>
          ) : (
            violations.slice(0, 60).map((v, i) => (
              <div key={i} className="row">
                <strong className={v.severity === "high" ? "red" : "violet"}>{v.severity}</strong>
                <FileLink path={v.source} line={v.line} />
                <span>→</span>
                <FileLink path={v.target} />
                <small>{v.ruleName}</small>
              </div>
            ))
          )}
        </section>
      )}
    </div>
  );
}
