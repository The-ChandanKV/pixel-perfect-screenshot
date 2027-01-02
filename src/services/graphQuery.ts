import type { RepositoryAnalysis } from "../types/repository";
import { dependencyPath, indexEdges, reverseImpact } from "../engine/graph";
import { evaluate, standard, type Rules } from "../engine/quality";

export type GraphQueryKind =
  "paths" | "cycles" | "dependencies" | "dependents" | "api" | "findings" | "language";

export interface SavedQuery {
  id: string;
  name: string;
  kind: GraphQueryKind;
  from?: string;
  to?: string;
  target?: string;
  depth?: number;
  filter?: string;
  language?: string;
  severity?: string;
  confidence?: string;
  createdAt: string;
}

export interface QueryResultRow {
  title: string;
  file?: string;
  line?: number;
  detail: string;
  badge?: string;
}

export function runGraphQuery(
  query: SavedQuery,
  analysis: RepositoryAnalysis,
  rules: Rules = standard,
): { summary: string; rows: QueryResultRow[]; highlightedFiles: string[] } {
  const rows: QueryResultRow[] = [];
  const files = new Set<string>();
  const f = (query.filter ?? "").toLowerCase().trim();

  if (query.kind === "paths") {
    const from = query.from?.trim() ?? "";
    const to = query.to?.trim() ?? "";
    if (!from || !to) {
      return { summary: "Choose both source and target files.", rows: [], highlightedFiles: [] };
    }
    const chain = dependencyPath(from, to, analysis.edges);
    if (!chain.length) {
      return {
        summary: `No directed dependency path from ${from} to ${to}.`,
        rows: [],
        highlightedFiles: [from, to],
      };
    }
    chain.forEach((p, idx) => {
      files.add(p);
      rows.push({
        title: p,
        file: p,
        line: 1,
        detail: idx === 0 ? "Origin" : `Hop ${idx} from ${chain[idx - 1]}`,
        badge: `step ${idx}`,
      });
    });
    return {
      summary: `Shortest path has ${chain.length - 1} hop(s).`,
      rows,
      highlightedFiles: [...files],
    };
  }

  if (query.kind === "cycles") {
    const groups = analysis.circularGroups.filter(
      (g) => !f || g.some((p) => p.toLowerCase().includes(f)),
    );
    for (const [i, group] of groups.entries()) {
      for (const p of group) files.add(p);
      rows.push({
        title: `Cycle group #${i + 1} (${group.length} files)`,
        file: group[0]!,
        detail: group.join(" → "),
        badge: "cycle",
      });
    }
    return {
      summary: `${groups.length} circular group(s) matched.`,
      rows,
      highlightedFiles: [...files],
    };
  }

  if (query.kind === "dependencies") {
    const target = query.target?.trim() ?? "";
    const { outgoing } = indexEdges(analysis.edges);
    const maxDepth = query.depth ?? 2;
    const seen = new Map<string, number>([[target, 0]]);
    for (const [path, depth] of seen) {
      if (depth >= maxDepth) continue;
      for (const next of outgoing.get(path) ?? []) {
        if (!seen.has(next)) seen.set(next, depth + 1);
      }
    }
    seen.delete(target);
    if (target) files.add(target);
    for (const [path, depth] of seen) {
      if (f && !path.toLowerCase().includes(f)) continue;
      files.add(path);
      rows.push({
        title: path,
        file: path,
        line: 1,
        detail: `Depth ${depth} dependency of ${target}`,
        badge: `d${depth}`,
      });
    }
    return {
      summary: `${rows.length} dependencies found for ${target || "—"}.`,
      rows,
      highlightedFiles: [...files],
    };
  }

  if (query.kind === "dependents") {
    const target = query.target?.trim() ?? "";
    const hits = reverseImpact(target, analysis.edges, query.depth ?? 3);
    if (target) files.add(target);
    for (const h of hits) {
      if (f && !h.path.toLowerCase().includes(f)) continue;
      files.add(h.path);
      rows.push({
        title: h.path,
        file: h.path,
        line: 1,
        detail: `Depth ${h.depth} dependent of ${target}`,
        badge: `d${h.depth}`,
      });
    }
    return {
      summary: `${rows.length} dependents impacted by ${target || "—"}.`,
      rows,
      highlightedFiles: [...files],
    };
  }

  if (query.kind === "api") {
    const routes = (analysis.detail?.api ?? []).filter(
      (r) =>
        !f ||
        r.route.toLowerCase().includes(f) ||
        r.file.toLowerCase().includes(f) ||
        r.method.toLowerCase().includes(f),
    );
    for (const r of routes) {
      files.add(r.file);
      rows.push({
        title: `${r.method} ${r.route}`,
        file: r.file,
        line: r.line,
        detail: `${r.side} in ${r.file}`,
        badge: r.side,
      });
    }
    return {
      summary: `${rows.length} API route reference(s) matched.`,
      rows,
      highlightedFiles: [...files],
    };
  }

  if (query.kind === "findings") {
    const q = evaluate(analysis, rules);
    const sev = (query.severity ?? "").toLowerCase();
    for (const i of q.issues) {
      const iSev = i.points >= 4 ? "high" : i.points >= 2 ? "medium" : "low";
      if (sev && iSev !== sev) continue;
      if (
        f &&
        !i.file.toLowerCase().includes(f) &&
        !i.category.toLowerCase().includes(f) &&
        !i.message.toLowerCase().includes(f)
      )
        continue;
      files.add(i.file);
      rows.push({ title: i.category, file: i.file, line: i.line, detail: i.message, badge: iSev });
    }
    for (const s of analysis.security?.findings ?? []) {
      if (sev && s.severity !== sev) continue;
      if (
        f &&
        !s.file.toLowerCase().includes(f) &&
        !s.title.toLowerCase().includes(f) &&
        !s.category.toLowerCase().includes(f)
      )
        continue;
      files.add(s.file);
      rows.push({
        title: s.ruleId,
        file: s.file,
        line: s.line,
        detail: `${s.title} (${s.confidence})`,
        badge: s.severity,
      });
    }
    return { summary: `${rows.length} finding(s) matched.`, rows, highlightedFiles: [...files] };
  }

  // language-specific relationships
  const lang = query.language?.trim() ?? "";
  const conf = query.confidence?.trim() ?? "";
  const fileMap = new Map(analysis.files.map((item) => [item.path, item]));
  for (const e of analysis.edges) {
    const sf = fileMap.get(e.source);
    if (!sf) continue;
    if (lang && sf.language !== lang) continue;
    if (conf && e.confidence !== conf) continue;
    if (f && !e.source.toLowerCase().includes(f) && !e.target.toLowerCase().includes(f)) continue;
    files.add(e.source);
    if (e.kind === "internal") files.add(e.target);
    rows.push({
      title: `${e.source} → ${e.target}`,
      file: e.source,
      line: e.line,
      detail: `${e.kind} · ${e.specifier}`,
      badge: e.confidence ?? "heuristic",
    });
    if (rows.length >= 250) break;
  }
  return {
    summary: `${rows.length} relationship(s) matched${rows.length >= 250 ? " (capped at 250)" : ""}.`,
    rows,
    highlightedFiles: [...files],
  };
}

export function encodeShareableQuery(query: SavedQuery): string {
  const json = JSON.stringify(query);
  const bytes = new TextEncoder().encode(json);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return "repolens-q:" + btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export function decodeShareableQuery(encoded: string): SavedQuery {
  const clean = encoded.trim().replace(/^repolens-q:/, "");
  if (!clean || clean.length > 8000) throw new Error("Invalid shareable query string.");
  const b64 = clean.replaceAll("-", "+").replaceAll("_", "/");
  const binary = atob(b64);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  const parsed = JSON.parse(new TextDecoder().decode(bytes)) as SavedQuery;
  if (!parsed || typeof parsed.name !== "string" || typeof parsed.kind !== "string") {
    throw new Error("Malformed query payload.");
  }
  return parsed;
}
