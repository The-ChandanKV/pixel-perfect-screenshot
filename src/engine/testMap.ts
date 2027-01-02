import type { RepositoryAnalysis } from "../types/repository";
import { coverage as parseLcov } from "./quality";
import { indexEdges } from "./graph";

export interface CoverageFileEntry {
  file: string;
  total: number;
  covered: number;
  miss: number[];
}

export interface TestCaseResult {
  name: string;
  suite: string;
  status: "passed" | "failed" | "skipped";
  durationMs?: number;
  matchedFile?: string;
}

export interface TestToSourceLink {
  sourceFile: string;
  testFiles: string[];
  coverage?: CoverageFileEntry;
  tests: TestCaseResult[];
}

export interface TestMapSummary {
  format: string;
  totalLines: number;
  coveredLines: number;
  coveragePct: number;
  passedTests: number;
  failedTests: number;
  skippedTests: number;
  entries: TestToSourceLink[];
  unmatchedFiles: string[];
}

function matchRepoPath(rawPath: string, paths: Set<string>): string | undefined {
  let p = rawPath
    .replaceAll("\\", "/")
    .replace(/^[a-zA-Z]:\//, "")
    .replace(/^\.\//, "");
  if (paths.has(p)) return p;
  while (p.includes("/")) {
    p = p.slice(p.indexOf("/") + 1);
    if (paths.has(p)) return p;
  }
  return undefined;
}

export function parseCoberturaXml(raw: string, analysis: RepositoryAnalysis): CoverageFileEntry[] {
  const paths = new Set(analysis.files.map((f) => f.path));
  const results: CoverageFileEntry[] = [];
  for (const cls of raw.matchAll(/<class\b[^>]*filename="([^"]+)"[^>]*>([\s\S]*?)<\/class>/gi)) {
    const matched = matchRepoPath(cls[1]!, paths);
    if (!matched) continue;
    const lines = new Map<number, boolean>();
    for (const ln of cls[2]!.matchAll(/<line\b[^>]*number="(\d+)"[^>]*hits="(\d+)"/gi)) {
      const lineNo = Number(ln[1]);
      const hits = Number(ln[2]);
      if (lineNo > 0) lines.set(lineNo, Boolean(lines.get(lineNo)) || hits > 0);
    }
    if (!lines.size) continue;
    results.push({
      file: matched,
      total: lines.size,
      covered: [...lines.values()].filter(Boolean).length,
      miss: [...lines].filter(([, ok]) => !ok).map(([l]) => l),
    });
  }
  return results;
}

export function parseIstanbulJson(raw: string, analysis: RepositoryAnalysis): CoverageFileEntry[] {
  const paths = new Set(analysis.files.map((f) => f.path));
  const data = JSON.parse(raw) as Record<
    string,
    {
      statementMap?: Record<string, { start?: { line?: number } }>;
      s?: Record<string, number>;
    }
  >;
  const results: CoverageFileEntry[] = [];
  for (const [rawPath, entry] of Object.entries(data)) {
    const matched = matchRepoPath(rawPath, paths);
    if (!matched || !entry?.statementMap || !entry.s) continue;
    const lines = new Map<number, boolean>();
    for (const [id, loc] of Object.entries(entry.statementMap)) {
      const lineNo = loc?.start?.line;
      if (!lineNo) continue;
      const hits = entry.s[id] ?? 0;
      lines.set(lineNo, Boolean(lines.get(lineNo)) || hits > 0);
    }
    if (!lines.size) continue;
    results.push({
      file: matched,
      total: lines.size,
      covered: [...lines.values()].filter(Boolean).length,
      miss: [...lines].filter(([, ok]) => !ok).map(([l]) => l),
    });
  }
  return results;
}

export function parseJunitXml(raw: string, analysis: RepositoryAnalysis): TestCaseResult[] {
  const paths = new Set(analysis.files.map((f) => f.path));
  const cases: TestCaseResult[] = [];
  for (const tc of raw.matchAll(/<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/gi)) {
    const attrs = tc[1]!;
    const body = tc[2] ?? "";
    const name = attrs.match(/\bname="([^"]+)"/)?.[1] ?? "unnamed";
    const suite = attrs.match(/\bclassname="([^"]+)"/)?.[1] ?? "";
    const fileAttr = attrs.match(/\bfile="([^"]+)"/)?.[1];
    const timeAttr = attrs.match(/\btime="([\d.]+)"/)?.[1];
    const status: TestCaseResult["status"] = /<(?:failure|error)\b/i.test(body)
      ? "failed"
      : /<skipped\b/i.test(body)
        ? "skipped"
        : "passed";
    const matchedFile = fileAttr
      ? matchRepoPath(fileAttr, paths)
      : suite
        ? matchRepoPath(suite.replaceAll(".", "/"), paths)
        : undefined;
    cases.push({
      name,
      suite,
      status,
      ...(timeAttr ? { durationMs: Math.round(Number(timeAttr) * 1000) } : {}),
      ...(matchedFile ? { matchedFile } : {}),
    });
  }
  return cases;
}

