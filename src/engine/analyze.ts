import ts from "typescript";
import type {
  AnalysisIssue,
  AnalysisProgress,
  AnalyzedFile,
  DependencyEdge,
  ImportInfo,
  RepositoryAnalysis,
  SourceInput,
  SourceKind,
  SymbolInfo,
} from "../types/repository";

export const DEFAULT_IGNORES = [
  "node_modules", ".git", "dist", "build", "coverage", ".next", ".venv", "__pycache__",
  ".turbo", ".cache", "vendor", "target",
];

const SUPPORTED: Record<string, { language: string; kind: SourceKind; parse: boolean }> = {
  ts: { language: "TypeScript", kind: "ts", parse: true },
  tsx: { language: "TypeScript React", kind: "tsx", parse: true },
  js: { language: "JavaScript", kind: "js", parse: true },
  jsx: { language: "JavaScript React", kind: "jsx", parse: true },
  mjs: { language: "JavaScript", kind: "js", parse: true },
  cjs: { language: "JavaScript", kind: "js", parse: true },
  css: { language: "CSS", kind: "css", parse: false },
  scss: { language: "SCSS", kind: "css", parse: false },
  json: { language: "JSON", kind: "json", parse: false },
  py: { language: "Python", kind: "other", parse: false },
  java: { language: "Java", kind: "other", parse: false },
  c: { language: "C", kind: "other", parse: false },
  h: { language: "C", kind: "other", parse: false },
  cpp: { language: "C++", kind: "other", parse: false },
  hpp: { language: "C++", kind: "other", parse: false },
  go: { language: "Go", kind: "other", parse: false },
  rs: { language: "Rust", kind: "other", parse: false },
  html: { language: "HTML", kind: "other", parse: false },
  sql: { language: "SQL", kind: "other", parse: false },
  md: { language: "Markdown", kind: "other", parse: false },
  yaml: { language: "YAML", kind: "other", parse: false },
  yml: { language: "YAML", kind: "other", parse: false },
};

const EXTENSIONS = [".tsx", ".ts", ".jsx", ".js", ".mjs", ".cjs", ".json"];

export function normalizePath(path: string): string {
  const parts: string[] = [];
  for (const part of path.replaceAll("\\", "/").split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return parts.join("/");
}

export function shouldIgnore(path: string, ignores = DEFAULT_IGNORES): boolean {
  const normalized = normalizePath(path);
  const lower = normalized.toLowerCase();
  const segments = lower.split("/");
  if (segments.some((segment) => ignores.includes(segment))) return true;
  const name = segments.at(-1) ?? "";
  if (/^(\.env($|\.)|id_rsa|id_ed25519|.*\.(pem|key|p12|pfx|crt|cer))/.test(name)) return true;
  if (/\.(min\.(js|css)|map|lock)$/.test(name)) return true;
  return false;
}

function parseSymbols(sourceFile: ts.SourceFile): { symbols: SymbolInfo[]; exports: string[] } {
  const symbols: SymbolInfo[] = [];
  const exports = new Set<string>();
  const hasExport = (node: ts.Node) =>
    !!ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some((mod) => mod.kind === ts.SyntaxKind.ExportKeyword);
  const add = (name: string | undefined, kind: SymbolInfo["kind"], node: ts.Node, isExported: boolean) => {
    if (!name) return;
    const line = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
    symbols.push({ name, kind, line });
    if (isExported) exports.add(name);
  };

  for (const statement of sourceFile.statements) {
    if (ts.isFunctionDeclaration(statement)) add(statement.name?.text, "function", statement, hasExport(statement));
    else if (ts.isClassDeclaration(statement)) add(statement.name?.text, "class", statement, hasExport(statement));
    else if (ts.isInterfaceDeclaration(statement)) add(statement.name.text, "interface", statement, hasExport(statement));
    else if (ts.isTypeAliasDeclaration(statement)) add(statement.name.text, "type", statement, hasExport(statement));
    else if (ts.isEnumDeclaration(statement)) add(statement.name.text, "enum", statement, hasExport(statement));
    else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) add(declaration.name.text, "variable", declaration, hasExport(statement));
      }
    } else if (ts.isExportDeclaration(statement) && statement.exportClause && ts.isNamedExports(statement.exportClause)) {
      for (const item of statement.exportClause.elements) exports.add(item.name.text);
    }
  }
  return { symbols, exports: [...exports] };
}

