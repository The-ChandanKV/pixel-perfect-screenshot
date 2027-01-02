import type { RepositoryAnalysis } from "../types/repository";
import { evaluate, standard, type Rules } from "./quality";
import { stableIssueFingerprint } from "./sarif";

export interface StableFinding {
  identity: string;
  ruleId: string;
  category: string;
  severity: "high" | "medium" | "low";
  file: string;
  line: number;
  message: string;
  points: number;
}

export interface QualitySnapshot {
  id: string;
  label: string;
  commit?: string;
  timestamp: string;
  score: number;
  debt: number;
  maxComplexity: number;
  avgComplexity: number;
  internalDependencies: number;
  externalDependencies: number;
  unresolvedImports: number;
  cycles: number;
  securityHigh: number;
  securityTotal: number;
  coveragePct?: number;
  sourceFiles: number;
  findings: StableFinding[];
}

export interface SnapshotDiff {
  introduced: StableFinding[];
  fixed: StableFinding[];
  reopened: StableFinding[];
  changed: Array<{ before: StableFinding; after: StableFinding; reason: string }>;
  persisting: number;
  metricsDelta: {
    score: number;
    debt: number;
    maxComplexity: number;
    internalDependencies: number;
    cycles: number;
    securityHigh: number;
    securityTotal: number;
    coveragePct?: number;
  };
}

export interface QualityThresholds {
  minScore?: number;
  maxDebt?: number;
  maxCycles?: number;
  maxSecurityHigh?: number;
  maxComplexity?: number;
  maxUnresolved?: number;
  minCoverage?: number;
}

export interface ThresholdFailure {
  metric: string;
  expected: string;
  actual: string;
}

export function snapshotFromAnalysis(
  analysis: RepositoryAnalysis,
  rules: Rules = standard,
  meta: { label?: string; commit?: string; coveragePct?: number } = {},
): QualitySnapshot {
  const q = evaluate(analysis, rules);
  const allFuncs = analysis.files.flatMap((f) => f.functions ?? []);
  const maxComplexity = allFuncs.reduce((m, fn) => Math.max(m, fn.cost), 1);
  const avgComplexity = allFuncs.length
    ? Number((allFuncs.reduce((s, fn) => s + fn.cost, 0) / allFuncs.length).toFixed(2))
    : 1;

  const findings: StableFinding[] = [];
  const seen = new Set<string>();

  for (const issue of q.issues) {
    const ruleId = `repolens/${issue.category.toLowerCase()}`;
    const identity = stableIssueFingerprint(ruleId, issue.file, issue.message);
    if (seen.has(identity)) continue;
    seen.add(identity);
    findings.push({
      identity,
      ruleId,
      category: issue.category,
      severity: issue.points >= 4 ? "high" : issue.points >= 2 ? "medium" : "low",
      file: issue.file,
      line: issue.line,
      message: issue.message,
      points: issue.points,
    });
  }

  for (const sec of analysis.security?.findings ?? []) {
    const ruleId = `repolens/security/${sec.ruleId}`;
    const message = `${sec.title} (${sec.confidence})`;
    const identity = stableIssueFingerprint(ruleId, sec.file, message);
    if (seen.has(identity)) continue;
    seen.add(identity);
    findings.push({
      identity,
      ruleId,
      category: "Security",
      severity: sec.severity,
      file: sec.file,
      line: sec.line,
      message,
      points: sec.severity === "high" ? 4 : sec.severity === "medium" ? 2 : 1,
    });
  }

  return {
    id: `${analysis.id}:${analysis.analyzedAt}`,
    label: meta.label ?? analysis.name,
    timestamp: analysis.analyzedAt,
    score: q.score,
    debt: q.debt,
    maxComplexity,
    avgComplexity,
    internalDependencies: analysis.metrics.internalDependencies,
    externalDependencies: analysis.metrics.externalDependencies,
    unresolvedImports: analysis.metrics.unresolvedImports,
    cycles: analysis.circularGroups.length,
    securityHigh: analysis.security?.summary.high ?? 0,
    securityTotal: analysis.security?.summary.total ?? 0,
    sourceFiles: analysis.metrics.sourceFiles,
    findings,
    ...(meta.commit ? { commit: meta.commit } : {}),
    ...(meta.coveragePct !== undefined ? { coveragePct: Number(meta.coveragePct.toFixed(1)) } : {}),
  };
}

