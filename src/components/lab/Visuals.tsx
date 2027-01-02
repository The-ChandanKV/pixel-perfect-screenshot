import { useMemo, useState } from "react";
import type { AnalyzedFile } from "../../types/repository";
import { useProject } from "../../stores/workspace";
import { entryPoints } from "../../engine/quality";
import { diagramFor } from "../../services/diagrams";
import { Title, FileLink } from "../common/Common";
import { Canvas } from "../graph/Canvas";
import { Switcher } from "./Shared";

const tones = ["#46d9c7", "#5e9bff", "#b193ff", "#f2b647", "#fc7585"];
const shade = (f: AnalyzedFile) =>
  tones[
    (f.complexity ?? 1) > 15
      ? 4
      : (f.complexity ?? 1) > 10
        ? 3
        : (f.complexity ?? 1) > 5
          ? 2
          : (f.complexity ?? 1) > 1
            ? 1
            : 0
  ]!;
function City({
  files,
  active,
  pick,
}: {
  files: AnalyzedFile[];
  active: string;
  pick: (path: string) => void;
}) {
  const [angle, turn] = useState(36),
    [scale, set] = useState(100);
  const size = Math.ceil(Math.sqrt(files.length)),
    rad = (angle * Math.PI) / 180,
    cos = Math.cos(rad),
    sin = Math.sin(rad);
  const unit = Math.min(95, 520 / size);
  const tallest = Math.max(1, ...files.map((f) => f.lines));
  const project = (x: number, y: number, z: number) => [
    510 + unit * (x * cos - y * sin),
    343 + unit * 0.48 * (x * sin + y * cos) - z,
  ];
  const buildings = files
    .map((f, i) => {
      const x = (i % size) - size / 2 + 0.5,
        y = Math.floor(i / size) - size / 2 + 0.5;
      const h = 7 + Math.min(153, (f.lines / tallest) ** 0.75 * scale * 1.3);
      const corners = [
        [-0.39, -0.39],
        [0.39, -0.39],
        [0.39, 0.39],
        [-0.39, 0.39],
      ] as const;
      const ring = (height: number) => corners.map(([dx, dy]) => project(x + dx, y + dy, height));
      const top = ring(h),
        bottom = ring(0);
      return {
        f,
        top,
        bottom,
        depth: x * sin + y * cos,
        faces: corners
          .map(([a, b], n) => ({ n, light: a + b }))
          .filter(({ n }) => [-cos, sin, cos, -sin][n]! > 0),
      };
    })
    .sort((a, b) => a.depth - b.depth);
  return (
    <div className="lab-city">
      <svg viewBox="0 0 1020 560" aria-label="Three-dimensional file city" role="group">
        {Array.from({ length: size + 1 }, (_, i) => (
          <g key={i} stroke="currentColor" opacity=".13">
            <polyline
              fill="none"
              points={[
                project(i - size / 2, -size / 2, 0),
                project(i - size / 2, size / 2, 0),
              ].join(" ")}
            />
            <polyline
              fill="none"
              points={[
                project(-size / 2, i - size / 2, 0),
                project(size / 2, i - size / 2, 0),
              ].join(" ")}
            />
          </g>
        ))}
        {buildings.map(({ f, top, bottom, faces }) => (
          <g
            key={f.path}
            tabIndex={0}
            role="button"
            aria-label={f.path}
            onClick={() => pick(f.path)}
            onKeyDown={(e) => {
              if (e.key === "Enter") pick(f.path);
            }}
            onFocus={() => pick(f.path)}
            fill={shade(f)}
            stroke={active === f.path ? "var(--foreground)" : "#131526"}
            strokeWidth={active === f.path ? 2 : 0.5}
          >
            <title>{f.path + " · " + f.lines + " lines · " + (f.complexity ?? 1) + " paths"}</title>
            {faces.map(({ n }) => (
              <polygon
                key={n}
                style={{ filter: "brightness(" + (n % 2 ? ".78" : ".54") + ")" }}
                points={[bottom[n], bottom[(n + 1) % 4], top[(n + 1) % 4], top[n]].join(" ")}
              />
            ))}
            <polygon points={top.join(" ")} />
          </g>
        ))}
      </svg>
      <div className="row">
        <label>
          Rotate{" "}
          <input
            type="range"
            aria-label="Rotate city"
            min="0"
            max="360"
            value={angle}
            onChange={(e) => turn(+e.target.value)}
          />
        </label>
        <label>
          Height{" "}
          <input
            type="range"
            min="10"
            max="170"
            value={scale}
            onChange={(e) => set(+e.target.value)}
          />
        </label>
        <small>Height scales with lines relative to the tallest file</small>
      </div>
    </div>
  );
}