function parseImports(sourceFile: ts.SourceFile): ImportInfo[] {
  const imports: ImportInfo[] = [];
  const add = (specifier: string, node: ts.Node, type: ImportInfo["type"]) => {
    const line = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
    imports.push({ specifier, line, type });
  };
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) add(node.moduleSpecifier.text, node, "static");
    } else if (ts.isCallExpression(node) && node.arguments[0] && ts.isStringLiteral(node.arguments[0])) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) add(node.arguments[0].text, node, "dynamic");
      else if (ts.isIdentifier(node.expression) && node.expression.text === "require") add(node.arguments[0].text, node, "static");
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return imports;
}

function detectLanguage(path: string): (typeof SUPPORTED)[string] | undefined {
  const extension = path.split(".").at(-1)?.toLowerCase() ?? "";
  return SUPPORTED[extension];
}

function parseFile(input: SourceInput): AnalyzedFile | undefined {
  const path = normalizePath(input.path);
  if (!path || shouldIgnore(path) || input.content.includes("\0")) return undefined;
  const extension = path.split(".").at(-1)?.toLowerCase() ?? "";
  const format = detectLanguage(path);
  if (!format) return undefined;
  const name = path.split("/").at(-1) ?? path;
  const directory = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : ".";
  const lines = input.content.length === 0 ? 0 : input.content.split(/\r\n|\n|\r/).length;
  const base: AnalyzedFile = {
    path,
    name,
    directory,
    extension,
    language: format.language,
    kind: format.kind,
    lines,
    bytes: new TextEncoder().encode(input.content).length,
    imports: [],
    exports: [],
    symbols: [],
    fullyAnalyzed: format.parse,
    warnings: [],
  };
  if (!format.parse) return base;
  const scriptKind = extension === "tsx" ? ts.ScriptKind.TSX : extension === "jsx" ? ts.ScriptKind.JSX : ts.ScriptKind.TS;
  try {
    const sourceFile = ts.createSourceFile(path, input.content, ts.ScriptTarget.Latest, true, scriptKind);
    base.imports = parseImports(sourceFile);
    const parsed = parseSymbols(sourceFile);
    base.symbols = parsed.symbols;
    base.exports = parsed.exports;
    if (sourceFile.parseDiagnostics.length) {
      base.warnings.push(`${sourceFile.parseDiagnostics.length} syntax warning${sourceFile.parseDiagnostics.length === 1 ? "" : "s"}`);
    }
  } catch {
    base.warnings.push("This file could not be parsed; basic metadata is still available.");
  }
  return base;
}

function aliasTargets(inputs: SourceInput[]): Array<{ pattern: string; targets: string[] }> {
  const configInput = inputs.find((file) => normalizePath(file.path).endsWith("tsconfig.json"));
  if (!configInput) return [{ pattern: "@/*", targets: ["src/*"] }];
  try {
    const raw = JSON.parse(configInput.content) as { compilerOptions?: { paths?: Record<string, string[]>; baseUrl?: string } };
    const paths = raw.compilerOptions?.paths ?? {};
    const base = raw.compilerOptions?.baseUrl ?? "";
    const mappings = Object.entries(paths).map(([pattern, targets]) => ({
      pattern,
      targets: targets.map((target) => normalizePath(`${base}/${target}`)),
    }));
    if (!mappings.some((item) => item.pattern === "@/*")) mappings.push({ pattern: "@/*", targets: ["src/*"] });
    return mappings;
  } catch {
    return [{ pattern: "@/*", targets: ["src/*"] }];
  }
}

