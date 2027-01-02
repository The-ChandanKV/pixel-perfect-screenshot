import { describe, it, expect } from "vitest";
import { analyzeRepository } from "@/engine/analyze";
import {
  classifyLicense,
  exportCycloneDX,
  exportSPDX,
  parseOfflineAdvisories,
} from "@/engine/dependencies";

const scan = (files: Record<string, string>, advisories = []) =>
  analyzeRepository(
    Object.entries(files).map(([path, content]) => ({ path, content })),
    "sec-demo",
    "sec",
    undefined,
    undefined,
    { advisories },
  );

describe("local security checks and taint tracing", () => {
  it("flags likely secrets, deserialization, injection, weak crypto, and TLS bypass with redaction", async () => {
    const fakeAws = "AKIA" + "IOSFODNN7EXAMPLE";
    const a = await scan({
      "src/app.ts": `
        const awsKey = "${fakeAws}";
        const hash = crypto.createHash("md5");
        const r = eval(userInput);
        fetch(req.query.url);
        const tls = { rejectUnauthorized: false };
      `,
      "src/py_unsafe.py": `
import pickle, yaml
def load(data):
    x = pickle.loads(data)
    y = yaml.load(data)
    return x, y
`,
      "src/query.ts": `
export function getUser(db: any, req: any) {
  const id = req.query.id;
  return db.query(\`SELECT * FROM users WHERE id = \${id}\`);
}
`,
    });
    const sec = a.security!;
    expect(sec.summary.total).toBeGreaterThanOrEqual(6);
    expect(sec.findings.every((f) => f.needsReview)).toBe(true);
    // Secret must be redacted from evidence!
    expect(sec.findings.some((f) => f.evidence.includes(fakeAws))).toBe(false);
    expect(sec.findings.some((f) => f.ruleId === "RL-SEC-001")).toBe(true);
    expect(sec.findings.some((f) => f.ruleId === "RL-SEC-010")).toBe(true);
    expect(sec.findings.some((f) => f.ruleId === "RL-SEC-011")).toBe(true);
    expect(sec.findings.some((f) => f.ruleId === "RL-SEC-012")).toBe(true);
    expect(sec.findings.some((f) => f.ruleId === "RL-SEC-030")).toBe(true);
    expect(sec.findings.some((f) => f.ruleId === "RL-SEC-040")).toBe(true);
    // Intraprocedural taint flow detected
    const taint = sec.findings.find((f) => f.taintPath?.length);
    expect(taint).toBeTruthy();
    expect(taint?.taintPath?.[0]?.role).toBe("source");
    expect(taint?.taintPath?.at(-1)?.role).toBe("sink");
  });

  it("traces direct 1-hop cross-file source-to-sink taint flow", async () => {
    const a = await scan({
      "src/db.ts": `
export function runSql(sql: string) {
  return db.query(sql);
}
`,
      "src/handler.ts": `
import { runSql } from "./db";
export function handle(req: any) {
  return runSql(req.query.q);
}
`,
    });
    const xtaint = a.security!.findings.find((f) => f.ruleId.startsWith("RL-XTAINT-"));
    expect(xtaint).toBeTruthy();
    expect(xtaint?.taintPath).toHaveLength(3);
    expect(xtaint?.taintPath?.[0]?.file).toBe("src/handler.ts");
    expect(xtaint?.taintPath?.[2]?.file).toBe("src/db.ts");
  });
});

describe("dependency inventory, offline advisories, licenses, and SBOM export", () => {
  it("parses direct and transitive dependencies, flags compound/unknown/copyleft licenses, matches offline advisories, and exports SPDX/CycloneDX", async () => {
    const advisories = parseOfflineAdvisories(
      JSON.stringify({
        advisories: [
          {
            id: "ADV-001",
            package: "lodash",
            ecosystem: "npm",
            affectedRange: "<4.17.21",
            severity: "high",
            summary: "Prototype pollution in older lodash",
            fixedVersion: "4.17.21",
          },
        ],
      }),
    );

    const a = await analyzeRepository(
      [
        {
          path: "package.json",
          content: JSON.stringify({ name: "demo", dependencies: { lodash: "^4.17.0" } }),
        },
        {
          path: "package-lock.json",
          content: JSON.stringify({
            packages: {
              "": { dependencies: { lodash: "^4.17.0" } },
              "node_modules/lodash": { version: "4.17.15", license: "MIT" },
              "node_modules/nested/node_modules/badpkg": {
                version: "1.0.0",
                license: "GPL-3.0-only",
              },
              "node_modules/dualpkg": { version: "2.0.0", license: "MIT OR Apache-2.0" },
              "node_modules/mystery": { version: "0.1.0", license: "" },
            },
          }),
        },
        { path: "requirements.txt", content: "requests==2.31.0\n" },
        { path: "Cargo.toml", content: '[dependencies]\nserde = "1.0"\n' },
        {
          path: "go.mod",
          content:
            "module example.com/app\n\nrequire (\n\tgithub.com/pkg/errors v0.9.1\n\tgolang.org/x/sys v0.1.0 // indirect\n)\n",
        },
      ],
      "inv-demo",
      "inv",
      undefined,
      undefined,
      { advisories },
    );

    const inv = a.inventory!;
    expect(inv.directCount).toBeGreaterThanOrEqual(3);
    expect(inv.transitiveCount).toBeGreaterThanOrEqual(3);
    expect(inv.ecosystems).toEqual(expect.arrayContaining(["npm", "pypi", "cargo", "go"]));
    expect(inv.advisoryMatches).toHaveLength(1);
    expect(inv.advisoryMatches[0]?.advisory.id).toBe("ADV-001");

    expect(classifyLicense("GPL-3.0-only", ["MIT"]).status).toBe("review-incompatible");
    expect(classifyLicense("MIT OR Apache-2.0", ["MIT"]).status).toBe("review-compound");
    expect(classifyLicense("", ["MIT"]).status).toBe("review-unknown");

    const spdx = JSON.parse(exportSPDX(a.name, a.analyzedAt, inv));
    expect(spdx.spdxVersion).toBe("SPDX-2.3");
    expect(spdx.packages.length).toBe(inv.packages.length);

    const cdx = JSON.parse(exportCycloneDX(a.name, a.analyzedAt, inv));
    expect(cdx.bomFormat).toBe("CycloneDX");
    expect(cdx.specVersion).toBe("1.5");
    expect(cdx.vulnerabilities).toHaveLength(1);
  });
});
