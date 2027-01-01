import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useProject, useWorkspace } from "@/stores/workspace";
import { useProjectNav } from "@/hooks/useProjectNav";
import { architecture, type Mode } from "@/services/graphService";
import { mermaid, svg, download } from "@/services/exportService";
import { Title, FileLink } from "../common/Common";
import { Canvas } from "../graph/Canvas";
export function Architecture() {
  const a = useProject().analysis,
    go = useProjectNav();
  const [mode, set] = useState<Mode>("folder"),
    [expanded, expand] = useState<string[]>([]),
    [active, select] = useState(""),
    [direction, orient] = useState(useWorkspace((s) => s.settings.direction));
  const diagram = useMemo(() => architecture(a, mode, expanded), [a, mode, expanded]);
  const item = diagram.items.find((i) => i.id === active);
  const byId = new Map(diagram.items.map((i) => [i.id, i.label]));
  async function exportSvg() {
    try {
      download("architecture.svg", await svg(diagram, direction), "image/svg+xml");
    } catch {
      toast.error("Diagram too large. Collapse modules or export Mermaid.");
    }
  }
  return (
    <div className="page stack">
      <Title
        title="Architecture"
        description="Directed links count imports between groups. Application layers are inferred from filenames and folders."
      />
      <div className="row">
        <select
          aria-label="Architecture grouping"
          value={mode}
          onChange={(e) => {
            set(e.target.value as Mode);
            expand([]);
            select("");
          }}
        >
          <option value="folder">Folders</option>
          <option value="module">Modules</option>
          <option value="layer">Layers (heuristic)</option>
        </select>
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
            <button className="btn self-start" onClick={() => expand([...expanded, item.label])}>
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
    </div>
  );
}
