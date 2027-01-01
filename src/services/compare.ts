import type { RepositoryAnalysis as Analysis } from "../types/repository";
import { indexEdges } from "../engine/graph";
import type { Diagram } from "./graphService";

export const changeColors = {
  Added: "#36cc97",
  Removed: "#f16a80",
  Modified: "#e8b444",
  Affected: "#9a81ff",
  Unverified: "#94a3b8",
};
export type Change = keyof typeof changeColors;
export function compare(before: Analysis, after: Analysis) {
  const base = new Map(before.files.map((f) => [f.path, f])),
    head = new Map(after.files.map((f) => [f.path, f]));
  const changes = new Map<string, Change>();
  for (const [path, f] of head) {
    const old = base.get(path);
    if (!old) changes.set(path, "Added");
    else if (
      old.bytes !== f.bytes ||
      old.lines !== f.lines ||
      (old.fingerprint !== f.fingerprint && !!old.fingerprint && !!f.fingerprint)
    )
      changes.set(path, "Modified");
    else if (!old.fingerprint || !f.fingerprint) changes.set(path, "Unverified");
  }
  for (const path of base.keys()) if (!head.has(path)) changes.set(path, "Removed");
  const edges = [...after.edges, ...before.edges];
  const incoming = indexEdges(edges).incoming;
  for (const [path, status] of changes)
    if (status !== "Unverified")
      for (const n of incoming.get(path) ?? []) if (!changes.has(n)) changes.set(n, "Affected");
  const wires = new Map<string, Diagram["wires"][number]>();
  for (const { source, target, kind } of edges)
    if (kind === "internal" && changes.has(source) && changes.has(target))
      wires.set(JSON.stringify([source, target]), { source, target });
  const diagram: Diagram = {
    items: [...changes].map(([id, status]) => ({
      id,
      label: id.split("/").at(-1)!,
      color: changeColors[status],
      sub: status + " · " + id,
    })),
    wires: [...wires.values()],
  };
  const cycles = new Set(before.circularGroups.map((g) => JSON.stringify(g)));
  const introduced = after.circularGroups.filter((g) => !cycles.has(JSON.stringify(g)));
  const versions = new Map(
    before.detail?.packages.map((p) => [p.file + "\n" + p.name, p.version || p.requested]),
  );
  const packages = (after.detail?.packages ?? []).flatMap((p) => {
    const key = p.file + "\n" + p.name,
      old = versions.get(key),
      value = p.version || p.requested;
    versions.delete(key);
    return old === value ? [] : [p.name + " · " + (old ?? "added") + " → " + value];
  });
  for (const [key, value] of versions)
    packages.push(key.split("\n")[1] + " · " + value + " → removed");
  return { changes, diagram, introduced, packages };
}
