import type { RepositoryAnalysis, SourceInput } from "../types/repository";
import { indexEdges } from "../engine/graph";
import { evaluate, standard, type Rules } from "../engine/quality";
import type { TestMapSummary } from "../engine/testMap";

export interface DiffLine {
  type: "context" | "add" | "remove";
  oldLine?: number;
  newLine?: number;
  text: string;
}

export interface FileRename {
  from: string;
  to: string;
  similarity: number;
  exact: boolean;
}

export interface EdgeChange {
  source: string;
  target: string;
  kind: "added" | "removed";
}

export interface RiskItem {
  file: string;
  score: number;
  reasons: string[];
}

export interface ReviewSummary {
  title: string;
  filesChanged: number;
  renames: FileRename[];
  addedEdges: EdgeChange[];
  removedEdges: EdgeChange[];
  introducedCycles: string[][];
  riskItems: RiskItem[];
  scoreDelta: number;
  debtDelta: number;
  beforeScore: number;
  afterScore: number;
  securityDelta: number;
  relevantCoverage: Array<{ file: string; pct: number; missed: number }>;
  markdown: string;
}

/**
 * Myers/LCS line-by-line diff bounded for browser responsiveness.
 */
export function diffLines(beforeText: string, afterText: string, contextLines = 3): DiffLine[] {
  const a = beforeText ? beforeText.split(/\r?\n/) : [];
  const b = afterText ? afterText.split(/\r?\n/) : [];
  const maxLines = 1500;
  if (a.length > maxLines || b.length > maxLines) {
    // Fallback fast prefix/suffix diff for very large files
    let prefix = 0;
    while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++;
    let suffix = 0;
    while (
      suffix < a.length - prefix &&
      suffix < b.length - prefix &&
      a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
    ) {
      suffix++;
    }
    const out: DiffLine[] = [];
    for (let i = Math.max(0, prefix - contextLines); i < prefix; i++) {
      out.push({ type: "context", oldLine: i + 1, newLine: i + 1, text: a[i]! });
    }
    for (let i = prefix; i < a.length - suffix; i++) {
      out.push({ type: "remove", oldLine: i + 1, text: a[i]! });
    }
    for (let i = prefix; i < b.length - suffix; i++) {
      out.push({ type: "add", newLine: i + 1, text: b[i]! });
    }
    const tailEnd = Math.min(suffix, contextLines);
    for (let i = 0; i < tailEnd; i++) {
      const ai = a.length - suffix + i;
      const bi = b.length - suffix + i;
      out.push({ type: "context", oldLine: ai + 1, newLine: bi + 1, text: a[ai]! });
    }
    return out;
  }

  // Trim shared prefix/suffix before DP
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }

  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  const n = midA.length;
  const m = midB.length;

  const dp: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i]![j] =
        midA[i] === midB[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    }
  }

  const raw: DiffLine[] = [];
  for (let i = 0; i < start; i++)
    raw.push({ type: "context", oldLine: i + 1, newLine: i + 1, text: a[i]! });
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (midA[i] === midB[j]) {
      raw.push({ type: "context", oldLine: start + i + 1, newLine: start + j + 1, text: midA[i]! });
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      raw.push({ type: "remove", oldLine: start + i + 1, text: midA[i]! });
      i++;
    } else {
      raw.push({ type: "add", newLine: start + j + 1, text: midB[j]! });
      j++;
    }
  }
  while (i < n) raw.push({ type: "remove", oldLine: start + i + 1, text: midA[i++]! });
  while (j < m) raw.push({ type: "add", newLine: start + j + 1, text: midB[j++]! });
  for (let k = 0; k < a.length - endA; k++) {
    raw.push({ type: "context", oldLine: endA + k + 1, newLine: endB + k + 1, text: a[endA + k]! });
  }

  // Filter to context windows around changed lines
  const changedIndices = raw
    .map((l, idx) => (l.type !== "context" ? idx : -1))
    .filter((v) => v >= 0);
  if (!changedIndices.length) return [];
  const keep = new Set<number>();
  for (const idx of changedIndices) {
    for (
      let k = Math.max(0, idx - contextLines);
      k <= Math.min(raw.length - 1, idx + contextLines);
      k++
    ) {
      keep.add(k);
    }
  }
  return raw.filter((_, idx) => keep.has(idx));
}

function jaccardSimilarity(aText: string, bText: string): number {
  const tokens = (s: string) =>
    new Set(
      s
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l.length > 2),
    );
  const A = tokens(aText);
  const B = tokens(bText);
  if (!A.size && !B.size) return 1;
  if (!A.size || !B.size) return 0;
  let shared = 0;
  for (const item of A) if (B.has(item)) shared++;
  return shared / (A.size + B.size - shared);
}