const hints: Record<string, string> = {
  "Function calls":
    "Named calls and JSX references matched within files or to a unique direct import. Dynamic dispatch and aliases may be missed.",
  Database:
    "SQL CREATE TABLE and Prisma models. Arrows point from a foreign key to the referenced table.",
  "API flow":
    "Literal HTTP requests → matching route handlers → imported service files. Dynamic routes may be missing.",
  "Entry → API → DB":
    "Unified static flow linking entry files → API routes → service modules → SQL/Prisma tables.",
  "Execution paths": "Static import paths from the chosen entry. Runtime order may differ.",
  Workspaces:
    "Local package.json workspaces connected by declared dependencies and resolved imports.",
};
export function Visuals() {
  const p = useProject(),
    a = p.analysis;
  const [mode, show] = useState("Code city"),
    [filter, set] = useState(""),
    [selected, pick] = useState(""),
    [depth, limit] = useState(3);
  const [entry, select] = useState(() => entryPoints(a, p.rules?.entries)[0] ?? a.files[0]!.path);
  const landscape = ["Code city", "Heatmap"].includes(mode);
  const { diagram, links } = useMemo(
    () => diagramFor(a, mode, entry, depth),
    [a, mode, entry, depth],
  );
  const files = useMemo(
    () =>
      a.files
        .filter((f) => f.fullyAnalyzed && f.path.toLowerCase().includes(filter.toLowerCase()))
        .sort((a, b) =>
          mode === "Heatmap"
            ? (b.complexity ?? 0) - (a.complexity ?? 0)
            : a.path.localeCompare(b.path),
        ),
    [a, filter, mode],
  );
  const chosen = files.find((f) => f.path === selected) ?? files[0];
  const link = links.get(selected);
  return (
    <div className="page stack lab">
      <Title
        title="Visualizations"
        description="Select a building, tile or graph node to inspect its source."
      />
      <Switcher
        items={["Code city", "Heatmap", ...Object.keys(hints)]}
        active={mode}
        change={(m) => {
          show(m);
          pick("");
        }}
      />
      {landscape ? (
        <section className="panel stack">
          <div className="row">
            <input
              placeholder="Filter by file or folder"
              aria-label="Filter visualizations"
              value={filter}
              onChange={(e) => set(e.target.value)}
            />
            <small className="grow">
              Showing {Math.min(300, files.length)} of {files.length} sources
            </small>
            <div className="row">
              <small>Complexity</small>
              {tones.map((c, i) => (
                <span key={c} style={{ color: c }}>
                  ● {["1", "2–5", "6–10", "11–15", "16+"][i]}
                </span>
              ))}
            </div>
          </div>
          {chosen ? (
            <>
              <div className="notice">
                <FileLink path={chosen.path} /> · {chosen.lines} lines · max complexity{" "}
                {chosen.complexity ?? "unknown"}
              </div>
              {mode === "Code city" ? (
                <City files={files.slice(0, 300)} active={chosen.path} pick={pick} />
              ) : (
                <div className="lab-tiles">
                  {files.slice(0, 300).map((f) => (
                    <button
                      key={f.path}
                      className="lab-tile"
                      style={{ borderTopColor: shade(f), background: shade(f) + "18" }}
                      onClick={() => pick(f.path)}
                      aria-pressed={chosen.path === f.path}
                    >
                      <strong>{f.name}</strong>
                      <p>{f.directory}</p>
                      <code>
                        {f.complexity ?? "—"} · {f.lines} lines
                      </code>
                    </button>
                  ))}
                </div>
              )}
            </>
          ) : (
            <p>No matching source files.</p>
          )}
        </section>
      ) : (
        <>
          <p>{hints[mode]}</p>
          {mode === "Execution paths" && (
            <div className="row">
              <label>
                Start file{" "}
                <select value={entry} onChange={(e) => select(e.target.value)}>
                  {a.files.map((f) => (
                    <option key={f.path}>{f.path}</option>
                  ))}
                </select>
              </label>
              <label>
                Depth{" "}
                <select value={depth} onChange={(e) => limit(+e.target.value)}>
                  {[1, 2, 3, 4, 5, 10].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
            </div>
          )}
          <div className="row">
            <small className="grow">
              {diagram.items.length} nodes · {diagram.wires.length} connections
            </small>
            {link && <FileLink path={link.file} line={link.line} />}
          </div>
          {diagram.items.length ? (
            <div className="lab-canvas">
              <Canvas key={mode} diagram={diagram} active={selected} select={pick} />
            </div>
          ) : (
            <div className="panel lab-empty">
              No matching relationships in this snapshot.{" "}
              {mode === "Database"
                ? "Include .sql or .prisma files."
                : mode === "API flow"
                  ? "Include client requests or supported route declarations."
                  : "Try a project with matching source or manifest files."}
            </div>
          )}
        </>
      )}
    </div>
  );
}
