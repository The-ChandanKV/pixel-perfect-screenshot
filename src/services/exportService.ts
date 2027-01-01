import type { RepositoryAnalysis } from "../types/repository";
import { architecture, type Diagram } from "./graphService";

function csvCell(value: string) {
  const safe = /^\s*[=+\-@]/.test(value) ? "'" + value : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}
export function csv(a: RepositoryAnalysis) {
  return [
    "source,target,kind,specifier,line",
    ...a.edges.map((e) =>
      [e.source, e.target, e.kind, e.specifier, String(e.line)].map(csvCell).join(","),
    ),
  ].join("\r\n");
}
const escape = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
export function mermaid(d: Diagram, dir = "LR") {
  const ids = new Map(d.items.map((i, n) => [i.id, "n" + n]));
  return [
    "flowchart " + dir,
    ...d.items.map((i) => `  ${ids.get(i.id)}["${i.label.replace(/[^\p{L}\p{N} ./_-]/gu, "_")}"]`),
    ...d.wires.map((w) => `  ${ids.get(w.source)} -->|${w.count ?? 1}| ${ids.get(w.target)}`),
  ].join("\n");
}
export async function svg(d: Diagram, dir = "LR") {
  const { default: dagre } = await import("dagre");
  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: dir, nodesep: 38, ranksep: 80, marginx: 24, marginy: 24 });
  g.setDefaultEdgeLabel(() => ({}));
  d.items.forEach((i) =>
    g.setNode("n" + i.id, { width: Math.max(180, i.label.length * 9 + 50), height: 60 }),
  );
  d.wires.forEach((w) => g.setEdge("n" + w.source, "n" + w.target));
  dagre.layout(g);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${g.graph().width}" height="${g.graph().height}">
<defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto"><path fill="#a78bfa" d="M0 0L7 3 0 6Z"/></marker></defs>
<rect width="100%" height="100%" fill="#0e1014"/>
${g
  .edges()
  .map(
    (e) =>
      `<polyline points="${g
        .edge(e)
        .points.map((p) => p.x + "," + p.y)
        .join(" ")}" stroke="#a78bfa" fill="none" stroke-width="2" marker-end="url(#arrow)"/>`,
  )
  .join("")}
${d.items
  .map((i) => {
    const n = g.node("n" + i.id);
    return `<rect x="${n.x - n.width / 2}" y="${n.y - 30}" width="${n.width}" height="60" rx="8" fill="#181b21" stroke="${i.color}"/><text x="${n.x}" y="${n.y + 5}" fill="#fff" text-anchor="middle" font-size="14" font-family="monospace">${escape(i.label)}</text>`;
  })
  .join("")}</svg>`;
}

export function report(a: RepositoryAnalysis) {
  const m = a.metrics,
    d = architecture(a, "layer");
  const list = (items: string[]) =>
    items.length ? items.map((s) => "- " + s).join("\n") : "None detected.";
  return [
    "# RepoLens · " + a.name,
    "Analyzed " + a.analyzedAt,
    "## Overview",
    `${m.totalFiles} files · ${m.lines} lines · ${m.sourceFiles} parsed sources · ${m.functions} functions · ${m.classes} classes`,
    "## Languages",
    list(m.languages.map((l) => l.language + " · " + l.files + " files · " + l.lines + " lines")),
    "## Dependencies",
    `${m.internalDependencies} internal links · ${m.externalDependencies} external packages · ${m.unresolvedImports} unresolved`,
    list(a.externalPackages),
    "## Architecture (heuristic)",
    list(d.items.map((i) => i.label + " · " + i.sub)),
    d.wires.length + " cross-layer connections",
    "## Most connected modules",
    list(m.mostConnected.map((f) => f.path + " · " + f.total + " links")),
    "## Circular groups",
    list(a.circularGroups.map((g) => g.join(", "))),
    "## Potential issues and recommendations",
    list(
      a.issues.map(
        (i) => `[${i.severity}] ${i.file} · ${i.title} · ${i.evidence}. ${i.recommendation}`,
      ),
    ),
    "## Warnings",
    list(a.warnings),
    "## Limitations",
    "Static JS/TS imports include type references and literal dynamic imports. Computed imports, aliases, ignored files and framework entry points can change the result. Other supported code languages use heuristic extraction. Impact estimates cannot predict runtime failures.",
  ].join("\n\n");
}
export function download(filename: string, text: string, mime = "text/plain") {
  const url = URL.createObjectURL(new Blob([text], { type: mime + ";charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
