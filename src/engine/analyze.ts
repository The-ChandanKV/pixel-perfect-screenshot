import type {
  AnalysisIssue,
  AnalysisProgress,
  AnalyzedFile,
  RepositoryAnalysis,
  SourceInput,
} from "../types/repository";
import { collectDetails } from "./quality";
import { scanSecurity } from "./security";
import { buildDependencyInventory, type Advisory } from "./dependencies";
import { parseFile } from "./parser";
import { buildDependencyEdges, configs, packageName } from "./resolver";
import { findCircularGroups, indexEdges } from "./graph";
import { normalizePath, shouldIgnore } from "./scanner";
export * from "./graph";
export * from "./scanner";
export { buildDependencyEdges };

export type AnalysisOptions = {
  large?: number;
  coupling?: number;
  fileLimit?: number;
  ignores?: string[];
  warnings?: string[];
  advisories?: Advisory[];
  licenseAllowlist?: string[];
};

export async function analyzeRepository(
  inputs: SourceInput[],
  name: string,
  id: string,
  onProgress?: (progress: AnalysisProgress) => void,
  isCancelled?: () => boolean,
  options: AnalysisOptions = {},
): Promise<RepositoryAnalysis> {
  const files: AnalyzedFile[] = [],
    eligible: SourceInput[] = [];
  const warnings = [...(options.warnings ?? [])];
  const paths = new Set<string>();
  const check = () => {
    if (isCancelled?.()) throw new Error("Analysis cancelled");
  };
  const progress = (stage: string, progress: number, processed: number, detail: string) =>
    onProgress?.({
      stage,
      progress,
      processed,
      total: inputs.length,
      detail,
      warnings: warnings.length,
    });
  let skipped = 0;
  for (const [i, input] of inputs.entries()) {
    check();
    const path = normalizePath(input.path);
    if (paths.has(path)) throw new Error("Duplicate path: " + path);
    paths.add(path);
    const parsed =
      shouldIgnore(path, options.ignores) || input.content.length > (options.fileLimit ?? 1500000)
        ? undefined
        : parseFile(input);
    if (parsed && parsed.bytes <= (options.fileLimit ?? 1500000)) {
      files.push(parsed);
      eligible.push(input);
      warnings.push(...parsed.warnings.map((w) => path + " · " + w));
    } else skipped++;
    if (i % 100 === 0 || i === inputs.length - 1) {
      progress(
        "Parsing source files",
        20 + Math.round((50 * (i + 1)) / inputs.length),
        i + 1,
        path,
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
  check();
  if (skipped) warnings.push(skipped + " files skipped by format, binary, ignore or size rules.");
  if (!files.length)
    throw new Error("No supported source files found. Check your selection and import limits.");
  progress("Resolving imports", 74, inputs.length, "Matching paths and aliases");
  const context = configs(eligible, warnings);
  const edges = buildDependencyEdges(files, eligible, context);
  const internalEdges = edges.filter((e) => e.kind === "internal");
  const externalPackages = [
    ...new Set(edges.filter((e) => e.kind === "external").map((e) => packageName(e.specifier))),
  ].sort();
  const packageDependencies = [...context.packages].sort();
  const circularGroups = findCircularGroups(
    files.map((f) => f.path),
    edges,
  );
  const { incoming: ins, outgoing: outs } = indexEdges(edges);
  const incoming = new Map([...ins].map(([k, v]) => [k, v.length]));
  const outgoing = new Map([...outs].map(([k, v]) => [k, v.length]));
  const issues: AnalysisIssue[] = [];
  const scripts = new Set(files.filter((f) => f.kind !== "other").map((f) => f.path));
  function issue(
    category: AnalysisIssue["category"],
    severity: AnalysisIssue["severity"],
    file: string,
    title: string,
    explanation: string,
    evidence: string,
    recommendation: string,
  ) {
    issues.push({
      id: String(issues.length),
      category,
      severity,
      file,
      title,
      explanation,
      evidence,
      recommendation,
    });
  }
  for (const group of circularGroups) {
    const members = new Set(group);
    for (const file of group)
      issue(
        "circular",
        "high",
        file,
        "Circular dependency",
        "Imports connect these modules in both directions, possibly through intermediate files.",
        file +
          " → " +
          outs
            .get(file)!
            .filter((t) => members.has(t))
            .join(", ") +
          " · " +
          group.length +
          " in group",
        "Extract the shared contract or invert one dependency.",
      );
  }
  const used = new Map<string, Set<string>>();
  for (const f of files)
    for (const i of f.imports) {
      if (!i.resolvedPath) continue;
      if (!used.has(i.resolvedPath)) used.set(i.resolvedPath, new Set());
      for (const name of i.names ?? ["*"]) used.get(i.resolvedPath)!.add(name);
    }
  for (const e of edges) {
    if (e.kind === "unresolved")
      issue(
        "unresolved",
        "medium",
        e.source,
        "Unresolved local import",
        "No matching file was scanned.",
        e.specifier + " · line " + e.line,
        "Check aliases, filename case and ignored files.",
      );
    else if (e.kind === "external") {
      const pkg = packageName(e.specifier);
      if (
        context.manifest &&
        scripts.has(e.source) &&
        !context.packages.has(pkg) &&
        !pkg.startsWith("node:") &&
        !/^(fs|path|crypto|http|url|stream|os|util|assert|buffer|events|child_process)$/.test(pkg)
      )
        issue(
          "package",
          "low",
          e.source,
          "Import absent from manifests",
          "This name is absent from scanned dependency lists. It may be built in or supplied by the workspace.",
          pkg + " · line " + e.line,
          "Verify how this module is provided.",
        );
    }
  }
  for (const file of files) {
    const { path, lines } = file,
      inc = incoming.get(path) ?? 0,
      out = outgoing.get(path) ?? 0;
    if (lines >= (options.large ?? 500))
      issue(
        "large",
        "medium",
        path,
        "Large file",
        "Long files can be difficult to navigate.",
        lines + " lines",
        "Consider extracting focused modules.",
      );
    if (inc + out >= (options.coupling ?? 12))
      issue(
        "coupling",
        "medium",
        path,
        "Highly connected module",
        "Changes can reach many neighbors.",
        inc + " dependents · " + out + " dependencies",
        "Check the impact view before refactoring.",
      );
    if (
      !file.fullyAnalyzed ||
      file.warnings.length ||
      /(^|\/)(index|main|app)\.\w+$|\.config\.|\.d\.ts$/i.test(path)
    )
      continue;
    if (!inc && !file.imports.length)
      issue(
        "isolated",
        "low",
        path,
        "No detected connections",
        "No static connections found. Frameworks may load this file implicitly.",
        file.language + " · " + lines + " lines",
        "Check entry points and runtime usage before making changes.",
      );
    const names = used.get(path);
    if (names?.size && !names.has("*") && !file.imports.some((i) => i.type === "re-export")) {
      const unused = file.exports.filter((n) => n !== "default" && n !== "*" && !names.has(n));
      if (unused.length)
        issue(
          "export",
          "low",
          path,
          "Potentially unused exports",
          "No direct named imports found in the scanned files. Public consumers may exist.",
          unused.join(", "),
          "Check public API usage and indirect imports before removing exports.",
        );
    }
  }
  progress(
    "Building dependency graph",
    90,
    inputs.length,
    internalEdges.length + " internal relationships",
  );
  check();
  const languageMap = new Map<string, { files: number; lines: number }>();
  for (const file of files) {
    const item = languageMap.get(file.language) ?? { files: 0, lines: 0 };
    item.files += 1;
    item.lines += file.lines;
    languageMap.set(file.language, item);
  }
  const folders = new Map<string, number>();
  for (const file of files) {
    const top = file.directory.split("/")[0] || ".";
    folders.set(top, (folders.get(top) ?? 0) + 1);
  }
  const mostConnected = files
    .map((file) => {
      const inc = incoming.get(file.path) ?? 0;
      const out = outgoing.get(file.path) ?? 0;
      return { path: file.path, incoming: inc, outgoing: out, total: inc + out };
    })
    .sort((a, b) => b.total - a.total)
    .slice(0, 8);
  progress("Preparing workspace", 100, inputs.length, "Analysis complete");
  return {
    id,
    name,
    analyzedAt: new Date().toISOString(),
    files,
    edges,
    circularGroups,
    externalPackages,
    packageDependencies,
    issues,
    detail: collectDetails(files, eligible),
    security: scanSecurity(files, eligible, edges),
    inventory: buildDependencyInventory(
      files,
      eligible,
      options.licenseAllowlist,
      options.advisories,
    ),
    warnings,
    metrics: {
      totalFiles: files.length,
      sourceFiles: files.filter((file) => file.fullyAnalyzed).length,
      lines: files.reduce((sum, file) => sum + file.lines, 0),
      internalDependencies: internalEdges.length,
      externalDependencies: externalPackages.length,
      unresolvedImports: edges.filter((edge) => edge.kind === "unresolved").length,
      functions: files.reduce(
        (sum, file) => sum + file.symbols.filter((symbol) => symbol.kind === "function").length,
        0,
      ),
      classes: files.reduce(
        (sum, file) => sum + file.symbols.filter((symbol) => symbol.kind === "class").length,
        0,
      ),
      languages: [...languageMap.entries()]
        .map(([language, value]) => ({ language, ...value }))
        .sort((a, b) => b.files - a.files),
      largestFiles: files
        .map((file) => ({ path: file.path, lines: file.lines }))
        .sort((a, b) => b.lines - a.lines)
        .slice(0, 6),
      mostConnected,
      folders: [...folders.entries()]
        .map(([path, count]) => ({ path, files: count }))
        .sort((a, b) => b.files - a.files),
    },
  };
}