function moduleCandidates(path: string): string[] {
  const clean = normalizePath(path);
  if (/\.[a-z0-9]+$/i.test(clean)) return [clean, ...EXTENSIONS.map((extension) => `${clean}${extension}`)];
  return [...EXTENSIONS.map((extension) => `${clean}${extension}`), `${clean}/index.ts`, `${clean}/index.tsx`, `${clean}/index.js`, `${clean}/index.jsx`];
}

function resolveInternal(specifier: string, from: string, paths: Set<string>, aliases: Array<{ pattern: string; targets: string[] }>): string | undefined {
  const bases: string[] = [];
  if (specifier.startsWith(".")) {
    const directory = from.includes("/") ? from.slice(0, from.lastIndexOf("/")) : "";
    bases.push(normalizePath(`${directory}/${specifier}`));
  } else {
    for (const alias of aliases) {
      const star = alias.pattern.indexOf("*");
      const prefix = star < 0 ? alias.pattern : alias.pattern.slice(0, star);
      const suffix = star < 0 ? "" : alias.pattern.slice(star + 1);
      if (specifier.startsWith(prefix) && specifier.endsWith(suffix)) {
        const middle = specifier.slice(prefix.length, specifier.length - suffix.length || undefined);
        for (const target of alias.targets) bases.push(normalizePath(target.replace("*", middle)));
      }
    }
  }
  for (const base of bases) for (const candidate of moduleCandidates(base)) if (paths.has(candidate)) return candidate;
  return undefined;
}

export function buildDependencyEdges(files: AnalyzedFile[], inputs: SourceInput[]): DependencyEdge[] {
  const paths = new Set(files.map((file) => file.path));
  const aliases = aliasTargets(inputs);
  const edges: DependencyEdge[] = [];
  for (const file of files) {
    for (const imported of file.imports) {
      const internal = resolveInternal(imported.specifier, file.path, paths, aliases);
      if (internal) edges.push({ source: file.path, target: internal, specifier: imported.specifier, line: imported.line, kind: "internal" });
      else if (!imported.specifier.startsWith(".") && !imported.specifier.startsWith("/")) {
        edges.push({ source: file.path, target: imported.specifier, specifier: imported.specifier, line: imported.line, kind: "external" });
      } else {
        edges.push({ source: file.path, target: imported.specifier, specifier: imported.specifier, line: imported.line, kind: "unresolved" });
      }
    }
  }
  return edges;
}

export function findCircularGroups(files: string[], edges: DependencyEdge[]): string[][] {
  const adjacency = new Map<string, string[]>();
  for (const path of files) adjacency.set(path, []);
  for (const edge of edges) if (edge.kind === "internal") adjacency.get(edge.source)?.push(edge.target);
  let index = 0;
  const indexes = new Map<string, number>();
  const lowLinks = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const groups: string[][] = [];
  const visit = (node: string) => {
    indexes.set(node, index);
    lowLinks.set(node, index);
    index += 1;
    stack.push(node);
    onStack.add(node);
    for (const next of adjacency.get(node) ?? []) {
      if (!indexes.has(next)) {
        visit(next);
        lowLinks.set(node, Math.min(lowLinks.get(node) ?? 0, lowLinks.get(next) ?? 0));
      } else if (onStack.has(next)) lowLinks.set(node, Math.min(lowLinks.get(node) ?? 0, indexes.get(next) ?? 0));
    }
    if (lowLinks.get(node) === indexes.get(node)) {
      const group: string[] = [];
      let member: string | undefined;
      do {
        member = stack.pop();
        if (member) {
          onStack.delete(member);
          group.push(member);
        }
      } while (member && member !== node);
      const selfCycle = (adjacency.get(node) ?? []).includes(node);
      if (group.length > 1 || selfCycle) groups.push(group.sort());
    }
  };
  for (const file of files) if (!indexes.has(file)) visit(file);
  return groups;
}