export function diffSnapshots(
  previous: QualitySnapshot,
  current: QualitySnapshot,
  options: {
    renameMap?: Map<string, string>;
    priorSnapshots?: QualitySnapshot[];
  } = {},
): SnapshotDiff {
  const renameMap = options.renameMap ?? new Map<string, string>();
  const resolveIdentity = (f: StableFinding) => {
    const mappedFile = renameMap.get(f.file) ?? f.file;
    return mappedFile === f.file
      ? f.identity
      : stableIssueFingerprint(f.ruleId, mappedFile, f.message);
  };

  const prevById = new Map<string, StableFinding>();
  for (const f of previous.findings) prevById.set(resolveIdentity(f), f);

  const currById = new Map<string, StableFinding>();
  for (const f of current.findings) currById.set(f.identity, f);

  // Track findings that were present in an older snapshot, absent in `previous` (fixed), and back now (reopened).
  const historicallyPresent = new Set<string>();
  for (const snap of options.priorSnapshots ?? []) {
    for (const f of snap.findings) historicallyPresent.add(resolveIdentity(f));
  }

  const introduced: StableFinding[] = [];
  const reopened: StableFinding[] = [];
  const changed: SnapshotDiff["changed"] = [];
  let persisting = 0;

  for (const [id, curr] of currById) {
    const prev = prevById.get(id);
    if (!prev) {
      if (historicallyPresent.has(id)) reopened.push(curr);
      else introduced.push(curr);
      continue;
    }
    const reasons: string[] = [];
    if (prev.file !== curr.file) reasons.push(`Moved ${prev.file} → ${curr.file}`);
    if (prev.severity !== curr.severity)
      reasons.push(`Severity ${prev.severity} → ${curr.severity}`);
    if (prev.points !== curr.points) reasons.push(`Points ${prev.points} → ${curr.points}`);
    if (reasons.length) changed.push({ before: prev, after: curr, reason: reasons.join(" · ") });
    else persisting++;
  }

  const fixed: StableFinding[] = [];
  for (const [id, prev] of prevById) {
    if (!currById.has(id)) fixed.push(prev);
  }

  return {
    introduced,
    fixed,
    reopened,
    changed,
    persisting,
    metricsDelta: {
      score: current.score - previous.score,
      debt: current.debt - previous.debt,
      maxComplexity: current.maxComplexity - previous.maxComplexity,
      internalDependencies: current.internalDependencies - previous.internalDependencies,
      cycles: current.cycles - previous.cycles,
      securityHigh: current.securityHigh - previous.securityHigh,
      securityTotal: current.securityTotal - previous.securityTotal,
      ...(current.coveragePct !== undefined && previous.coveragePct !== undefined
        ? { coveragePct: Number((current.coveragePct - previous.coveragePct).toFixed(1)) }
        : {}),
    },
  };
}

export function evaluateThresholds(
  snapshot: QualitySnapshot,
  thresholds: QualityThresholds,
): { passed: boolean; failures: ThresholdFailure[] } {
  const failures: ThresholdFailure[] = [];
  if (thresholds.minScore !== undefined && snapshot.score < thresholds.minScore) {
    failures.push({
      metric: "Health score",
      expected: `>= ${thresholds.minScore}`,
      actual: String(snapshot.score),
    });
  }
  if (thresholds.maxDebt !== undefined && snapshot.debt > thresholds.maxDebt) {
    failures.push({
      metric: "Technical debt",
      expected: `<= ${thresholds.maxDebt}`,
      actual: String(snapshot.debt),
    });
  }
  if (thresholds.maxCycles !== undefined && snapshot.cycles > thresholds.maxCycles) {
    failures.push({
      metric: "Circular dependency groups",
      expected: `<= ${thresholds.maxCycles}`,
      actual: String(snapshot.cycles),
    });
  }
  if (
    thresholds.maxSecurityHigh !== undefined &&
    snapshot.securityHigh > thresholds.maxSecurityHigh
  ) {
    failures.push({
      metric: "High-severity security findings",
      expected: `<= ${thresholds.maxSecurityHigh}`,
      actual: String(snapshot.securityHigh),
    });
  }
  if (thresholds.maxComplexity !== undefined && snapshot.maxComplexity > thresholds.maxComplexity) {
    failures.push({
      metric: "Max complexity",
      expected: `<= ${thresholds.maxComplexity}`,
      actual: String(snapshot.maxComplexity),
    });
  }
  if (
    thresholds.maxUnresolved !== undefined &&
    snapshot.unresolvedImports > thresholds.maxUnresolved
  ) {
    failures.push({
      metric: "Unresolved imports",
      expected: `<= ${thresholds.maxUnresolved}`,
      actual: String(snapshot.unresolvedImports),
    });
  }
  if (
    thresholds.minCoverage !== undefined &&
    snapshot.coveragePct !== undefined &&
    snapshot.coveragePct < thresholds.minCoverage
  ) {
    failures.push({
      metric: "Line coverage %",
      expected: `>= ${thresholds.minCoverage}%`,
      actual: `${snapshot.coveragePct}%`,
    });
  }
  return { passed: failures.length === 0, failures };
}

export function exportHistoryJson(history: QualitySnapshot[]): string {
  return JSON.stringify(
    { version: 1, exportedAt: new Date().toISOString(), snapshots: history },
    null,
    2,
  );
}

export function exportHistoryCsv(history: QualitySnapshot[]): string {
  const esc = (v: string | number | undefined) => {
    const s = v === undefined ? "" : String(v);
    const safe = /^\s*[=+\-@]/.test(s) ? "'" + s : s;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  return [
    "timestamp,label,commit,score,debt,maxComplexity,avgComplexity,internalDependencies,cycles,securityHigh,securityTotal,coveragePct",
    ...history.map((h) =>
      [
        h.timestamp,
        h.label,
        h.commit ?? "",
        h.score,
        h.debt,
        h.maxComplexity,
        h.avgComplexity,
        h.internalDependencies,
        h.cycles,
        h.securityHigh,
        h.securityTotal,
        h.coveragePct ?? "",
      ]
        .map(esc)
        .join(","),
    ),
  ].join("\r\n");
}
