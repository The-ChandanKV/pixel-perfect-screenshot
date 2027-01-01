import type { AnalyzedFile as File, SourceInput } from "../types/repository";
import { normalizePath } from "./scanner";

const supported = new Set(["Python", "Java", "Go", "Rust", "C", "C++", "C#", "PHP", "Kotlin"]);
export function parseOther(f: File, text: string) {
  if (!supported.has(f.language)) return;
  f.fullyAnalyzed = true;
  const py = f.language === "Python",
    go = f.language === "Go",
    rust = f.language === "Rust";
  const funcs = (f.functions = [{ name: "<module>", cost: 1, calls: [] as string[], line: 1 }]);
  let current = funcs[0]!,
    block = false,
    depth = 0,
    outer = 0,
    indent = 0;
  // Import paths are read before stripping string literals. Never load files outside the scan.
  const cleaned = py
    ? text.replace(/("""|''')[\s\S]*?\1/g, (s) => s.replace(/[^\n]/g, " "))
    : text.replace(/\/\*[\s\S]*?\*\//g, (s) => s.replace(/[^\n]/g, " "));
  for (const [i, raw] of cleaned.split(/\r?\n/).entries()) {
    const s = raw.trim(),
      line = i + 1;
    if (!s || s.startsWith("//") || (py && s.startsWith("#"))) continue;
    const dep = (specifier?: string) => {
      if (specifier) f.imports.push({ specifier, line, type: "static" });
    };
    const ns = s.match(/^(?:package|namespace)\s+([\w.\\]+)/)?.[1];
    if (ns) f.namespace = ns.replaceAll("\\", ".");
    if (py) {
      const from = s.match(/^from\s+([.\w]+)\s+import\s+(.+)/);
      if (from) {
        const base = from[1]!;
        for (const part of from[2]!.split(",")) {
          const name = part.trim().match(/^\(?(\w+)/)?.[1];
          dep(name ? base + (base.endsWith(".") ? "" : ".") + name : base);
        }
      } else if (s.startsWith("import "))
        for (const spec of s.slice(7).split(",")) dep(spec.trim().split(/\s/)[0]);
    } else if (go) {
      if (/^import\s*\(/.test(s)) block = true;
      if (block || s.startsWith("import ")) dep(s.match(/"([^"]+)"/)?.[1]);
      if (s.startsWith(")")) block = false;
    } else if (rust) {
      dep(
        s.match(/^(?:pub\s+)?use\s+([\w:]+)/)?.[1]?.replace(/::$/, "") ??
          s.match(/^(?:pub\s+)?mod\s+(\w+)\s*;/)?.[1],
      );
    } else if (f.language === "C" || f.language === "C++")
      dep(s.match(/^#\s*include\s*"([^"]+)"/)?.[1]);
    else {
      dep(
        s
          .match(/^(?:import|using|use)\s+(?:static\s+)?([\w.\\*]+)/)?.[1]
          ?.replaceAll("\\", ".")
          .replace(/^\./, ""),
      );
      if (f.language === "PHP")
        dep(s.match(/^(?:include|require)(?:_once)?\s*\(?\s*['"]([^'"]+)/)?.[1]);
    }
    const code = s.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, "").split(py ? "#" : "//")[0]!;
    const klass =
      code.match(/\b(?:class|interface|struct|enum|trait|object|record)\s+(\w+)/)?.[1] ??
      code.match(/^type\s+(\w+)\s+(?:struct|interface)/)?.[1];
    const fn =
      code.match(
        /\b(?:def|func|fn|function|fun)\s+(?:\([^)]*\)\s*)?&?(\w+)\s*(?:<[^>]*>)?\s*\(/,
      )?.[1] ??
      (!py && !go && !rust && !/^(?:if|while|switch|return|throw|for|else|new)\b/.test(code)
        ? code.match(
            /^[\w~:<>,[\]?*&\s]+\s+(\w+)\s*\([^;{}]*\)\s*(?:const\s*)?(?:throws\s+[\w., ]+)?(?:\{|$|=>)/,
          )?.[1]
        : undefined);
    const spaces = raw.length - raw.trimStart().length;
    if (py && spaces <= indent) current = funcs[0]!;
    const name = fn || klass;
    if (name) {
      f.symbols.push({ name, line, kind: fn ? "function" : "class" });
      if (!name.startsWith("_")) {
        f.exports.push(name);
        f.exportLines[name] = line;
      }
    }
    if (fn) {
      current = { name: fn, line, cost: 1, calls: [] };
      funcs.push(current);
      outer = depth;
      indent = spaces;
    }
    current.cost += (
      code.match(/\b(?:if|elif|for|while|case|catch|except|and|or)\b|&&|\|\|/g) ?? []
    ).length;
    for (const match of code.matchAll(/\b([a-zA-Z_]\w*)\s*\(/g)) {
      const n = match[1]!;
      if (
        n !== fn &&
        !/^(?:if|for|while|switch|catch|return|import)$/.test(n) &&
        current.calls.length < 500 &&
        !current.calls.includes(n)
      )
        current.calls.push(n);
    }
    depth += (code.match(/\{/g) ?? []).length - (code.match(/\}/g) ?? []).length;
    if (!py && depth <= outer && code.includes("}")) current = funcs[0]!;
  }
  f.complexity = funcs.reduce((n, fn) => Math.max(n, fn.cost), 1);
}

export function languageIndex(files: File[], inputs: SourceInput[]) {
  const names = new Map<string, string[]>(),
    paths = new Set(files.map((f) => f.path));
  const add = (key: string, path: string) => {
    const v = names.get(key) ?? [];
    if (v.length < 100) v.push(path);
    names.set(key, v);
  };
  const goMods = inputs
    .filter((f) => /(^|\/)go\.mod$/.test(f.path))
    .map((f) => ({ dir: f.path.slice(0, -6), name: f.content.match(/^module\s+(\S+)/m)?.[1] }));
  for (const f of files) {
    if (!supported.has(f.language)) continue;
    if (f.namespace) {
      add(f.language + ":" + f.namespace, f.path);
      for (const s of f.symbols)
        if (s.kind === "class") add(f.language + ":" + f.namespace + "." + s.name, f.path);
    }
    if (f.language === "Go")
      for (const m of goMods)
        if (m.name && f.path.startsWith(m.dir))
          add("Go:" + m.name + "/" + f.directory.slice(m.dir.length), f.path);
    if (["C", "C++", "Rust", "Python"].includes(f.language)) add(f.name, f.path);
  }
  return (f: File, s: string): string[] | undefined => {
    if (!supported.has(f.language)) return;
    const matches = (key: string) => names.get(f.language + ":" + key)?.filter((p) => p !== f.path);
    const path = (...variants: string[]) => variants.map(normalizePath).find((v) => paths.has(v));
    const dir = f.directory + "/";
    let hit: string | undefined;
    if (f.language === "Python") {
      const dots = s.match(/^\.+/)?.[0].length ?? 0;
      const parts = s.slice(dots).split(".");
      for (let n = 0; n < 2 && !hit && parts.length; n++) {
        const mod = parts.join("/");
        if (mod)
          for (const prefix of dots ? [dir + "../".repeat(dots - 1)] : ["", "src/", dir]) {
            hit = path(prefix + mod + ".py", prefix + mod + "/__init__.py");
            if (hit) break;
          }
        parts.pop();
      }
    } else if (f.language === "Rust") {
      const parts = s.split("::");
      let prefix = dir;
      if (parts[0] === "crate") {
        prefix = f.path.includes("src/") ? f.path.split("src/")[0] + "src/" : "";
        parts.shift();
      } else if (parts[0] === "self") parts.shift();
      while (parts[0] === "super") {
        prefix += "../";
        parts.shift();
      }
      while (parts.length && !hit) {
        const base = prefix + parts.join("/");
        hit = path(base + ".rs", base + "/mod.rs");
        parts.pop();
      }
    } else if (f.language === "C" || f.language === "C++" || s.endsWith(".php")) {
      hit =
        path(dir + s, s, "include/" + s) ??
        (names.get(s)?.length === 1 ? names.get(s)![0] : undefined);
    } else {
      const key = s.replace(/\.\*$/, "");
      const results = matches(key) ?? matches(key.split(".").slice(0, -1).join("."));
      if (results?.length) return results;
      const ext = f.extension;
      hit = path(
        key.replaceAll(".", "/") + "." + ext,
        "src/" + key.replaceAll(".", "/") + "." + ext,
      );
    }
    return hit ? [hit] : [];
  };
}
