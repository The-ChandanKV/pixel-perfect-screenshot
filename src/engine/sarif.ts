import { z } from "zod";
import type { RepositoryAnalysis } from "../types/repository";
import { fingerprint } from "./fingerprint";
import { evaluate, standard, type Rules } from "./quality";

export interface SarifEvidenceStep {
  file: string;
  line: number;
  message: string;
  matched: boolean;
}

export interface SarifFinding {
  id: string;
  ruleId: string;
  level: "error" | "warning" | "note" | "none";
  message: string;
  rawPath: string;
  matchedFile?: string;
  line: number;
  endLine?: number;
  fingerprint: string;
  evidencePaths: SarifEvidenceStep[];
  tool: string;
  unmatchedReason?: string;
}

export interface SarifImportResult {
  version: string;
  tools: string[];
  findings: SarifFinding[];
  matchedCount: number;
  unmatchedCount: number;
  duplicateCount: number;
  warnings: string[];
}

const artifactLocationSchema = z.object({
  uri: z.string().min(1),
  uriBaseId: z.string().optional(),
});

const regionSchema = z.object({
  startLine: z.number().int().positive().optional(),
  endLine: z.number().int().positive().optional(),
  startColumn: z.number().int().positive().optional(),
  endColumn: z.number().int().positive().optional(),
});

const physicalLocationSchema = z.object({
  artifactLocation: artifactLocationSchema.optional(),
  region: regionSchema.optional(),
});

const locationSchema = z.object({
  physicalLocation: physicalLocationSchema.optional(),
  message: z.object({ text: z.string().optional() }).optional(),
});

const resultSchema = z.object({
  ruleId: z.string().optional(),
  level: z.enum(["error", "warning", "note", "none"]).optional(),
  message: z.object({ text: z.string().optional(), markdown: z.string().optional() }),
  locations: z.array(locationSchema).optional(),
  relatedLocations: z.array(locationSchema).optional(),
  codeFlows: z
    .array(
      z.object({
        threadFlows: z
          .array(
            z.object({
              locations: z.array(z.object({ location: locationSchema.optional() })).optional(),
            }),
          )
          .optional(),
      }),
    )
    .optional(),
  partialFingerprints: z.record(z.string(), z.string()).optional(),
  fingerprints: z.record(z.string(), z.string()).optional(),
});

const runSchema = z.object({
  tool: z.object({
    driver: z.object({
      name: z.string().min(1),
      version: z.string().optional(),
      rules: z
        .array(
          z.object({
            id: z.string(),
            defaultConfiguration: z
              .object({ level: z.enum(["error", "warning", "note", "none"]).optional() })
              .optional(),
            shortDescription: z.object({ text: z.string().optional() }).optional(),
          }),
        )
        .optional(),
    }),
  }),
  results: z.array(resultSchema).default([]),
});

const sarifDocSchema = z.object({
  version: z.string(),
  $schema: z.string().optional(),
  runs: z.array(runSchema),
});

