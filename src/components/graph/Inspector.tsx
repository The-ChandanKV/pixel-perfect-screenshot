import { useState } from "react";
import { patchProject } from "@/stores/workspace";
import { X, ExternalLink } from "lucide-react";
import { useMemo } from "react";
import { useProject, selectFile } from "@/stores/workspace";
import { useProjectNav } from "@/hooks/useProjectNav";
import { indexEdges } from "@/engine/graph";
import { Star } from "../common/Common";
function Note({ path }: { path: string }) {
  const p = useProject(),
    [value, set] = useState(p.notes?.[path] ?? "");
  return (
    <details className="lab-note">
      <summary>{p.notes?.[path] ? "View annotation" : "Add annotation"}</summary>
      <textarea
        aria-label="File annotation"
        placeholder="Notes saved with this project"
        rows={3}
        maxLength={3000}
        value={value}
        onChange={(e) => set(e.target.value)}
      />
      <button
        className="btn"
        onClick={() => {
          const notes = { ...p.notes };
          if (value.trim()) notes[path] = value.trim();
          else delete notes[path];
          patchProject({ notes });
          set(value.trim());
        }}
        disabled={value === (p.notes?.[path] ?? "")}
      >
        Save note
      </button>
    </details>
  );
}
export function Inspector({
  path,
  close,
  code = false,
  onSelect,
}: {
  path: string;
  close: () => void;
  code?: boolean;
  onSelect?: (path: string) => void;
}) {
  const a = useProject().analysis,
    go = useProjectNav();
  const { incoming, outgoing } = useMemo(() => indexEdges(a.edges), [a]);
  const f = a.files.find((f) => f.path === path);
  if (!f) return null;
  const jump = (line: number) => (code ? selectFile(path, line) : go("code", path, line));
  const visit = (p: string) => (onSelect ? onSelect(p) : selectFile(p));
  return (
    <aside className="inspect" aria-label="File inspector">
      <div className="row">
        <strong className="grow">{f.name}</strong>
        <Star path={path} />
        <button className="icon" title="Close inspector" onClick={close}>
          <X />
        </button>
      </div>
      <code>{path}</code>
      <p>
        {f.language} · {f.lines} lines · {f.bytes.toLocaleString()} B
      </p>
      {!f.fullyAnalyzed && <small>Source and metadata only</small>}
      <div className="row mt-3">
        <button className="btn" onClick={() => go(code ? "graph" : "code", path)}>
          {code ? "Graph" : "View source"}
        </button>
        <button className="btn" onClick={() => go("impact", path)}>
          Impact
        </button>
        <button className="btn" onClick={() => go("assistant", path)}>
          Explain
        </button>
      </div>
      <Note key={path} path={path} />
      {[
        ["Dependencies", outgoing.get(path)],
        ["Dependents", incoming.get(path)],
      ].map(([label, list]) => {
        const paths = list as string[] | undefined;
        return (
          <section key={String(label)} id={String(label).toLowerCase()}>
            <h3>
              {String(label)} · {paths?.length ?? 0}
            </h3>
            {paths?.map((p) => (
              <button key={p} onClick={() => visit(p)}>
                {p}
              </button>
            ))}
          </section>
        );
      })}
      <section>
        <h3>Imports · {f.imports.length}</h3>
        {f.imports.map((i, n) => {
          const target = i.resolvedPath;
          return (
            <div className="row" key={n}>
              <button onClick={() => jump(i.line)}>
                <small>L{i.line}</small> {i.specifier} <small>{i.type}</small>
              </button>
              {target && (
                <button title={"Open " + target} onClick={() => visit(target)}>
                  <ExternalLink />
                </button>
              )}
            </div>
          );
        })}
      </section>
      <section>
        <h3>Exports · {f.exports.length}</h3>
        {f.exports.map((n) => (
          <button key={n} onClick={() => jump(f.exportLines[n] ?? 1)}>
            {n}
          </button>
        ))}
      </section>
      <section>
        <h3>Symbols · {f.symbols.length}</h3>
        {f.symbols.map((s, i) => (
          <button key={i} onClick={() => jump(s.line)}>
            <small>{s.kind}</small> {s.name} <small>L{s.line}</small>
          </button>
        ))}
      </section>
      <section>
        <h3>Related issues</h3>
        {f.warnings.map((w) => (
          <p key={w}>{w}</p>
        ))}
        {a.issues
          .filter((i) => i.file === path)
          .map((i) => (
            <button key={i.id} onClick={() => go("insights", path)}>
              {i.title}
              <small> {i.evidence}</small>
            </button>
          ))}
      </section>
    </aside>
  );
}
