import ts from "typescript";
import { languageIndex } from "./languages";
import { directory, EXTENSIONS, normalizePath } from "./scanner";
import type { SourceInput, AnalyzedFile, DependencyEdge } from "../types/repository";

type Alias = { pattern: string; targets: string[] };
type Config = { base?: string; aliases: Alias[]; extendsPath?: string };

function extractExportPaths(exportsField: unknown, subpath = "."): string[] {
  if (typeof exportsField === "string") return [exportsField];
  if (!exportsField || typeof exportsField !== "object") return [];
  const obj = exportsField as Record<string, unknown>;
  if (subpath in obj) return extractExportPaths(obj[subpath], ".");
  const out: string[] = [];
  for (const key of ["import", "types", "default", "require"]) {
    if (key in obj) out.push(...extractExportPaths(obj[key], "."));
  }
  return out;
}

export function configs(inputs: SourceInput[], warnings: string[]) {
  const configs = new Map<string, Config>();
  const packages = new Set<string>();
  const workspaces = new Map<string, string[]>();
  const workspaceExports = new Map<string, { dir: string; exports: Record<string, unknown> }>();
  let manifest = false;
  for (const input of inputs) {
    const path = normalizePath(input.path),
      dir = directory(path),
      name = path.split("/").at(-1);
    if (name === "package.json") {
      try {
        const data = JSON.parse(input.content) as Record<string, unknown>;
        if (typeof data["name"] === "string") {
          const pkgName = data["name"];
          const entryTargets = [
            ...[data["source"], data["types"], data["module"], data["main"]].filter(
              (x): x is string => typeof x === "string",
            ),
            ...extractExportPaths(data["exports"], "."),
            "src/index",
            "index",
          ];
          workspaces.set(
            pkgName,
            entryTargets
              .map((x) => (dir === "." ? x : dir + "/" + x))
              .concat(dir === "." ? "" : dir + "/"),
          );
          if (data["exports"] && typeof data["exports"] === "object") {
            workspaceExports.set(pkgName, {
              dir: dir === "." ? "" : dir + "/",
              exports: data["exports"] as Record<string, unknown>,
            });
          }
        }
        for (const key of [
          "dependencies",
          "devDependencies",
          "peerDependencies",
          "optionalDependencies",
        ]) {
          const group = data[key];
          if (group && typeof group === "object") {
            for (const p of Object.keys(group)) packages.add(p);
          }
        }
        manifest = true;
      } catch {
        warnings.push(path + " could not be parsed.");
      }
    }
    if (name !== "tsconfig.json" && name !== "jsconfig.json") continue;
    if (name === "jsconfig.json" && configs.has(dir)) continue;
    const result = ts.parseConfigFileTextToJson(path, input.content);
    if (result.error) {
      warnings.push(path + " could not be parsed.");
      continue;
    }
    const options = result.config?.compilerOptions;
    const prefix =
      typeof options?.baseUrl === "string"
        ? dir === "."
          ? options.baseUrl
          : dir + "/" + options.baseUrl
        : dir;
    const aliases: Alias[] = [];
    for (const [pattern, targets] of Object.entries(options?.paths ?? {})) {
      if (Array.isArray(targets))
        aliases.push({
          pattern,
          targets: targets
            .filter((t): t is string => typeof t === "string")
            .map((t) => (prefix === "." ? t : prefix + "/" + t)),
        });
    }
    aliases.sort(
      (a, b) =>
        Number(a.pattern.includes("*")) - Number(b.pattern.includes("*")) ||
        b.pattern.length - a.pattern.length,
    );
    const extendsPath =
      typeof result.config?.extends === "string" && result.config.extends.startsWith(".")
        ? normalizePath((dir === "." ? "" : dir + "/") + result.config.extends)
        : undefined;
    configs.set(dir, {
      aliases,
      ...(typeof options?.baseUrl === "string" ? { base: prefix } : {}),
      ...(extendsPath ? { extendsPath } : {}),
    });
  }

  // Merge relative tsconfig extends chains within scanned files (cycle-safe).
  for (const [, cfg] of configs) {
    const visited = new Set<Config>([cfg]);
    let parentPath = cfg.extendsPath;
    while (parentPath) {
      const parentKey = parentPath.endsWith(".json")
        ? directory(parentPath)
        : directory(parentPath + ".json");
      const parent = configs.get(parentKey);
      if (!parent || visited.has(parent)) break;
      visited.add(parent);
      const existing = new Set(cfg.aliases.map((a) => a.pattern));
      for (const alias of parent.aliases) {
        if (!existing.has(alias.pattern)) cfg.aliases.push(alias);
      }
      if (!cfg.base && parent.base) cfg.base = parent.base;
      parentPath = parent.extendsPath;
    }
    cfg.aliases.sort(
      (a, b) =>
        Number(a.pattern.includes("*")) - Number(b.pattern.includes("*")) ||
        b.pattern.length - a.pattern.length,
    );
  }

  return { configs, packages, manifest, workspaces, workspaceExports };
}

