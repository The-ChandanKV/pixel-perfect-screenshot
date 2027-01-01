import type { StoredProject } from "../types/repository";
export type Match = { path: string; line: number; kind: string; text: string };
export function search(p: StoredProject, q: string, limit = 200) {
  const query = q.toLowerCase().trim();
  const hits: Match[] = [];
  if (!query) return hits;
  for (const f of p.analysis.files) {
    if (f.path.toLowerCase().includes(query))
      hits.push({
        path: f.path,
        line: 1,
        kind: f.name.toLowerCase().includes(query) ? "file" : "directory",
        text: f.path,
      });
    for (const s of f.symbols)
      if (s.name.toLowerCase().includes(query))
        hits.push({ path: f.path, line: s.line, kind: s.kind, text: s.name });
    for (const name of f.exports)
      if (name.toLowerCase().includes(query))
        hits.push({ path: f.path, line: f.exportLines[name] ?? 1, kind: "export", text: name });
    if (hits.length >= limit) return hits.slice(0, limit);
  }
  for (const f of p.sourceFiles ?? []) {
    if (!f.content.toLowerCase().includes(query)) continue;
    for (const [i, line] of f.content.split(/\r\n?|\n/).entries()) {
      const index = line.toLowerCase().indexOf(query);
      if (index !== -1)
        hits.push({
          path: f.path,
          line: i + 1,
          kind: "source",
          text: line.slice(Math.max(0, index - 60), index + 100).trim(),
        });
      if (hits.length >= limit) return hits;
    }
  }
  return hits;
}