export function detectRenames(
  before: RepositoryAnalysis,
  after: RepositoryAnalysis,
  beforeSources?: SourceInput[],
  afterSources?: SourceInput[],
): FileRename[] {
  const beforePaths = new Map(before.files.map((f) => [f.path, f]));
  const afterPaths = new Map(after.files.map((f) => [f.path, f]));
  const removed = [...beforePaths.values()].filter((f) => !afterPaths.has(f.path));
  const added = [...afterPaths.values()].filter((f) => !beforePaths.has(f.path));
  const beforeSrc = new Map((beforeSources ?? []).map((s) => [s.path, s.content]));
  const afterSrc = new Map((afterSources ?? []).map((s) => [s.path, s.content]));

  const renames: FileRename[] = [];
  const claimedAdded = new Set<string>();

  // 1. Exact fingerprint matches
  for (const rem of removed) {
    if (!rem.fingerprint) continue;
    const hit = added.find(
      (a) => !claimedAdded.has(a.path) && a.fingerprint && a.fingerprint === rem.fingerprint,
    );
    if (hit) {
      claimedAdded.add(hit.path);
      renames.push({ from: rem.path, to: hit.path, similarity: 1, exact: true });
    }
  }

  // 2. High-similarity content or symbol matches for remaining removed/added pairs
  const matchedRemoved = new Set(renames.map((r) => r.from));
  for (const rem of removed) {
    if (matchedRemoved.has(rem.path)) continue;
    let best: { file: string; score: number } | undefined;
    const remText = beforeSrc.get(rem.path);
    const remSyms = new Set(rem.symbols.map((s) => s.name));
    for (const add of added) {
      if (claimedAdded.has(add.path) || add.extension !== rem.extension) continue;
      const addText = afterSrc.get(add.path);
      let sim = 0;
      if (remText !== undefined && addText !== undefined) {
        sim = jaccardSimilarity(remText, addText);
      } else if (remSyms.size > 0 && add.symbols.length > 0) {
        const shared = add.symbols.filter((s) => remSyms.has(s.name)).length;
        sim = shared / new Set([...remSyms, ...add.symbols.map((s) => s.name)]).size;
      }
      if (sim >= 0.65 && (!best || sim > best.score)) {
        best = { file: add.path, score: sim };
      }
    }
    if (best) {
      claimedAdded.add(best.file);
      renames.push({
        from: rem.path,
        to: best.file,
        similarity: Number(best.score.toFixed(2)),
        exact: false,
      });
    }
  }

  return renames;
}

