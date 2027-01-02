import { describe, it, expect, vi, afterEach } from "vitest";
import { analyzeRepository } from "@/engine/analyze";
import { analyzeRepositoryIncremental } from "@/engine/incremental";
import {
  diffSnapshots,
  evaluateThresholds,
  exportHistoryCsv,
  exportHistoryJson,
  snapshotFromAnalysis,
} from "@/engine/history";
import { buildReviewSummary, detectRenames, diffLines } from "@/services/diff";
import { githubWrite } from "@/services/githubWrite.server";
import { dependencyMatrix, evaluateBoundaries } from "@/engine/boundaries";
import { importCoverageOrTestReport } from "@/engine/testMap";
import { decodeShareableQuery, encodeShareableQuery, runGraphQuery } from "@/services/graphQuery";
import { portableHtmlReport } from "@/engine/publication";
import { standard } from "@/engine/quality";

afterEach(() => vi.unstubAllGlobals());

describe("quality history, lifecycle tracking, and thresholds", () => {
  it("tracks introduced, fixed, reopened, and renamed findings and enforces thresholds", async () => {
    const a1 = await analyzeRepository(
      [{ path: "a.ts", content: "export const v = eval('1');" }],
      "r",
      "1",
    );
    const a2 = await analyzeRepository(
      [{ path: "a.ts", content: "export const v = 1;" }],
      "r",
      "2",
    );
    const a3 = await analyzeRepository(
      [{ path: "b.ts", content: "export const v = eval('1');" }],
      "r",
      "3",
    );
    const s1 = snapshotFromAnalysis(a1, standard, { commit: "c1" });
    const s2 = snapshotFromAnalysis(a2, standard, { commit: "c2" });
    const s3 = snapshotFromAnalysis(a3, standard, { commit: "c3" });

    const d12 = diffSnapshots(s1, s2);
    expect(d12.fixed.some((f) => f.category === "Security")).toBe(true);

    // Rename a.ts -> b.ts: finding from s1 is detected as reopened!
    const d23 = diffSnapshots(s2, s3, {
      renameMap: new Map([["a.ts", "b.ts"]]),
      priorSnapshots: [s1],
    });
    expect(d23.reopened.some((f) => f.category === "Security")).toBe(true);

    const check = evaluateThresholds(s1, { maxSecurityHigh: 0, minScore: 99 });
    expect(check.passed).toBe(false);
    expect(check.failures.length).toBeGreaterThanOrEqual(1);
    expect(exportHistoryCsv([s1, s2])).toContain("c1");
    expect(JSON.parse(exportHistoryJson([s1, s2])).snapshots).toHaveLength(2);
  });
});

describe("PR diff, rename detection, review summary, and opt-in GitHub writes", () => {
  it("computes line diffs, detects renames, and builds review summary markdown", async () => {
    const lines = diffLines("a\nb\nc\n", "a\nB\nc\nd\n");
    expect(lines.some((l) => l.type === "remove" && l.text === "b")).toBe(true);
    expect(lines.some((l) => l.type === "add" && l.text === "B")).toBe(true);

    const before = await analyzeRepository(
      [
        { path: "src/old.ts", content: "export function calc(x: number) {\n  return x + 1;\n}" },
        {
          path: "src/main.ts",
          content: "import { calc } from './old';\nexport const out = calc(1);",
        },
      ],
      "base",
      "base",
    );
    const after = await analyzeRepository(
      [
        { path: "src/new.ts", content: "export function calc(x: number) {\n  return x + 1;\n}" },
        {
          path: "src/main.ts",
          content: "import { calc } from './new';\nexport const out = calc(1);",
        },
      ],
      "head",
      "head",
    );
    const renames = detectRenames(before, after);
    expect(renames).toEqual([{ from: "src/old.ts", to: "src/new.ts", similarity: 1, exact: true }]);
    const summary = buildReviewSummary("PR #1", before, after);
    expect(summary.renames).toHaveLength(1);
    expect(summary.markdown).toContain("RepoLens Review Summary");
  });

  it("rejects non-loopback or unconfirmed GitHub write requests", async () => {
    const reqRemote = new Request("https://example.com/api/github-write", {
      method: "POST",
      headers: { Origin: "https://example.com", Authorization: "Bearer test_token_1234567890" },
      body: JSON.stringify({
        action: "comment",
        repo: "org/repo",
        pullNumber: 1,
        body: "hi",
        confirmed: true,
      }),
    });
    expect((await githubWrite(reqRemote)).status).toBe(403);

    const reqNoConfirm = new Request("http://127.0.0.1/api/github-write", {
      method: "POST",
      headers: { Origin: "http://127.0.0.1", Authorization: "Bearer test_token_1234567890" },
      body: JSON.stringify({
        action: "comment",
        repo: "org/repo",
        pullNumber: 1,
        body: "hi",
        confirmed: false,
      }),
    });
    expect((await githubWrite(reqNoConfirm)).status).toBe(400);

    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ id: 9, html_url: "https://github.com/org/repo/pull/1#issuecomment-9" }),
      );
    vi.stubGlobal("fetch", mockFetch);
    const reqOk = new Request("http://127.0.0.1/api/github-write", {
      method: "POST",
      headers: { Origin: "http://127.0.0.1", Authorization: "Bearer test_token_1234567890" },
      body: JSON.stringify({
        action: "comment",
        repo: "org/repo",
        pullNumber: 1,
        body: "Summary",
        confirmed: true,
      }),
    });
    const res = await githubWrite(reqOk);
    expect(res.status).toBe(200);
    expect(mockFetch.mock.calls[0]?.[0]).toBe(
      "https://api.github.com/repos/org/repo/issues/1/comments",
    );
  });
});