export function reverseImpact(file: string, edges: DependencyEdge[], maxDepth = Infinity): Array<{ path: string; depth: number }> {
  const reverse = new Map<string, string[]>();
  for (const edge of edges) if (edge.kind === "internal") reverse.set(edge.target, [...(reverse.get(edge.target) ?? []), edge.source]);
  const found: Array<{ path: string; depth: number }> = [];
  const seen = new Set([file]);
  let frontier = [file];
  let depth = 0;
  while (frontier.length && depth < maxDepth) {
    depth += 1;
    const next: string[] = [];
    for (const target of frontier) for (const dependent of reverse.get(target) ?? []) {
      if (seen.has(dependent)) continue;
      seen.add(dependent);
      found.push({ path: dependent, depth });
      next.push(dependent);
    }
    frontier = next;
  }
  return found;
}

export async function analyzeRepository(
  inputs: SourceInput[],
  name: string,
  id: string,
  onProgress?: (progress: AnalysisProgress) => void,
  isCancelled?: () => boolean,
): Promise<RepositoryAnalysis> {
  const eligible = inputs.filter((file) => !shouldIgnore(file.path) && !file.content.includes("\0") && new TextEncoder().encode(file.content).length <= 1_500_000);
  const warnings: string[] = [];
  if (eligible.length < inputs.length) warnings.push(`${inputs.length - eligible.length} files were skipped by ignore, binary, or size rules.`);
  const files: AnalyzedFile[] = [];
  const total = eligible.length;
  onProgress?.({ stage: "Parsing source files", progress: 18, processed: 0, total, detail: "Reading supported source formats" });
  for (let index = 0; index < eligible.length; index += 1) {
    if (isCancelled?.()) throw new Error("Analysis cancelled");
    const input = eligible[index];
    if (!input) continue;
    const parsed = parseFile(input);
    if (parsed) files.push(parsed);
    if (index % 12 === 0 || index === eligible.length - 1) {
      onProgress?.({ stage: "Parsing source files", progress: 18 + Math.round(((index + 1) / Math.max(total, 1)) * 50), processed: index + 1, total, detail: parsed?.path ?? "Scanning files" });
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }
  if (isCancelled?.()) throw new Error("Analysis cancelled");
  onProgress?.({ stage: "Resolving imports", progress: 72, processed: files.length, total: files.length, detail: "Matching relative paths and aliases" });
  const edges = buildDependencyEdges(files, eligible);
  const internalEdges = edges.filter((edge) => edge.kind === "internal");
  const externalPackages = [...new Set(edges.filter((edge) => edge.kind === "external").map((edge) => edge.specifier.split("/").slice(0, edge.specifier.startsWith("@") ? 2 : 1).join("/")))].sort();
  const packageInput = eligible.find((file) => normalizePath(file.path).endsWith("package.json"));
  let packageDependencies: string[] = [];
  if (packageInput) {
    try {
      const manifest = JSON.parse(packageInput.content) as { dependencies?: Record<string, unknown>; devDependencies?: Record<string, unknown> };
      packageDependencies = [...new Set([...Object.keys(manifest.dependencies ?? {}), ...Object.keys(manifest.devDependencies ?? {})])].sort();
    } catch { warnings.push("package.json could not be read for external dependency comparison."); }
  }
  const circularGroups = findCircularGroups(files.map((file) => file.path), edges);
  const incoming = new Map<string, number>();
  const outgoing = new Map<string, number>();
  for (const edge of internalEdges) {
    outgoing.set(edge.source, (outgoing.get(edge.source) ?? 0) + 1);
    incoming.set(edge.target, (incoming.get(edge.target) ?? 0) + 1);
  }
  const issues: AnalysisIssue[] = [];
  for (const [groupIndex, group] of circularGroups.entries()) for (const path of group) {
    issues.push({ id: `cycle-${groupIndex}-${path}`, category: "circular", severity: "high", file: path, title: "Circular dependency", explanation: "This file belongs to a strongly connected import group.", evidence: group.join(" ↔ ") });
  }
  for (const file of files) {
    const inCount = incoming.get(file.path) ?? 0;
    const outCount = outgoing.get(file.path) ?? 0;
    if (file.lines >= 500) issues.push({ id: `large-${file.path}`, category: "large", severity: "medium", file: file.path, title: "Large source file", explanation: "Large files can be harder to navigate and maintain.", evidence: `${file.lines} lines (default threshold: 500)` });
    if (inCount + outCount >= 12) issues.push({ id: `coupling-${file.path}`, category: "coupling", severity: "medium", file: file.path, title: "Highly connected module", explanation: "This module has many direct relationships and may be costly to change.", evidence: `${inCount} dependents · ${outCount} dependencies` });
    if (inCount === 0 && outCount === 0 && !/(^|\/)(index|main|app|vite|next|eslint|prettier)\.[^.]+$/i.test(file.path)) issues.push({ id: `isolated-${file.path}`, category: "isolated", severity: "low", file: file.path, title: "No detected connections", explanation: "No static imports to or from this file were found; dynamic or framework-driven usage may be missed.", evidence: `${file.language} · ${file.lines} lines` });
    for (const edge of edges.filter((item) => item.source === file.path && item.kind === "unresolved")) issues.push({ id: `unresolved-${file.path}-${edge.line}`, category: "unresolved", severity: "medium", file: file.path, title: "Unresolved relative import", explanation: "The import target was not found among the scanned files.", evidence: `${edge.specifier} · line ${edge.line}` });
  }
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
  const mostConnected = files.map((file) => {
    const inc = incoming.get(file.path) ?? 0;
    const out = outgoing.get(file.path) ?? 0;
    return { path: file.path, incoming: inc, outgoing: out, total: inc + out };
  }).sort((a, b) => b.total - a.total).slice(0, 8);
  onProgress?.({ stage: "Building dependency graph", progress: 88, processed: internalEdges.length, total: edges.length, detail: `${internalEdges.length} internal relationships resolved` });
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  onProgress?.({ stage: "Preparing workspace", progress: 100, processed: files.length, total: files.length, detail: "Analysis complete" });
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
    warnings,
    metrics: {
      totalFiles: files.length,
      sourceFiles: files.filter((file) => file.fullyAnalyzed).length,
      lines: files.reduce((sum, file) => sum + file.lines, 0),
      internalDependencies: internalEdges.length,
      externalDependencies: externalPackages.length,
      unresolvedImports: edges.filter((edge) => edge.kind === "unresolved").length,
      functions: files.reduce((sum, file) => sum + file.symbols.filter((symbol) => symbol.kind === "function").length, 0),
      classes: files.reduce((sum, file) => sum + file.symbols.filter((symbol) => symbol.kind === "class").length, 0),
      languages: [...languageMap.entries()].map(([language, value]) => ({ language, ...value })).sort((a, b) => b.files - a.files),
      largestFiles: files.map((file) => ({ path: file.path, lines: file.lines })).sort((a, b) => b.lines - a.lines).slice(0, 6),
      mostConnected,
      folders: [...folders.entries()].map(([path, count]) => ({ path, files: count })).sort((a, b) => b.files - a.files),
    },
  };
}

export function dependencyPath(from: string, to: string, edges: DependencyEdge[]): string[] {
  const adjacency = new Map<string, string[]>();
  for (const edge of edges) if (edge.kind === "internal") adjacency.set(edge.source, [...(adjacency.get(edge.source) ?? []), edge.target]);
  const queue: Array<{ path: string; chain: string[] }> = [{ path: from, chain: [from] }];
  const seen = new Set([from]);
  while (queue.length) {
    const current = queue.shift();
    if (!current) break;
    if (current.path === to) return current.chain;
    for (const next of adjacency.get(current.path) ?? []) if (!seen.has(next)) {
      seen.add(next);
      queue.push({ path: next, chain: [...current.chain, next] });
    }
  }
  return [];
}
