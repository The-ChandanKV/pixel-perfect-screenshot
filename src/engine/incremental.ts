import type {
  AnalysisProgress,
  AnalyzedFile,
  RepositoryAnalysis,
  SourceInput,
} from "../types/repository";
import { contentHash } from "./fingerprint";
import { parseFile } from "./parser";
import { analyzeRepository, type AnalysisOptions } from "./analyze";
import { normalizePath, shouldIgnore } from "./scanner";

export interface IncrementalCache {
  version: 1;
  files: Record<string, { hash: string; analyzed: AnalyzedFile }>;
  configSignature: string;
}

export interface IncrementalResult {
  analysis: RepositoryAnalysis;
  cache: IncrementalCache;
  stats: {
    reused: number;
    reparsed: number;
    removed: number;
    configChanged: boolean;
  };
}

const CONFIG_FILE_RE =
  /(?:^|\/)(?:package\.json|tsconfig\.json|jsconfig\.json|go\.mod|composer\.json)$/;

function configSignature(inputs: SourceInput[]): string {
  const parts = inputs
    .filter((i) => CONFIG_FILE_RE.test(normalizePath(i.path)))
    .map((i) => `${normalizePath(i.path)}:${contentHash(i.content)}`)
    .sort();
  return contentHash(parts.join("\n"));
}

export function cacheFromAnalysis(analysis: RepositoryAnalysis): IncrementalCache {
  const files: IncrementalCache["files"] = {};
  for (const f of analysis.files) {
    if (f.contentHash) {
      files[f.path] = { hash: f.contentHash, analyzed: f };
    }
  }
  return {
    version: 1,
    files,
    configSignature: "",
  };
}

/**
 * Incrementally reanalyze a repository by reusing previously parsed AST/structured-parser
 * file summaries whose contentHash has not changed. Falls back to full graph rebuilding
 * when resolution configuration files (package.json, tsconfig.json, go.mod, composer.json) change.
 */