describe("test maps, architecture matrix, boundaries, and shareable graph queries", () => {
  it("parses Cobertura XML, Istanbul JSON, JUnit XML, and Vitest JSON reports", async () => {
    const a = await analyzeRepository(
      [
        { path: "src/math.ts", content: "export const add = (a: number, b: number) => a + b;" },
        { path: "src/math.test.ts", content: "import { add } from './math'; add(1, 2);" },
      ],
      "t",
      "t",
    );
    const cob = importCoverageOrTestReport(
      `<coverage><packages><package><classes><class filename="src/math.ts"><lines><line number="1" hits="1"/></lines></class></classes></package></packages></coverage>`,
      "cobertura.xml",
      a,
    );
    expect(cob.coveragePct).toBe(100);

    const ist = importCoverageOrTestReport(
      JSON.stringify({
        "src/math.ts": { statementMap: { "0": { start: { line: 1 } } }, s: { "0": 0 } },
      }),
      "coverage-final.json",
      a,
    );
    expect(ist.coveragePct).toBe(0);

    const junit = importCoverageOrTestReport(
      `<testsuite><testcase classname="src.math" name="adds" file="src/math.test.ts"/></testsuite>`,
      "junit.xml",
      a,
    );
    expect(junit.passedTests).toBe(1);

    const vitest = importCoverageOrTestReport(
      JSON.stringify({
        testResults: [
          {
            name: "src/math.test.ts",
            status: "passed",
            assertionResults: [{ title: "adds", status: "passed" }],
          },
        ],
      }),
      "results.json",
      a,
    );
    expect(vitest.passedTests).toBe(1);
    expect(
      vitest.entries.some(
        (e) => e.sourceFile === "src/math.ts" && e.testFiles.includes("src/math.test.ts"),
      ),
    ).toBe(true);
  });

  it("evaluates allow-only/forbid boundaries, dependency matrix, and shareable graph queries", async () => {
    const a = await analyzeRepository(
      [
        {
          path: "src/ui/page.ts",
          content: "import { sql } from '../db/client'; export const p = sql;",
        },
        { path: "src/db/client.ts", content: "export const sql = 1;" },
      ],
      "b",
      "b",
    );
    const rules = [
      {
        id: "1",
        name: "No UI to DB",
        from: "src/ui/",
        to: "src/db/",
        mode: "forbid" as const,
        severity: "high" as const,
        enabled: true,
      },
    ];
    expect(evaluateBoundaries(a, rules)).toHaveLength(1);
    const matrix = dependencyMatrix(a, "folder", rules);
    expect(matrix.groups).toEqual(["src/db", "src/ui"]);
    expect(matrix.cells[1]?.[0]?.violationCount).toBe(1);

    const q = {
      id: "q1",
      name: "UI to DB path",
      kind: "paths" as const,
      from: "src/ui/page.ts",
      to: "src/db/client.ts",
      createdAt: new Date().toISOString(),
    };
    expect(runGraphQuery(q, a).rows).toHaveLength(2);
    expect(decodeShareableQuery(encodeShareableQuery(q)).name).toBe("UI to DB path");
  });
});

describe("incremental reanalysis and portable redacted HTML report", () => {
  it("reuses unchanged content hashes and invalidates on config change", async () => {
    const base = [
      { path: "src/a.ts", content: "export const a = 1;" },
      { path: "src/b.ts", content: "import { a } from './a'; export const b = a + 1;" },
    ];
    const r1 = await analyzeRepositoryIncremental(base, "inc", "inc", undefined);
    expect(r1.stats.reparsed).toBe(2);

    const modified = [
      { path: "src/a.ts", content: "export const a = 1;" },
      { path: "src/b.ts", content: "import { a } from './a'; export const b = a + 2;" },
    ];
    const r2 = await analyzeRepositoryIncremental(modified, "inc", "inc", r1.cache);
    expect(r2.stats.reused).toBe(1);
    expect(r2.stats.reparsed).toBe(1);
    expect(r2.stats.configChanged).toBe(false);

    const withCfg = [...modified, { path: "tsconfig.json", content: "{}" }];
    const r3 = await analyzeRepositoryIncremental(withCfg, "inc", "inc", r2.cache);
    expect(r3.stats.configChanged).toBe(true);
  });

  it("redacts paths, snippets, authors, and metadata in portable HTML report", async () => {
    const a = await analyzeRepository(
      [{ path: "src/secretModule.ts", content: "export const x = eval('secret_payload_12345');" }],
      "PrivateCorp",
      "priv",
    );
    const html = portableHtmlReport(a, standard, {
      redactPaths: true,
      redactSnippets: true,
      redactAuthors: true,
      redactMetadata: true,
      interactive: true,
      authors: ["Alice Secret"],
    });
    expect(html).not.toContain("src/secretModule.ts");
    expect(html).not.toContain("PrivateCorp");
    expect(html).not.toContain("Alice Secret");
    expect(html).not.toContain("secret_payload_12345");
    expect(html).toContain("Redacted Repository");
    expect(html).toContain('id="filter"');
  });
});
