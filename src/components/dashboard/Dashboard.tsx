import { useMemo } from "react";
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from "recharts";
import { ArrowUpRight, Workflow, Lightbulb } from "lucide-react";
import { useProject } from "@/stores/workspace";
import { useProjectNav } from "@/hooks/useProjectNav";
import { fileGraph, subset, colors } from "@/services/graphService";
import { Canvas } from "../graph/Canvas";
import { FileLink, Title } from "../common/Common";

function Bars({ rows, unit }: { rows: { path: string; value: number }[]; unit: string }) {
  const max = rows[0]?.value || 1;
  return (
    <>
      {rows.map(({ path, value }) => (
        <div key={path} className="chartrow">
          <div className="row justify-between">
            {unit === "lines" ? <FileLink path={path} /> : <span>{path}</span>}
            <small>
              {value} {unit}
            </small>
          </div>
          <div>
            <i style={{ width: (100 * value) / max + "%" }} />
          </div>
        </div>
      ))}
    </>
  );
}
export function Dashboard() {
  const { analysis: a, name, analyzedAt } = useProject(),
    m = a.metrics,
    go = useProjectNav();
  const graph = useMemo(() => {
    const g = fileGraph(a);
    const center = m.mostConnected[0]!.path;
    const ids = new Set([center]);
    for (const w of g.wires)
      if (ids.size < 7 && (center === w.source || center === w.target)) {
        ids.add(w.source);
        ids.add(w.target);
      }
    return subset(
      g,
      g.items.filter((i) => ids.has(i.id)),
    );
  }, [a, m]);
  const external = a.edges.filter((e) => e.kind === "external").length;
  return (
    <div className="page">
      <Title
        title={name}
        description={"Overview · Analyzed " + new Date(analyzedAt).toLocaleString()}
      >
        <button className="btn" onClick={() => go("insights")}>
          <Lightbulb /> {a.issues.length} insights
        </button>
        <button className="btn primary" onClick={() => go("graph")}>
          <Workflow />
          Explore graph
        </button>
      </Title>
      <div className="stats">
        {(
          [
            ["Total files", m.totalFiles, "code"],
            ["Total lines", m.lines, "code"],
            ["Analyzed sources", m.sourceFiles, "code"],
            ["Internal dependencies", m.internalDependencies, "graph"],
            ["External packages", m.externalDependencies, "insights"],
            ["Functions", m.functions, "code"],
            ["Classes", m.classes, "code"],
            ["Circular groups", a.circularGroups.length, "insights"],
            ["Unresolved imports", m.unresolvedImports, "insights"],
          ] as const
        ).map(([label, value, page]) => (
          <button key={label} onClick={() => go(page)}>
            <small>{label}</small>
            <strong>{value.toLocaleString()}</strong>
          </button>
        ))}
      </div>
      <div className="dash">
        <section className="panel">
          <h2>Languages</h2>
          <div className="row justify-center">
            <div style={{ width: 160, height: 160 }}>
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={m.languages}
                    dataKey="files"
                    nameKey="language"
                    innerRadius={55}
                    outerRadius={75}
                    stroke="var(--muted)"
                    isAnimationActive={false}
                  >
                    {m.languages.map((l, i) => (
                      <Cell key={l.language} fill={Object.values(colors)[i % 8]} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{ background: "var(--card)", borderColor: "var(--border)" }}
                    itemStyle={{ color: "var(--foreground)" }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="grow">
              {m.languages.map((l, i) => (
                <div className="listrow" key={l.language}>
                  <span>
                    <span style={{ color: Object.values(colors)[i % 8] }}>●</span> {l.language}
                  </span>
                  {l.files}
                </div>
              ))}
            </div>
          </div>
        </section>
        <section className="panel">
          <h2>
            Dependency map{" "}
            <button className="icon" title="Open graph" onClick={() => go("graph")}>
              <ArrowUpRight />
            </button>
          </h2>
          <div style={{ height: 235 }}>
            <Canvas
              compact
              diagram={graph}
              select={(path) => go("graph", path)}
              open={(path) => go("code", path)}
            />
          </div>
        </section>
        <section className="panel">
          <h2>Most connected modules</h2>
          {m.mostConnected.map((item) => (
            <div className="listrow" key={item.path}>
              <FileLink path={item.path} />
              <button title="Open graph" onClick={() => go("graph", item.path)}>
                {item.total} links ↗
              </button>
            </div>
          ))}
        </section>
        <section className="panel">
          <h2>Largest files</h2>
          <Bars rows={m.largestFiles.map((f) => ({ ...f, value: f.lines }))} unit="lines" />
        </section>
        <section className="panel">
          <h2>Top folders</h2>
          <Bars rows={m.folders.slice(0, 10).map((f) => ({ ...f, value: f.files }))} unit="files" />
        </section>
        <section className="panel">
          <h2>Import relationships</h2>
          <Bars
            rows={[
              { path: "Internal", value: m.internalDependencies },
              { path: "External", value: external },
            ].sort((a, b) => b.value - a.value)}
            unit="links"
          />
          <h3 className="mt-6">External packages</h3>
          <code>{a.externalPackages.join(" · ") || "None detected"}</code>
        </section>
        <section className="panel">
          <h2>Potential issues</h2>
          {a.issues.slice(0, 5).map((i) => (
            <button key={i.id} className="listrow w-full" onClick={() => go("insights", i.file)}>
              {i.title}
              <small>{i.file}</small>
            </button>
          ))}
          {!a.issues.length && <p>No issues detected.</p>}
        </section>
        <section className="panel">
          <h2>Analysis warnings</h2>
          {a.warnings.slice(0, 100).map((w, i) => (
            <p key={i}>{w}</p>
          ))}
          {!a.warnings.length && <p>No scan warnings.</p>}
          <p className="mt-4">
            {m.totalFiles - m.sourceFiles} files have metadata only. JavaScript and TypeScript use
            syntax trees. Other code languages use approximate import and symbol matching.
          </p>
        </section>
      </div>
    </div>
  );
}
