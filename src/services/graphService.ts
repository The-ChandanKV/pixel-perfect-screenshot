import { indexEdges } from "@/engine/graph";
import type { AnalyzedFile, RepositoryAnalysis } from "@/types/repository";

export const colors = {
  ts: "#559cff",
  tsx: "#22d3ee",
  jsx: "#22d3ee",
  js: "#f5cc47",
  css: "#b28bff",
  json: "#42d594",
  config: "#fb923c",
  other: "#9ca3af",
};
export function fileColor(f: AnalyzedFile) {
  return /config\.|\/config\/|^package\.json/.test(f.path) ? colors.config : colors[f.kind];
}
export type Item = {
  id: string;
  label: string;
  sub: string;
  color: string;
  file?: AnalyzedFile;
  inc?: number;
  out?: number;
  warning?: boolean;
  members?: string[];
  x?: number;
  y?: number;
};
export type Wire = { source: string; target: string; cycle?: boolean; count?: number };
export type Diagram = { items: Item[]; wires: Wire[] };
export type Mode = "folder" | "module" | "layer";
export function groupFor(f: AnalyzedFile, mode: Mode) {
  if (mode === "folder") return f.directory;
  if (mode === "module") return f.directory.replace(/^src\//, "").split("/")[0]!;
  for (const [label, pattern] of [
    ["Configuration", /config|package\.json/],
    ["Presentation", /pages?|views?|routes?|app\.tsx|\.css$/],
    ["Components", /components?|ui\//],
    ["Services", /services?|api\//],
    ["Utilities", /utils?|helpers?/],
    ["Types", /types?|models?|\.d\.ts$/],
    ["Data", /data|storage|database/],
    ["Business logic", /hooks?|context|store|logic|domain/],
  ] as const)
    if (pattern.test(f.path.toLowerCase())) return label;
  return "Other";
}
export function architecture(a: RepositoryAnalysis, mode: Mode, expanded: string[] = []): Diagram {
  const groups = new Map<string, Item>(),
    mapping = new Map<string, string>(),
    edges = new Map<string, Wire>();
  for (const f of a.files) {
    const group = groupFor(f, mode);
    const id = expanded.includes(group) ? f.path : "group:" + group;
    mapping.set(f.path, id);
    if (id === f.path)
      groups.set(id, { id, label: f.name, sub: f.directory, color: fileColor(f), file: f });
    else {
      if (!groups.has(id))
        groups.set(id, {
          id,
          label: group,
          sub: "",
          color: Object.values(colors)[groups.size % 8]!,
          members: [],
        });
      const item = groups.get(id)!;
      item.members!.push(f.path);
      item.sub = item.members!.length + " files";
    }
  }
  for (const e of a.edges) {
    if (e.kind !== "internal") continue;
    const source = mapping.get(e.source)!,
      target = mapping.get(e.target)!;
    if (source === target) continue;
    const key = JSON.stringify([source, target]);
    edges.set(key, { source, target, count: (edges.get(key)?.count ?? 0) + 1 });
  }
  return { items: [...groups.values()], wires: [...edges.values()] };
}
export function fileGraph(a: RepositoryAnalysis, external = false): Diagram {
  const { incoming, outgoing } = indexEdges(a.edges);
  const issues = new Set(a.issues.map((i) => i.file));
  const groups = new Map<string, number>();
  a.circularGroups.forEach((group, i) => group.forEach((p) => groups.set(p, i)));
  const items: Item[] = a.files.map((file) => ({
    id: file.path,
    label: file.name,
    sub: file.directory,
    color: fileColor(file),
    file,
    inc: incoming.get(file.path)?.length ?? 0,
    out: outgoing.get(file.path)?.length ?? 0,
    warning: issues.has(file.path) || !!file.warnings.length,
  }));
  const wires: Wire[] = [];
  const packages = new Set<string>();
  for (const e of a.edges) {
    if (e.kind === "internal")
      wires.push({
        source: e.source,
        target: e.target,
        cycle: groups.has(e.source) && groups.get(e.source) === groups.get(e.target),
      });
    if (external && e.kind === "external") {
      const target = "external:" + e.target;
      packages.add(target);
      wires.push({ source: e.source, target });
    }
  }
  for (const id of packages)
    items.push({ id, label: id.slice(9), sub: "External module", color: colors.other });
  return { items, wires };
}
export function subset(d: Diagram, items: Item[]): Diagram {
  const ids = new Set(items.map((i) => i.id));
  return { items, wires: d.wires.filter((e) => ids.has(e.source) && ids.has(e.target)) };
}
export function neighbors(d: Diagram, id: string, depth: number, mode = "both") {
  const seen = new Set([id]);
  for (let i = 0; i < depth; i++) {
    const before = new Set(seen);
    for (const e of d.wires) {
      if (mode !== "dependents" && before.has(e.source)) seen.add(e.target);
      if (mode !== "dependencies" && before.has(e.target)) seen.add(e.source);
    }
  }
  return seen;
}

/**
 * Automatically cluster large graphs by module/folder when total nodes exceed `threshold`,
 * keeping navigation interactive without losing cross-cluster edge counts.
 */
export function clusteredOverview(
  a: RepositoryAnalysis,
  threshold = 180,
  preferredMode: Mode = "module",
): { diagram: Diagram; clustered: boolean; totalFiles: number } {
  if (a.files.length <= threshold) {
    return { diagram: fileGraph(a), clustered: false, totalFiles: a.files.length };
  }
  return {
    diagram: architecture(a, preferredMode),
    clustered: true,
    totalFiles: a.files.length,
  };
}
