import { analyzeRepository, reverseImpact } from "../src/engine/analyze";
import { analyzeRepositoryIncremental } from "../src/engine/incremental";
import { portableHtmlReport } from "../src/engine/publication";
import { search } from "../src/services/searchService";
import { standard } from "../src/engine/quality";

for (const size of [50, 500, 1000, 5000]) {
  const files = Array.from({ length: size }, (_, i) => ({
    path: "src/file" + i + ".ts",
    content:
      (i ? 'import { f as previous } from "./file' + (i - 1) + '";\n' : "") +
      "export const f = () => " +
      (i ? "previous()" : "0") +
      ";",
  }));
  const begin = performance.now();
  const a = await analyzeRepository(files, "synthetic", "benchmark");
  const elapsed = performance.now() - begin;
  if (
    a.metrics.totalFiles !== size ||
    a.metrics.functions !== size ||
    a.metrics.internalDependencies !== size - 1 ||
    reverseImpact("src/file0.ts", a.edges).length !== size - 1
  )
    throw Error("unexpected analysis");
  const heapMB = (process.memoryUsage().heapUsed / (1024 * 1024)).toFixed(1);
  console.log(
    `${size} files, ${a.metrics.internalDependencies} links · ${elapsed.toFixed(1)} ms · heap ${heapMB} MB`,
  );

  if (size === 1000) {
    // Incremental reanalysis benchmark (1 modified file out of 1,000)
    const incStart1 = performance.now();
    const r1 = await analyzeRepositoryIncremental(files, "synthetic", "bench-inc", undefined);
    const incInit = performance.now() - incStart1;

    const modified = [...files];
    modified[500] = {
      path: "src/file500.ts",
      content: 'import { f as previous } from "./file499";\nexport const f = () => previous() + 1;',
    };
    const incStart2 = performance.now();
    const r2 = await analyzeRepositoryIncremental(modified, "synthetic", "bench-inc", r1.cache);
    const incUpdate = performance.now() - incStart2;
    console.log(
      `  incremental (1000 files, 1 edited): cold ${incInit.toFixed(1)} ms → warm ${incUpdate.toFixed(1)} ms (reused ${r2.stats.reused}, reparsed ${r2.stats.reparsed})`,
    );

    // Search index benchmark
    const proj = {
      id: "bench",
      name: "synthetic",
      analyzedAt: a.analyzedAt,
      analysis: a,
      sourceFiles: files,
      positions: {},
      bookmarks: [],
    };
    const s1 = performance.now();
    search(proj, "file999");
    const searchCold = performance.now() - s1;
    const s2 = performance.now();
    search(proj, "file500");
    const searchWarm = performance.now() - s2;
    console.log(
      `  search (1000 files): cold index ${searchCold.toFixed(1)} ms → warm query ${searchWarm.toFixed(2)} ms`,
    );

    // Portable HTML report benchmark
    const rStart = performance.now();
    const html = portableHtmlReport(a, standard, { interactive: true, redactSnippets: true });
    const reportMs = performance.now() - rStart;
    console.log(
      `  portable HTML report (1000 files): ${reportMs.toFixed(1)} ms (${(html.length / 1024).toFixed(1)} KB)`,
    );
  }
}
