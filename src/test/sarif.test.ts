import { describe, it, expect } from "vitest";
import { analyzeRepository } from "@/engine/analyze";
import { exportSarif, importSarif, normalizeSarifPath } from "@/engine/sarif";

const makeAnalysis = (extra = {}) =>
  analyzeRepository(
    [
      { path: "src/app.ts", content: "import { x } from './lib';\nexport const y = eval(x);" },
      { path: "src/lib.ts", content: "export const x = 'ok';" },
      ...Object.entries(extra).map(([path, content]) => ({ path, content: String(content) })),
    ],
    "sarif-repo",
    "sarif",
  );

describe("SARIF 2.1.0 import and export", () => {
  it("exports valid SARIF 2.1.0 with stable fingerprints independent of line shifts", async () => {
    const a1 = await makeAnalysis();
    const s1 = exportSarif(a1);
    const parsed1 = JSON.parse(s1);
    expect(parsed1.version).toBe("2.1.0");
    expect(parsed1.runs[0].results.length).toBeGreaterThan(0);

    // Shift line numbers in src/app.ts and verify the security finding fingerprint stays identical
    const a2 = await analyzeRepository(
      [
        {
          path: "src/app.ts",
          content: "\n\n\nimport { x } from './lib';\nexport const y = eval(x);",
        },
        { path: "src/lib.ts", content: "export const x = 'ok';" },
      ],
      "sarif-repo",
      "sarif",
    );
    const parsed2 = JSON.parse(exportSarif(a2));
    const eval1 = parsed1.runs[0].results.find((r: { ruleId: string }) =>
      r.ruleId.includes("RL-SEC-010"),
    );
    const eval2 = parsed2.runs[0].results.find((r: { ruleId: string }) =>
      r.ruleId.includes("RL-SEC-010"),
    );
    expect(eval1.partialFingerprints["repolens/v1"]).toBe(eval2.partialFingerprints["repolens/v1"]);

    // Round-trip import matches all exported findings
    const reimported = importSarif(s1, a1);
    expect(reimported.matchedCount).toBe(reimported.findings.length);
  });

  it("handles malformed JSON, malformed SARIF, and unsupported versions", async () => {
    const a = await makeAnalysis();
    expect(() => importSarif("{not json", a)).toThrow(/Invalid JSON/);
    expect(() => importSarif(JSON.stringify({ hello: "world" }), a)).toThrow(/Malformed SARIF/);
    expect(() => importSarif(JSON.stringify({ version: "2.0.0", runs: [] }), a)).toThrow(
      /Unsupported SARIF version/,
    );
    expect(() => importSarif(JSON.stringify({ version: "1.0.0", runs: [] }), a)).toThrow(
      /Unsupported SARIF version/,
    );
  });

  it("handles missing files, unusual paths, traversal rejection, evidence paths, and duplicate deduplication", async () => {
    const a = await makeAnalysis();
    expect(normalizeSarifPath("../secret.ts").error).toBeTruthy();
    expect(normalizeSarifPath("src/a\0.ts").error).toBeTruthy();
    expect(normalizeSarifPath("file:///C:/repo/src/app.ts").path).toBe("repo/src/app.ts");
    expect(normalizeSarifPath("src\\my%20file.ts").path).toBe("src/my file.ts");

    const sarif = JSON.stringify({
      version: "2.1.0",
      runs: [
        {
          tool: { driver: { name: "TestScanner" } },
          results: [
            {
              ruleId: "R1",
              level: "error",
              message: { text: "Issue with flow" },
              locations: [
                {
                  physicalLocation: {
                    artifactLocation: { uri: "file:///workspace/src\\app.ts" },
                    region: { startLine: 2 },
                  },
                },
              ],
              codeFlows: [
                {
                  threadFlows: [
                    {
                      locations: [
                        {
                          location: {
                            physicalLocation: {
                              artifactLocation: { uri: "src/lib.ts" },
                              region: { startLine: 1 },
                            },
                            message: { text: "origin" },
                          },
                        },
                      ],
                    },
                  ],
                },
              ],
            },
            // Repeated duplicate finding
            {
              ruleId: "R1",
              level: "error",
              message: { text: "Issue with flow" },
              locations: [
                {
                  physicalLocation: {
                    artifactLocation: { uri: "src/app.ts" },
                    region: { startLine: 2 },
                  },
                },
              ],
            },
            // Missing source file
            {
              ruleId: "R2",
              level: "warning",
              message: { text: "Ghost file" },
              locations: [
                {
                  physicalLocation: {
                    artifactLocation: { uri: "does/not/exist.ts" },
                    region: { startLine: 5 },
                  },
                },
              ],
            },
            // Traversal attempt rejected
            {
              ruleId: "R3",
              level: "error",
              message: { text: "Traversal" },
              locations: [
                {
                  physicalLocation: {
                    artifactLocation: { uri: "../../etc/passwd" },
                    region: { startLine: 1 },
                  },
                },
              ],
            },
          ],
        },
      ],
    });

    const result = importSarif(sarif, a);
    expect(result.matchedCount).toBe(1);
    expect(result.unmatchedCount).toBe(2);
    expect(result.duplicateCount).toBe(1);
    expect(result.warnings.length).toBeGreaterThan(0);
    expect(result.findings[0]?.evidencePaths[0]).toMatchObject({
      file: "src/lib.ts",
      matched: true,
    });
  });
});
