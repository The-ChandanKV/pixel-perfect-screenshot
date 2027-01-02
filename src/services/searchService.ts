import type { StoredProject } from "../types/repository";
export type Match = { path: string; line: number; kind: string; text: string };

type IndexEntry = { path: string; line: number; kind: string; text: string; lower: string };
type SearchIndex = {
  signature: string;
  metadata: IndexEntry[];
  sourceByPath: Map<string, string[]>;
};

const indexCache = new WeakMap<StoredProject, SearchIndex>();

function buildIndex(p: StoredProject): SearchIndex {
  const sig = `${p.analysis.analyzedAt}:${p.analysis.files.length}:${p.sourceFiles?.length ?? 0}`;
  const existing = indexCache.get(p);
  if (existing && existing.signature === sig) return existing;

  const metadata: IndexEntry[] = [];
  for (const f of p.analysis.files) {
    const pathLower = f.path.toLowerCase();
    const nameLower = f.name.toLowerCase();
    metadata.push({
      path: f.path,
      line: 1,
      kind: nameLower ? "file" : "directory",
      text: f.path,
      lower: pathLower,
    });
    for (const s of f.symbols) {
      metadata.push({
        path: f.path,
        line: s.line,
        kind: s.kind,
        text: s.name,
        lower: s.name.toLowerCase(),
      });
    }
    for (const name of f.exports) {
      metadata.push({
        path: f.path,
        line: f.exportLines[name] ?? 1,
        kind: "export",
        text: name,
        lower: name.toLowerCase(),
      });
    }
  }

  const sourceByPath = new Map<string, string[]>();
  for (const sf of p.sourceFiles ?? []) {
    sourceByPath.set(sf.path, sf.content.split(/\r\n?|\n/));
  }

  const built: SearchIndex = { signature: sig, metadata, sourceByPath };
  indexCache.set(p, built);
  return built;
}

export function search(p: StoredProject, q: string, limit = 200): Match[] {
  const query = q.toLowerCase().trim();
  const hits: Match[] = [];
  if (!query) return hits;

  const index = buildIndex(p);
  for (const entry of index.metadata) {
    if (!entry.lower.includes(query)) continue;
    let kind = entry.kind;
    if (kind === "file") {
      const base = entry.path.split("/").at(-1)?.toLowerCase() ?? "";
      if (!base.includes(query)) kind = "directory";
    }
    hits.push({ path: entry.path, line: entry.line, kind, text: entry.text });
    if (hits.length >= limit) return hits;
  }

  for (const [path, lines] of index.sourceByPath) {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      const idx = line.toLowerCase().indexOf(query);
      if (idx !== -1) {
        hits.push({
          path,
          line: i + 1,
          kind: "source",
          text: line.slice(Math.max(0, idx - 60), idx + 100).trim(),
        });
        if (hits.length >= limit) return hits;
      }
    }
  }
  return hits;
}