export function parseVitestJestJson(raw: string, analysis: RepositoryAnalysis): TestCaseResult[] {
  const paths = new Set(analysis.files.map((f) => f.path));
  const data = JSON.parse(raw) as {
    testResults?: Array<{
      name?: string;
      status?: string;
      assertionResults?: Array<{
        fullName?: string;
        title?: string;
        status?: string;
        duration?: number;
      }>;
    }>;
  };
  if (!Array.isArray(data.testResults)) throw new Error("Missing testResults array.");
  const cases: TestCaseResult[] = [];
  for (const suite of data.testResults) {
    const matchedFile = suite.name ? matchRepoPath(suite.name, paths) : undefined;
    const assertions = suite.assertionResults ?? [];
    if (!assertions.length && suite.name) {
      cases.push({
        name: suite.name.split(/[/\\]/).at(-1) ?? suite.name,
        suite: suite.name,
        status:
          suite.status === "failed" ? "failed" : suite.status === "skipped" ? "skipped" : "passed",
        ...(matchedFile ? { matchedFile } : {}),
      });
      continue;
    }
    for (const a of assertions) {
      cases.push({
        name: a.fullName ?? a.title ?? "test",
        suite: suite.name ?? "",
        status: a.status === "failed" ? "failed" : a.status === "passed" ? "passed" : "skipped",
        ...(typeof a.duration === "number" ? { durationMs: Math.round(a.duration) } : {}),
        ...(matchedFile ? { matchedFile } : {}),
      });
    }
  }
  return cases;
}

export function buildTestMap(
  analysis: RepositoryAnalysis,
  coverageEntries: CoverageFileEntry[] = [],
  testCases: TestCaseResult[] = [],
  format = "static-imports",
): TestMapSummary {
  const { outgoing } = indexEdges(analysis.edges);
  const testFiles = new Set(analysis.files.filter((f) => f.isTest).map((f) => f.path));
  const sourceTests = new Map<string, Set<string>>();
  for (const tf of testFiles) {
    // 2-hop static reachability from test files identifies directly & closely tested modules.
    const direct = outgoing.get(tf) ?? [];
    for (const target of direct) {
      if (testFiles.has(target)) continue;
      if (!sourceTests.has(target)) sourceTests.set(target, new Set());
      sourceTests.get(target)!.add(tf);
    }
  }
  const covMap = new Map(coverageEntries.map((c) => [c.file, c]));
  const testsBySource = new Map<string, TestCaseResult[]>();
  for (const tc of testCases) {
    if (!tc.matchedFile) continue;
    const targets = testFiles.has(tc.matchedFile)
      ? (outgoing.get(tc.matchedFile) ?? []).filter((p) => !testFiles.has(p))
      : [tc.matchedFile];
    for (const target of targets) {
      if (!testsBySource.has(target)) testsBySource.set(target, []);
      testsBySource.get(target)!.push(tc);
    }
  }

  const allSources = new Set<string>([
    ...sourceTests.keys(),
    ...covMap.keys(),
    ...testsBySource.keys(),
  ]);
  const entries: TestToSourceLink[] = [...allSources].sort().map((sourceFile) => ({
    sourceFile,
    testFiles: [...(sourceTests.get(sourceFile) ?? [])].sort(),
    tests: testsBySource.get(sourceFile) ?? [],
    ...(covMap.has(sourceFile) ? { coverage: covMap.get(sourceFile)! } : {}),
  }));

  const totalLines = coverageEntries.reduce((n, c) => n + c.total, 0);
  const coveredLines = coverageEntries.reduce((n, c) => n + c.covered, 0);
  return {
    format,
    totalLines,
    coveredLines,
    coveragePct: totalLines ? Number(((coveredLines * 100) / totalLines).toFixed(1)) : 0,
    passedTests: testCases.filter((t) => t.status === "passed").length,
    failedTests: testCases.filter((t) => t.status === "failed").length,
    skippedTests: testCases.filter((t) => t.status === "skipped").length,
    entries,
    unmatchedFiles: [],
  };
}

export function importCoverageOrTestReport(
  raw: string,
  filename: string,
  analysis: RepositoryAnalysis,
): TestMapSummary {
  const lower = filename.toLowerCase();
  const trimmed = raw.trim();
  if (lower.endsWith(".info") || lower.endsWith(".lcov") || /^TN:|^SF:/m.test(trimmed)) {
    return buildTestMap(analysis, parseLcov(raw, analysis), [], "LCOV");
  }
  if (trimmed.startsWith("<")) {
    if (/<coverage\b/i.test(trimmed)) {
      return buildTestMap(analysis, parseCoberturaXml(raw, analysis), [], "Cobertura XML");
    }
    if (/<testsuites?\b|<testcase\b/i.test(trimmed)) {
      return buildTestMap(analysis, [], parseJunitXml(raw, analysis), "JUnit XML");
    }
    throw new Error("Unrecognized XML report format. Supported: Cobertura XML and JUnit XML.");
  }
  if (trimmed.startsWith("{")) {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if ("testResults" in parsed) {
      return buildTestMap(analysis, [], parseVitestJestJson(raw, analysis), "Vitest/Jest JSON");
    }
    return buildTestMap(analysis, parseIstanbulJson(raw, analysis), [], "Istanbul/V8 JSON");
  }
  throw new Error(
    "Unsupported report format. Use LCOV, Cobertura XML, Istanbul JSON, JUnit XML, or Vitest/Jest JSON.",
  );
}