function hasControlChars(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

export function normalizeSarifPath(rawUri: string): { path?: string; error?: string } {
  if (!rawUri || typeof rawUri !== "string") return { error: "Empty path" };
  // Reject control characters and null bytes
  if (hasControlChars(rawUri)) return { error: "Path contains control characters" };
  let decoded = rawUri;
  if (/^file:\/\//i.test(decoded)) {
    decoded = decoded.replace(/^file:\/{2,3}/i, "");
  }
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    return { error: "Malformed URI encoding in path" };
  }
  if (hasControlChars(decoded)) return { error: "Decoded path contains control characters" };
  decoded = decoded.replaceAll("\\", "/");
  // Strip Windows drive letter prefix like C:/
  decoded = decoded.replace(/^[a-zA-Z]:\//, "");
  // Reject traversal attempts
  const rawSegments = decoded.split("/");
  if (rawSegments.includes("..")) {
    return { error: "Path contains parent traversal segment ('..')" };
  }
  const clean = rawSegments.filter((seg) => seg && seg !== ".").join("/");
  if (!clean) return { error: "Path resolved to empty string" };
  return { path: clean };
}

function matchPath(cleanPath: string, paths: Set<string>): { file?: string; reason?: string } {
  if (paths.has(cleanPath)) return { file: cleanPath };
  let candidate = cleanPath;
  while (candidate.includes("/")) {
    candidate = candidate.slice(candidate.indexOf("/") + 1);
    if (paths.has(candidate)) return { file: candidate };
  }
  // Check unique filename suffix match for absolute CI paths
  const suffixHits = [...paths].filter((p) => cleanPath.endsWith("/" + p));
  if (suffixHits.length === 1) return { file: suffixHits[0]! };
  if (suffixHits.length > 1)
    return { reason: `Ambiguous path match (${suffixHits.length} candidates)` };
  return { reason: "Source file not found in current analysis" };
}

export function importSarif(rawJson: string, analysis: RepositoryAnalysis): SarifImportResult {
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawJson);
  } catch {
    throw new Error("Invalid JSON: could not parse SARIF file.");
  }
  const docResult = sarifDocSchema.safeParse(parsedJson);
  if (!docResult.success) {
    throw new Error("Malformed SARIF document: missing required version or runs structure.");
  }
  const doc = docResult.data;
  if (doc.version !== "2.1.0") {
    throw new Error(`Unsupported SARIF version "${doc.version}". Only SARIF 2.1.0 is supported.`);
  }

  const paths = new Set(analysis.files.map((f) => f.path));
  const findings: SarifFinding[] = [];
  const warnings: string[] = [];
  const tools: string[] = [];
  const seenFingerprints = new Set<string>();
  let duplicateCount = 0;

  for (const run of doc.runs) {
    const toolName = run.tool.driver.name;
    if (!tools.includes(toolName)) tools.push(toolName);
    const ruleLevels = new Map(
      (run.tool.driver.rules ?? []).map((r) => [r.id, r.defaultConfiguration?.level ?? "warning"]),
    );

    for (const res of run.results) {
      const ruleId = res.ruleId ?? "unknown-rule";
      const message = res.message.text ?? res.message.markdown ?? "No message provided.";
      const level = res.level ?? ruleLevels.get(ruleId) ?? "warning";
      const primaryLoc = res.locations?.[0]?.physicalLocation;
      const rawUri = primaryLoc?.artifactLocation?.uri ?? "";
      const line = primaryLoc?.region?.startLine ?? 1;
      const endLine = primaryLoc?.region?.endLine;

      let matchedFile: string | undefined;
      let unmatchedReason: string | undefined;
      let normalizedPath = "";

      if (!rawUri) {
        unmatchedReason = "No artifactLocation URI in SARIF result";
      } else {
        const norm = normalizeSarifPath(rawUri);
        if (norm.error || !norm.path) {
          unmatchedReason = norm.error ?? "Invalid path";
          warnings.push(`Rejected SARIF path "${rawUri.slice(0, 80)}": ${unmatchedReason}`);
        } else {
          normalizedPath = norm.path;
          const hit = matchPath(normalizedPath, paths);
          matchedFile = hit.file;
          unmatchedReason = hit.reason;
        }
      }

      // Build stable fingerprint (independent of exact line shifts when primary fingerprint absent)
      const fp =
        res.partialFingerprints?.["repolens/v1"] ??
        res.partialFingerprints?.["primaryLocationLineHash"] ??
        res.fingerprints?.["primaryLocationLineHash"] ??
        "sarif:" +
          fingerprint(
            `${toolName}\n${ruleId}\n${matchedFile ?? normalizedPath}\n${message.replace(/\bL?\d+\b/g, "")}`,
          );

      const dedupeKey = `${fp}:${matchedFile ?? rawUri}:${line}`;
      if (seenFingerprints.has(dedupeKey)) {
        duplicateCount++;
        continue;
      }
      seenFingerprints.add(dedupeKey);

      const evidencePaths: SarifEvidenceStep[] = [];
      for (const cf of res.codeFlows ?? []) {
        for (const tf of cf.threadFlows ?? []) {
          for (const tfl of tf.locations ?? []) {
            const loc = tfl.location;
            const uri = loc?.physicalLocation?.artifactLocation?.uri;
            if (!uri) continue;
            const norm = normalizeSarifPath(uri);
            const hit = norm.path ? matchPath(norm.path, paths) : {};
            evidencePaths.push({
              file: hit.file ?? norm.path ?? uri,
              line: loc?.physicalLocation?.region?.startLine ?? 1,
              message: loc?.message?.text ?? "Flow step",
              matched: Boolean(hit.file),
            });
          }
        }
      }
      for (const rl of res.relatedLocations ?? []) {
        const uri = rl.physicalLocation?.artifactLocation?.uri;
        if (!uri) continue;
        const norm = normalizeSarifPath(uri);
        const hit = norm.path ? matchPath(norm.path, paths) : {};
        evidencePaths.push({
          file: hit.file ?? norm.path ?? uri,
          line: rl.physicalLocation?.region?.startLine ?? 1,
          message: rl.message?.text ?? "Related location",
          matched: Boolean(hit.file),
        });
      }

      findings.push({
        id: `${toolName}:${ruleId}:${findings.length}`,
        ruleId,
        level,
        message,
        rawPath: rawUri,
        line,
        fingerprint: fp,
        evidencePaths,
        tool: toolName,
        ...(matchedFile ? { matchedFile } : {}),
        ...(endLine ? { endLine } : {}),
        ...(unmatchedReason ? { unmatchedReason } : {}),
      });
    }
  }

  return {
    version: doc.version,
    tools,
    findings,
    matchedCount: findings.filter((f) => Boolean(f.matchedFile)).length,
    unmatchedCount: findings.filter((f) => !f.matchedFile).length,
    duplicateCount,
    warnings,
  };
}