function candidates(raw: string) {
  const parts: string[] = [];
  for (const part of raw.replaceAll("\\", "/").split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (!parts.length) return [];
      parts.pop();
    } else parts.push(part);
  }
  const path = parts.join("/");
  const variants = [path];
  if (/\.[cm]?jsx?$/.test(path))
    variants.push(path.replace(/\.([cm]?)js(x?)$/, ".$1ts$2"), path.replace(/\.js$/, ".tsx"));
  return [
    ...variants,
    ...EXTENSIONS.map((ext) => path + ext),
    ...EXTENSIONS.map((ext) => (path ? path + "/" : "") + "index" + ext),
  ];
}

export const packageName = (s: string) =>
  s
    .split("/")
    .slice(0, s.startsWith("@") ? 2 : 1)
    .join("/");

export function buildDependencyEdges(
  files: AnalyzedFile[],
  inputs: SourceInput[],
  context = configs(inputs, []),
) {
  const paths = new Set(files.map((f) => f.path));
  const lookup = languageIndex(files, inputs);
  const edges: DependencyEdge[] = [];
  for (const file of files) {
    let dir = file.directory;
    while (dir !== "." && !context.configs.has(dir)) dir = directory(dir);
    const config = context.configs.get(dir);
    const seen = new Set<string>();
    const edgeConfidence: DependencyEdge["confidence"] =
      file.analysisMode === "ast"
        ? "ast"
        : file.analysisMode === "structured-parser"
          ? "structured-parser"
          : "heuristic";
    for (const item of file.imports) {
      const { specifier, line } = item;
      const s = specifier.replaceAll("\\", "/").split("?")[0]!;
      const related = lookup(file, s);
      if (related) {
        if (related.length) item.resolvedPath = related[0]!;
        const kind = related.length
          ? "internal"
          : s.startsWith(".") || s.startsWith("crate::") || ["C", "C++"].includes(file.language)
            ? "unresolved"
            : "external";
        for (const target of related.length ? related : [s]) {
          if (!seen.has(target)) {
            seen.add(target);
            edges.push({
              source: file.path,
              target,
              kind,
              specifier,
              line,
              confidence: item.confidence ?? edgeConfidence,
              ...(item.names ? { names: item.names } : {}),
            });
          }
        }
        continue;
      }
      const bases: string[] = [];
      let local = /^(?:\.{1,2}(?:\/|$)|\/|@\/|~\/|#)/.test(s);
      if (s.startsWith(".")) bases.push(file.directory + "/" + s);
      else if (s.startsWith("/")) bases.push(s);
      else {
        for (const { pattern, targets } of config?.aliases ?? []) {
          const [before, after] = pattern.split("*");
          if (
            after === undefined
              ? s !== pattern
              : !s.startsWith(before!) ||
                !s.endsWith(after) ||
                s.length < before!.length + after.length
          )
            continue;
          const middle = s.slice(before!.length, s.length - (after?.length ?? 0));
          bases.push(...targets.map((t) => t.replace("*", () => middle)));
          if (pattern !== "*") local = true;
          break;
        }
        if (!bases.length && s.startsWith("@/")) bases.push(dir + "/src/" + s.slice(2));
        if (config?.base) bases.push(config.base + "/" + s);
        const key = packageName(s),
          workspace = context.workspaces.get(key);
        if (workspace) {
          local = true;
          if (s === key) {
            bases.push(...workspace);
          } else {
            const sub = "./" + s.slice(key.length + 1);
            const expInfo = context.workspaceExports?.get(key);
            if (expInfo) {
              for (const t of extractExportPaths(expInfo.exports, sub)) {
                bases.push(expInfo.dir + t);
              }
            }
            bases.push(
              workspace.at(-1)! + s.slice(key.length + 1),
              workspace.at(-1)! + "src/" + s.slice(key.length + 1),
            );
          }
        }
      }
      const resolved = bases.flatMap(candidates).find((path) => paths.has(path));
      if (resolved) item.resolvedPath = resolved;
      const kind = resolved ? "internal" : local ? "unresolved" : "external";
      const target = resolved ?? specifier;
      const key = kind + ":" + target;
      if (!seen.has(key)) {
        seen.add(key);
        edges.push({
          source: file.path,
          target,
          specifier,
          line,
          kind,
          confidence: item.confidence ?? edgeConfidence,
          ...(item.names ? { names: item.names } : {}),
        });
      }
    }
  }
  return edges;
}
