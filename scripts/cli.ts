import { parseArgs } from "node:util";
import { writeFile, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { analyzeFolder } from "./local";
import { analyzeRepositoryIncremental, type IncrementalCache } from "../src/engine/incremental";
import { htmlReport, portableHtmlReport } from "../src/engine/publication";
import { documentation } from "../src/engine/assistant";
import { standard, evaluate } from "../src/engine/quality";
import { exportSarif, importSarif } from "../src/engine/sarif";
import { exportCycloneDX, exportSPDX, parseOfflineAdvisories } from "../src/engine/dependencies";
import {
  diffSnapshots,
  evaluateThresholds,
  exportHistoryJson,
  snapshotFromAnalysis,
  type QualitySnapshot,
  type QualityThresholds,
} from "../src/engine/history";
import { importCoverageOrTestReport } from "../src/engine/testMap";
import { collectSourceInputs } from "./local-inputs";
import { z } from "zod";

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      format: { type: "string", default: "text" },
      out: { type: "string" },
      rules: { type: "string" },
      sarif: { type: "string" },
      advisories: { type: "string" },
      coverage: { type: "string" },
      history: { type: "string" },
      "history-out": { type: "string" },
      cache: { type: "string" },
      commit: { type: "string" },
      "min-score": { type: "string", default: "0" },
      "max-debt": { type: "string" },
      "max-cycles": { type: "string" },
      "max-security-high": { type: "string" },
      "max-complexity": { type: "string" },
      "max-unresolved": { type: "string" },
      "min-coverage": { type: "string" },
      "redact-paths": { type: "boolean", default: false },
      "redact-metadata": { type: "boolean", default: false },
      interactive: { type: "boolean", default: false },
      help: { type: "boolean" },
    },
  });
  if (values.help) {
    console.log(
      [
        "bun run analyze [folder] [options]",
        "  --format text|json|html|portable|markdown|sarif|spdx|cyclonedx",
        "  --out <new-file>             Write output to a new file (refuses overwrite)",
        "  --rules <rules.json>         Custom quality & boundary rules",
        "  --sarif <findings.sarif>     Import and validate external SARIF 2.1.0",
        "  --advisories <adv.json>      Offline vulnerability advisory dataset",
        "  --coverage <report>          LCOV/Cobertura/Istanbul/JUnit/Vitest report",
        "  --history <history.json>     Previous quality history JSON for diffing",
        "  --history-out <file.json>    Write updated quality history JSON",
        "  --cache <cache.json>         Incremental content-hash cache file",
        "  --commit <sha>               Commit label stored in quality history",
        "  --min-score 0..100           Minimum health score (exit 2 if missed)",
        "  --max-debt <n>               Maximum debt points",
        "  --max-cycles <n>             Maximum circular dependency groups",
        "  --max-security-high <n>      Maximum high-severity security indicators",
        "  --max-complexity <n>         Maximum single-function cyclomatic complexity",
        "  --max-unresolved <n>         Maximum unresolved local imports",
        "  --min-coverage 0..100        Minimum line coverage % (when --coverage given)",
        "  --redact-paths               Anonymize file paths in portable HTML reports",
        "  --redact-metadata            Strip repo metadata in portable HTML reports",
        "  --interactive                Enable client-side filter controls in portable HTML",
      ].join("\n"),
    );
    return;
  }

  const format = z
    .enum(["text", "html", "portable", "json", "markdown", "sarif", "spdx", "cyclonedx"])
    .parse(values.format);
  if (positionals.length > 1) throw Error("Choose one directory.");
  const targetDir = positionals[0] ?? ".";

  const custom = values.rules
    ? z
        .object({
          complexity: z.number().int().positive(),
          lines: z.number().int().positive(),
          entries: z.string(),
          licenses: z.string(),
          boundary: z.string().max(4000),
        })
        .partial()
        .strict()
        .parse(JSON.parse(await readFile(values.rules, "utf8")))
    : {};
  const rules = Object.assign({ ...standard }, custom);

  const advisories = values.advisories
    ? parseOfflineAdvisories(await readFile(values.advisories, "utf8"))
    : [];

  let analysis;
  if (values.cache) {
    const prevCache = existsSync(values.cache)
      ? (JSON.parse(await readFile(values.cache, "utf8")) as IncrementalCache)
      : undefined;
    const { name, files, warnings } = await collectSourceInputs(targetDir);
    const inc = await analyzeRepositoryIncremental(
      files,
      name,
      "local",
      prevCache,
      undefined,
      undefined,
      {
        warnings,
        advisories,
        licenseAllowlist: rules.licenses
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      },
    );
    analysis = inc.analysis;
    await writeFile(values.cache, JSON.stringify(inc.cache), "utf8");
    console.error(
      `Incremental cache: ${inc.stats.reused} reused, ${inc.stats.reparsed} reparsed, ${inc.stats.removed} removed${inc.stats.configChanged ? " (config changed)" : ""}.`,
    );
  } else {
    analysis = await analyzeFolder(targetDir, {
      advisories,
      licenseAllowlist: rules.licenses
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    });
  }

  const q = evaluate(analysis, rules);
  const sarifImported = values.sarif
    ? importSarif(await readFile(values.sarif, "utf8"), analysis)
    : undefined;
  const testMap = values.coverage
    ? importCoverageOrTestReport(await readFile(values.coverage, "utf8"), values.coverage, analysis)
    : undefined;

  const snap = snapshotFromAnalysis(analysis, rules, {
    ...(values.commit ? { commit: values.commit } : {}),
    ...(testMap?.totalLines ? { coveragePct: testMap.coveragePct } : {}),
  });

  let historyList: QualitySnapshot[] = [];
  let historyDiff;
  if (values.history && existsSync(values.history)) {
    const raw = JSON.parse(await readFile(values.history, "utf8")) as {
      snapshots?: QualitySnapshot[];
    };
    historyList = Array.isArray(raw.snapshots) ? raw.snapshots : [];
    const prev = historyList.at(-1);
    if (prev) {
      historyDiff = diffSnapshots(prev, snap, { priorSnapshots: historyList.slice(0, -1) });
    }
  }
  const updatedHistory = [...historyList, snap];
  if (values["history-out"]) {
    await writeFile(values["history-out"], exportHistoryJson(updatedHistory), "utf8");
  }

  const parseOptInt = (v: string | undefined, min = 0, max = 1_000_000) =>
    v === undefined ? undefined : z.coerce.number().int().min(min).max(max).parse(v);

  const thresholds: QualityThresholds = {
    minScore: z.coerce.number().int().min(0).max(100).parse(values["min-score"]),
    ...(values["max-debt"] !== undefined ? { maxDebt: parseOptInt(values["max-debt"])! } : {}),
    ...(values["max-cycles"] !== undefined
      ? { maxCycles: parseOptInt(values["max-cycles"])! }
      : {}),
    ...(values["max-security-high"] !== undefined
      ? { maxSecurityHigh: parseOptInt(values["max-security-high"])! }
      : {}),
    ...(values["max-complexity"] !== undefined
      ? { maxComplexity: parseOptInt(values["max-complexity"], 1)! }
      : {}),
    ...(values["max-unresolved"] !== undefined
      ? { maxUnresolved: parseOptInt(values["max-unresolved"])! }
      : {}),
    ...(values["min-coverage"] !== undefined
      ? { minCoverage: parseOptInt(values["min-coverage"], 0, 100)! }
      : {}),
  };
  const thresholdResult = evaluateThresholds(snap, thresholds);

  const text =
    format === "json"
      ? JSON.stringify(
          {
            analysis,
            quality: q,
            snapshot: snap,
            ...(historyDiff ? { historyDiff } : {}),
            ...(sarifImported ? { sarif: sarifImported } : {}),
            ...(testMap ? { testMap } : {}),
            thresholds: thresholdResult,
          },
          null,
          2,
        )
      : format === "html"
        ? htmlReport(analysis, rules)
        : format === "portable"
          ? portableHtmlReport(analysis, rules, {
              redactPaths: values["redact-paths"],
              redactMetadata: values["redact-metadata"],
              redactSnippets: true,
              interactive: values.interactive,
            })
          : format === "markdown"
            ? documentation(analysis)
            : format === "sarif"
              ? exportSarif(analysis, rules)
              : format === "spdx"
                ? exportSPDX(analysis.name, analysis.analyzedAt, analysis.inventory!)
                : format === "cyclonedx"
                  ? exportCycloneDX(analysis.name, analysis.analyzedAt, analysis.inventory!)
                  : [
                      "RepoLens · " + analysis.name,
                      `Health ${q.score}/100 · ${analysis.files.length} files · ${analysis.metrics.internalDependencies} links · ${q.issues.length} quality findings · ${analysis.security?.summary.total ?? 0} security indicators (review required)`,
                      ...(testMap ? [`Coverage: ${testMap.coveragePct}% (${testMap.format})`] : []),
                      ...(historyDiff
                        ? [
                            `History diff: +${historyDiff.introduced.length} introduced, -${historyDiff.fixed.length} fixed, ${historyDiff.reopened.length} reopened, ${historyDiff.changed.length} changed`,
                          ]
                        : []),
                      ...q.issues
                        .slice(0, 30)
                        .map((i) => `${i.file} L${i.line} · ${i.category} · ${i.message}`),
                      ...analysis.warnings,
                    ].join("\n");

  if (values.out) await writeFile(values.out, text, { flag: "wx" });
  else process.stdout.write(text + "\n");

  if (!thresholdResult.passed) {
    console.error("Threshold check failed:");
    for (const f of thresholdResult.failures) {
      console.error(`  - ${f.metric}: expected ${f.expected}, actual ${f.actual}`);
    }
    process.exitCode = 2;
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
