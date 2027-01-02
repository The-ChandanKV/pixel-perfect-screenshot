import type { RepositoryAnalysis } from "../types/repository";
import { groupFor, type Mode } from "../services/graphService";

export interface BoundaryRule {
  id: string;
  name: string;
  from: string;
  to: string;
  mode: "forbid" | "allow-only";
  severity: "high" | "medium" | "low";
  enabled: boolean;
}

export interface BoundaryViolation {
  ruleId: string;
  ruleName: string;
  severity: "high" | "medium" | "low";
  source: string;
  target: string;
  line: number;
  message: string;
}

export function parseLegacyBoundaries(raw: string): BoundaryRule[] {
  return raw
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .flatMap((line, idx) => {
      const parts = line.split("->").map((p) => p.trim());
      if (parts.length !== 2 || !parts[0] || !parts[1]) return [];
      return [
        {
          id: `legacy-${idx}`,
          name: `${parts[0]} → ${parts[1]}`,
          from: parts[0],
          to: parts[1],
          mode: "forbid" as const,
          severity: "high" as const,
          enabled: true,
        },
      ];
    });
}

export function serializeBoundaries(rules: BoundaryRule[]): string {
  return rules
    .filter((r) => r.enabled && r.mode === "forbid")
    .map((r) => `${r.from} -> ${r.to}`)
    .join("\n");
}

export function evaluateBoundaries(
  analysis: RepositoryAnalysis,
  rules: BoundaryRule[],
): BoundaryViolation[] {
  const violations: BoundaryViolation[] = [];
  const active = rules.filter((r) => r.enabled && r.from.trim() && r.to.trim());
  for (const rule of active) {
    const allowedTargets = rule.to
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const edge of analysis.edges) {
      if (edge.kind !== "internal") continue;
      if (!edge.source.includes(rule.from)) continue;
      if (rule.mode === "forbid") {
        if (allowedTargets.some((t) => edge.target.includes(t))) {
          violations.push({
            ruleId: rule.id,
            ruleName: rule.name,
            severity: rule.severity,
            source: edge.source,
            target: edge.target,
            line: edge.line,
            message: `Forbidden import from "${edge.source}" to "${edge.target}" (${rule.name})`,
          });
        }
      } else {
        // allow-only: target must match one of the allowed fragments or stay inside same `from` fragment
        if (
          !edge.target.includes(rule.from) &&
          !allowedTargets.some((t) => edge.target.includes(t))
        ) {
          violations.push({
            ruleId: rule.id,
            ruleName: rule.name,
            severity: rule.severity,
            source: edge.source,
            target: edge.target,
            line: edge.line,
            message: `Outside allow-only boundary (${rule.name}): "${edge.source}" imports "${edge.target}"`,
          });
        }
      }
    }
  }
  return violations;
}

export interface MatrixCell {
  from: string;
  to: string;
  count: number;
  circular: boolean;
  violationCount: number;
  edges: Array<{ source: string; target: string; line: number }>;
}

export interface DependencyMatrix {
  groups: string[];
  cells: MatrixCell[][];
  maxCount: number;
}

export function dependencyMatrix(
  analysis: RepositoryAnalysis,
  mode: Mode,
  boundaries: BoundaryRule[] = [],
): DependencyMatrix {
  const fileGroup = new Map<string, string>();
  const groupSet = new Set<string>();
  for (const f of analysis.files) {
    const g = groupFor(f, mode);
    fileGroup.set(f.path, g);
    groupSet.add(g);
  }
  const groups = [...groupSet].sort();
  const idx = new Map(groups.map((g, i) => [g, i]));
  const violations = evaluateBoundaries(analysis, boundaries);
  const violationKeys = new Map<string, number>();
  for (const v of violations) {
    const fg = fileGroup.get(v.source);
    const tg = fileGroup.get(v.target);
    if (fg && tg) {
      const k = fg + "\0" + tg;
      violationKeys.set(k, (violationKeys.get(k) ?? 0) + 1);
    }
  }

  const cells: MatrixCell[][] = groups.map((from) =>
    groups.map((to) => ({
      from,
      to,
      count: 0,
      circular: false,
      violationCount: violationKeys.get(from + "\0" + to) ?? 0,
      edges: [],
    })),
  );

  let maxCount = 0;
  for (const e of analysis.edges) {
    if (e.kind !== "internal") continue;
    const fg = fileGroup.get(e.source);
    const tg = fileGroup.get(e.target);
    if (!fg || !tg) continue;
    const r = idx.get(fg)!;
    const c = idx.get(tg)!;
    const cell = cells[r]![c]!;
    cell.count++;
    if (cell.edges.length < 50)
      cell.edges.push({ source: e.source, target: e.target, line: e.line });
    if (cell.count > maxCount) maxCount = cell.count;
  }

  // Highlight bidirectional (circular) cross-group relationships
  for (let r = 0; r < groups.length; r++) {
    for (let c = 0; c < groups.length; c++) {
      if (r !== c && cells[r]![c]!.count > 0 && cells[c]![r]!.count > 0) {
        cells[r]![c]!.circular = true;
      }
    }
  }

  return { groups, cells, maxCount };
}
