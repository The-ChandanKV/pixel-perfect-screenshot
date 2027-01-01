import { analyzeRepository, reverseImpact } from "../src/engine/analyze";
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
  console.log(
    size + " files, " + a.metrics.internalDependencies + " links · " + elapsed.toFixed(1) + " ms",
  );
}