export function stableIssueFingerprint(ruleId: string, file: string, message: string): string {
  // Normalize line numbers so line shifts do not create new fingerprints across scans.
  const stableMsg = message
    .replace(/\bline\s+\d+\b/gi, "line #")
    .replace(/\bL\d+\b/g, "L#")
    .trim();
  return "rl:" + fingerprint(`${ruleId}\n${file}\n${stableMsg}`);
}

export function exportSarif(analysis: RepositoryAnalysis, rules: Rules = standard): string {
  const q = evaluate(analysis, rules);
  const sarifRules = new Map<
    string,
    {
      id: string;
      name: string;
      shortDescription: { text: string };
      defaultConfiguration: { level: "error" | "warning" | "note" };
    }
  >();

  const levelForPoints = (pts: number): "error" | "warning" | "note" =>
    pts >= 4 ? "error" : pts >= 2 ? "warning" : "note";
  const levelForSeverity = (sev: "high" | "medium" | "low"): "error" | "warning" | "note" =>
    sev === "high" ? "error" : sev === "medium" ? "warning" : "note";

  const results: Record<string, unknown>[] = [];
  const seen = new Set<string>();

  for (const item of q.issues) {
    const ruleId = `repolens/${item.category.toLowerCase().replace(/[^a-z0-9-]+/g, "-")}`;
    const level = levelForPoints(item.points);
    if (!sarifRules.has(ruleId)) {
      sarifRules.set(ruleId, {
        id: ruleId,
        name: item.category,
        shortDescription: { text: `RepoLens ${item.category} check` },
        defaultConfiguration: { level },
      });
    }
    const fp = stableIssueFingerprint(ruleId, item.file, item.message);
    if (seen.has(fp)) continue;
    seen.add(fp);
    results.push({
      ruleId,
      level,
      message: { text: item.message },
      partialFingerprints: { "repolens/v1": fp },
      locations: [
        {
          physicalLocation: {
            artifactLocation: { uri: item.file },
            region: { startLine: Math.max(1, item.line) },
          },
        },
      ],
      properties: {
        points: item.points,
        needsReview: true,
      },
    });
  }

  for (const sec of analysis.security?.findings ?? []) {
    const ruleId = `repolens/security/${sec.ruleId}`;
    const level = levelForSeverity(sec.severity);
    if (!sarifRules.has(ruleId)) {
      sarifRules.set(ruleId, {
        id: ruleId,
        name: sec.title,
        shortDescription: { text: `${sec.title} (heuristic — requires review)` },
        defaultConfiguration: { level },
      });
    }
    const fp = stableIssueFingerprint(ruleId, sec.file, sec.title + ":" + sec.category);
    if (seen.has(fp)) continue;
    seen.add(fp);
    results.push({
      ruleId,
      level,
      message: { text: `${sec.title}. ${sec.why} (${sec.confidence} — requires review)` },
      partialFingerprints: { "repolens/v1": fp },
      locations: [
        {
          physicalLocation: {
            artifactLocation: { uri: sec.file },
            region: { startLine: Math.max(1, sec.line) },
          },
        },
      ],
      ...(sec.taintPath?.length
        ? {
            codeFlows: [
              {
                threadFlows: [
                  {
                    locations: sec.taintPath.map((step) => ({
                      location: {
                        physicalLocation: {
                          artifactLocation: { uri: step.file },
                          region: { startLine: Math.max(1, step.line) },
                        },
                        message: { text: `${step.role}: ${step.label}` },
                      },
                    })),
                  },
                ],
              },
            ],
          }
        : {}),
      properties: {
        confidence: sec.confidence,
        needsReview: true,
        category: sec.category,
      },
    });
  }

  return JSON.stringify(
    {
      $schema: "https://json.schemastore.org/sarif-2.1.0.json",
      version: "2.1.0",
      runs: [
        {
          tool: {
            driver: {
              name: "RepoLens",
              version: "1.0.0",
              informationUri: "https://github.com/The-ChandanKV/pixel-perfect-screenshot",
              rules: [...sarifRules.values()],
            },
          },
          invocations: [{ executionSuccessful: true }],
          results,
        },
      ],
    },
    null,
    2,
  );
}