export async function analyzeRepositoryIncremental(
  inputs: SourceInput[],
  name: string,
  id: string,
  previousCache: IncrementalCache | undefined,
  onProgress?: (progress: AnalysisProgress) => void,
  isCancelled?: () => boolean,
  options: AnalysisOptions = {},
): Promise<IncrementalResult> {
  const nextConfigSig = configSignature(inputs);
  const configChanged = Boolean(previousCache && previousCache.configSignature !== nextConfigSig);

  if (!previousCache || previousCache.version !== 1) {
    const analysis = await analyzeRepository(inputs, name, id, onProgress, isCancelled, options);
    const cache = cacheFromAnalysis(analysis);
    cache.configSignature = nextConfigSig;
    return {
      analysis,
      cache,
      stats: {
        reused: 0,
        reparsed: analysis.files.length,
        removed: 0,
        configChanged: false,
      },
    };
  }

  // Reuse parsed file objects for unchanged hashes and reparse only changed/new files.
  const reusedMap = new Map<string, AnalyzedFile>();
  let reused = 0;
  let reparsed = 0;
  const currentPaths = new Set<string>();
  const fileLimit = options.fileLimit ?? 1500000;

  for (const input of inputs) {
    if (isCancelled?.()) throw new Error("Analysis cancelled");
    const path = normalizePath(input.path);
    currentPaths.add(path);
    if (shouldIgnore(path, options.ignores) || input.content.length > fileLimit) continue;
    const hash = contentHash(input.content);
    const cached = previousCache.files[path];
    if (cached && cached.hash === hash && !configChanged) {
      // Clone mutable import resolution fields so rebuilding edges stays isolated.
      reusedMap.set(path, {
        ...cached.analyzed,
        imports: cached.analyzed.imports.map((imp) => {
          const { resolvedPath: _ignored, ...rest } = imp;
          return rest;
        }),
      });
      reused++;
    } else {
      const fresh = parseFile(input);
      if (fresh && fresh.bytes <= fileLimit) {
        reusedMap.set(path, fresh);
        reparsed++;
      }
    }
  }

  const removed = Object.keys(previousCache.files).filter((p) => !currentPaths.has(p)).length;

  // Build updated analysis reusing parsed results through analyzeRepository graph/metrics phase
  const { buildDependencyEdges, configs, packageName } = await import("./resolver");
  const { findCircularGroups, indexEdges } = await import("./graph");
  const { collectDetails } = await import("./quality");
  const { scanSecurity } = await import("./security");
  const { buildDependencyInventory } = await import("./dependencies");

  onProgress?.({
    stage: "Incremental update",
    progress: 65,
    processed: reused + reparsed,
    total: inputs.length,
    detail: `Reused ${reused}, reparsed ${reparsed}, removed ${removed}`,
  });

  const files = [...reusedMap.values()];
  const eligible = inputs.filter((i) => reusedMap.has(normalizePath(i.path)));
  const warnings = [...(options.warnings ?? [])];
  for (const f of files) {
    warnings.push(...f.warnings.map((w) => f.path + " · " + w));
  }
  const skipped = inputs.length - eligible.length;
  if (skipped > 0)
    warnings.push(skipped + " files skipped by format, binary, ignore or size rules.");
  if (!files.length) {
    throw new Error("No supported source files found. Check your selection and import limits.");
  }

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
  const scripts = new Set(files.filter((f) => f.kind !== "other").map((f) => f.path));

  const issues: RepositoryAnalysis["issues"] = [];
  const pushIssue = (
    category: RepositoryAnalysis["issues"][number]["category"],
    severity: RepositoryAnalysis["issues"][number]["severity"],
    file: string,
    title: string,
    explanation: string,
    evidence: string,
    recommendation: string,
  ) => {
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
  };

  for (const group of circularGroups) {
    const members = new Set(group);
    for (const file of group) {
      pushIssue(
        "circular",
        "high",
        file,
        "Circular dependency",
        "Imports connect these modules in both directions, possibly through intermediate files.",
        file +
          " → " +
          (outs.get(file) ?? []).filter((t) => members.has(t)).join(", ") +
          " · " +
          group.length +
          " in group",
        "Extract the shared contract or invert one dependency.",
      );
    }
  }

  const used = new Map<string, Set<string>>();
  for (const f of files) {
    for (const imp of f.imports) {
      if (!imp.resolvedPath) continue;
      if (!used.has(imp.resolvedPath)) used.set(imp.resolvedPath, new Set());
      for (const n of imp.names ?? ["*"]) used.get(imp.resolvedPath)!.add(n);
    }
  }

  for (const e of edges) {
    if (e.kind === "unresolved") {
      pushIssue(
        "unresolved",
        "medium",
        e.source,
        "Unresolved local import",
        "No matching file was scanned.",
        e.specifier + " · line " + e.line,
        "Check aliases, filename case and ignored files.",
      );
    } else if (e.kind === "external") {
      const pkg = packageName(e.specifier);
      if (
        context.manifest &&
        scripts.has(e.source) &&
        !context.packages.has(pkg) &&
        !pkg.startsWith("node:") &&
        !/^(fs|path|crypto|http|url|stream|os|util|assert|buffer|events|child_process)$/.test(pkg)
      ) {
        pushIssue(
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
  }

  for (const file of files) {
    const inc = incoming.get(file.path) ?? 0;
    const out = outgoing.get(file.path) ?? 0;
    if (file.lines >= (options.large ?? 500)) {
      pushIssue(
        "large",
        "medium",
        file.path,
        "Large file",
        "Long files can be difficult to navigate.",
        file.lines + " lines",
        "Consider extracting focused modules.",
      );
    }
    if (inc + out >= (options.coupling ?? 12)) {
      pushIssue(
        "coupling",
        "medium",
        file.path,
        "Highly connected module",
        "Changes can reach many neighbors.",
        inc + " dependents · " + out + " dependencies",
        "Check the impact view before refactoring.",
      );
    }
    if (
      !file.fullyAnalyzed ||
      file.warnings.length ||
      /(^|\/)(index|main|app)\.\w+$|\.config\.|\.d\.ts$/i.test(file.path)
    )
      continue;
    if (!inc && !file.imports.length) {
      pushIssue(
        "isolated",
        "low",
        file.path,
        "No detected connections",
        "No static connections found. Frameworks may load this file implicitly.",
        file.language + " · " + file.lines + " lines",
        "Check entry points and runtime usage before making changes.",
      );
    }
    const names = used.get(file.path);
    if (names?.size && !names.has("*") && !file.imports.some((i) => i.type === "re-export")) {
      const unused = file.exports.filter((n) => n !== "default" && n !== "*" && !names.has(n));
      if (unused.length) {
        pushIssue(
          "export",
          "low",
          file.path,
          "Potentially unused exports",
          "No direct named imports found in the scanned files. Public consumers may exist.",
          unused.join(", "),
          "Check public API usage and indirect imports before removing exports.",
        );
      }
    }
  }

  const languageMap = new Map<string, { files: number; lines: number }>();
  const folders = new Map<string, number>();
  for (const file of files) {
    const item = languageMap.get(file.language) ?? { files: 0, lines: 0 };
    item.files += 1;
    item.lines += file.lines;
    languageMap.set(file.language, item);
    const top = file.directory.split("/")[0] || ".";
    folders.set(top, (folders.get(top) ?? 0) + 1);
  }

  const analysis: RepositoryAnalysis = {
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
        (sum, file) => sum + file.symbols.filter((s) => s.kind === "function").length,
        0,
      ),
      classes: files.reduce(
        (sum, file) => sum + file.symbols.filter((s) => s.kind === "class").length,
        0,
      ),
      languages: [...languageMap.entries()]
        .map(([language, v]) => ({ language, ...v }))
        .sort((a, b) => b.files - a.files),
      largestFiles: files
        .map((f) => ({ path: f.path, lines: f.lines }))
        .sort((a, b) => b.lines - a.lines)
        .slice(0, 6),
      mostConnected: files
        .map((f) => {
          const inc = incoming.get(f.path) ?? 0;
          const out = outgoing.get(f.path) ?? 0;
          return { path: f.path, incoming: inc, outgoing: out, total: inc + out };
        })
        .sort((a, b) => b.total - a.total)
        .slice(0, 8),
      folders: [...folders.entries()]
        .map(([path, count]) => ({ path, files: count }))
        .sort((a, b) => b.files - a.files),
    },
  };

  const nextCache = cacheFromAnalysis(analysis);
  nextCache.configSignature = nextConfigSig;

  onProgress?.({
    stage: "Preparing workspace",
    progress: 100,
    processed: inputs.length,
    total: inputs.length,
    detail: "Incremental analysis complete",
  });

  return {
    analysis,
    cache: nextCache,
    stats: { reused, reparsed, removed, configChanged },
  };
}