export function buildReviewSummary(
  title: string,
  before: RepositoryAnalysis,
  after: RepositoryAnalysis,
  options: {
    beforeSources?: SourceInput[];
    afterSources?: SourceInput[];
    rules?: Rules;
    testMap?: TestMapSummary;
  } = {},
): ReviewSummary {
  const rules = options.rules ?? standard;
  const renames = detectRenames(before, after, options.beforeSources, options.afterSources);
  const renameMap = new Map(renames.map((r) => [r.from, r.to]));

  const beforeEdgeSet = new Set(
    before.edges
      .filter((e) => e.kind === "internal")
      .map((e) => `${renameMap.get(e.source) ?? e.source}\0${renameMap.get(e.target) ?? e.target}`),
  );
  const afterEdgeSet = new Set(
    after.edges.filter((e) => e.kind === "internal").map((e) => `${e.source}\0${e.target}`),
  );

  const addedEdges: EdgeChange[] = [];
  for (const key of afterEdgeSet) {
    if (!beforeEdgeSet.has(key)) {
      const [source, target] = key.split("\0") as [string, string];
      addedEdges.push({ source, target, kind: "added" });
    }
  }
  const removedEdges: EdgeChange[] = [];
  for (const key of beforeEdgeSet) {
    if (!afterEdgeSet.has(key)) {
      const [source, target] = key.split("\0") as [string, string];
      removedEdges.push({ source, target, kind: "removed" });
    }
  }

  const prevCycles = new Set(before.circularGroups.map((g) => JSON.stringify(g)));
  const introducedCycles = after.circularGroups.filter((g) => !prevCycles.has(JSON.stringify(g)));
  const cycleFiles = new Set(introducedCycles.flat());

  const beforeEval = evaluate(before, rules);
  const afterEval = evaluate(after, rules);
  const beforeSec = before.security?.summary.total ?? 0;
  const afterSec = after.security?.summary.total ?? 0;

  // Determine elevated dependency risk on changed files
  const beforeMap = new Map(before.files.map((f) => [f.path, f]));
  const afterMap = new Map(after.files.map((f) => [f.path, f]));
  const changedFiles = new Set<string>();
  for (const [p, f] of afterMap) {
    const old = beforeMap.get(p);
    if (!old || old.fingerprint !== f.fingerprint || old.lines !== f.lines) changedFiles.add(p);
  }
  for (const p of beforeMap.keys()) if (!afterMap.has(p)) changedFiles.add(p);

  const { incoming } = indexEdges(after.edges);
  const riskItems: RiskItem[] = [];
  for (const file of changedFiles) {
    const reasons: string[] = [];
    let score = 0;
    const fanIn = incoming.get(file)?.length ?? 0;
    if (fanIn >= 5) {
      score += 3;
      reasons.push(`High fan-in (${fanIn} direct dependents)`);
    } else if (fanIn >= 2) {
      score += 1;
      reasons.push(`${fanIn} direct dependents`);
    }
    if (cycleFiles.has(file)) {
      score += 4;
      reasons.push("Part of newly introduced circular dependency");
    }
    const secHits = (after.security?.findings ?? []).filter((s) => s.file === file);
    if (secHits.length) {
      score += secHits.some((s) => s.severity === "high") ? 4 : 2;
      reasons.push(`${secHits.length} security finding(s) requiring review`);
    }
    const af = afterMap.get(file);
    if (af && (af.complexity ?? 1) > rules.complexity) {
      score += 2;
      reasons.push(`Complexity ${af.complexity} exceeds rule limit ${rules.complexity}`);
    }
    if (score >= 2) riskItems.push({ file, score, reasons });
  }
  riskItems.sort((a, b) => b.score - a.score);

  const relevantCoverage = (options.testMap?.entries ?? [])
    .filter((e) => changedFiles.has(e.sourceFile) && e.coverage)
    .map((e) => ({
      file: e.sourceFile,
      pct: Math.round((e.coverage!.covered * 100) / Math.max(1, e.coverage!.total)),
      missed: e.coverage!.miss.length,
    }));

  const scoreDelta = afterEval.score - beforeEval.score;
  const debtDelta = afterEval.debt - beforeEval.debt;
  const fmtDelta = (n: number) => (n > 0 ? `+${n}` : String(n));

  const lines: string[] = [
    `## RepoLens Review Summary · ${title}`,
    "",
    `- **Health score:** ${beforeEval.score} → ${afterEval.score} (${fmtDelta(scoreDelta)})`,
    `- **Technical debt:** ${beforeEval.debt} → ${afterEval.debt} (${fmtDelta(debtDelta)})`,
    `- **Changed files:** ${changedFiles.size}${renames.length ? ` (${renames.length} rename(s) detected)` : ""}`,
    `- **Dependency relationships:** +${addedEdges.length} added / -${removedEdges.length} removed`,
    `- **New cycles:** ${introducedCycles.length}`,
    `- **Security findings (review required):** ${beforeSec} → ${afterSec} (${fmtDelta(afterSec - beforeSec)})`,
  ];
  if (renames.length) {
    lines.push(
      "",
      "### Detected renames",
      ...renames.map((r) => `- \`${r.from}\` → \`${r.to}\` (${Math.round(r.similarity * 100)}%)`),
    );
  }
  if (riskItems.length) {
    lines.push(
      "",
      "### Elevated dependency risk",
      ...riskItems
        .slice(0, 10)
        .map((r) => `- \`${r.file}\` (risk ${r.score}): ${r.reasons.join("; ")}`),
    );
  }
  if (introducedCycles.length) {
    lines.push(
      "",
      "### Newly introduced cycles",
      ...introducedCycles.map((g) => `- ${g.map((p) => `\`${p}\``).join(" ↔ ")}`),
    );
  }
  if (addedEdges.length || removedEdges.length) {
    lines.push(
      "",
      "### Changed relationships",
      ...addedEdges.slice(0, 15).map((e) => `- + \`${e.source}\` → \`${e.target}\``),
      ...removedEdges.slice(0, 15).map((e) => `- - \`${e.source}\` → \`${e.target}\``),
    );
  }
  if (relevantCoverage.length) {
    lines.push(
      "",
      "### Relevant test coverage",
      ...relevantCoverage.map(
        (c) => `- \`${c.file}\`: ${c.pct}% covered (${c.missed} missed line(s))`,
      ),
    );
  }
  lines.push("", "_Generated locally by RepoLens. Heuristic findings require manual review._");

  return {
    title,
    filesChanged: changedFiles.size,
    renames,
    addedEdges,
    removedEdges,
    introducedCycles,
    riskItems,
    scoreDelta,
    debtDelta,
    beforeScore: beforeEval.score,
    afterScore: afterEval.score,
    securityDelta: afterSec - beforeSec,
    relevantCoverage,
    markdown: lines.join("\n"),
  };
}
