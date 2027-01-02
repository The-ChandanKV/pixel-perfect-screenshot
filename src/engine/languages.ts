import type {
  AnalyzedFile as File,
  FunctionMetrics,
  SourceInput,
  SymbolInfo,
} from "../types/repository";
import { directory, normalizePath } from "./scanner";

const supported = new Set(["Python", "Java", "Go", "Rust", "C", "C++", "C#", "PHP", "Kotlin"]);

// Strip comments and neutralize string literal contents while keeping line numbers intact.
function stripCommentsPreservingStrings(text: string, lang: string): string {
  const py = lang === "Python";
  const php = lang === "PHP";
  const out: string[] = [];
  let i = 0;
  const n = text.length;
  while (i < n) {
    const ch = text[i]!;
    const next = text[i + 1] ?? "";
    if (!py && ch === "/" && next === "/") {
      while (i < n && text[i] !== "\n") {
        out.push(" ");
        i++;
      }
      continue;
    }
    if (!py && ch === "/" && next === "*") {
      out.push(" ", " ");
      i += 2;
      while (i < n && !(text[i] === "*" && text[i + 1] === "/")) {
        out.push(text[i] === "\n" ? "\n" : " ");
        i++;
      }
      if (i < n) {
        out.push(" ", " ");
        i += 2;
      }
      continue;
    }
    if ((py || php) && ch === "#") {
      while (i < n && text[i] !== "\n") {
        out.push(" ");
        i++;
      }
      continue;
    }
    // Python/Kotlin triple-quoted strings
    if (
      (py || lang === "Kotlin" || lang === "Java") &&
      ((ch === '"' && text.slice(i, i + 3) === '"""') ||
        (py && ch === "'" && text.slice(i, i + 3) === "'''"))
    ) {
      const q = text.slice(i, i + 3);
      out.push(q);
      i += 3;
      while (i < n && text.slice(i, i + 3) !== q) {
        if (text[i] === "\\") {
          out.push(" ", text[i + 1] === "\n" ? "\n" : " ");
          i += 2;
          continue;
        }
        out.push(text[i] === "\n" ? "\n" : " ");
        i++;
      }
      if (i < n) {
        out.push(q);
        i += 3;
      }
      continue;
    }
    // Go raw strings
    if (lang === "Go" && ch === "`") {
      out.push("`");
      i++;
      while (i < n && text[i] !== "`") {
        out.push(text[i] === "\n" ? "\n" : " ");
        i++;
      }
      if (i < n) {
        out.push("`");
        i++;
      }
      continue;
    }
    // Rust raw strings r#"..."#
    if (lang === "Rust" && ch === "r" && (next === '"' || next === "#")) {
      let hashes = 0;
      let j = i + 1;
      while (j < n && text[j] === "#") {
        hashes++;
        j++;
      }
      if (text[j] === '"') {
        out.push(text.slice(i, j + 1));
        i = j + 1;
        const end = '"' + "#".repeat(hashes);
        while (i < n && text.slice(i, i + end.length) !== end) {
          out.push(text[i] === "\n" ? "\n" : " ");
          i++;
        }
        if (i < n) {
          out.push(end);
          i += end.length;
        }
        continue;
      }
    }
    out.push(ch);
    i++;
  }
  return out.join("");
}

function stripQuoted(line: string): string {
  return line
    .replace(/"(?:\\.|[^"\\])*"/g, '""')
    .replace(/'(?:\\.|[^'\\])*'/g, "''")
    .replace(/`[^`]*`/g, "``");
}

function expandRustUseTree(prefix: string, body: string): { specifier: string; alias?: string }[] {
  const results: { specifier: string; alias?: string }[] = [];
  let depth = 0;
  let start = 0;
  const parts: string[] = [];
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]!;
    if (ch === "{") depth++;
    else if (ch === "}") depth--;
    else if (ch === "," && depth === 0) {
      parts.push(body.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(body.slice(start).trim());
  for (const part of parts) {
    if (!part) continue;
    const braceIdx = part.indexOf("{");
    if (braceIdx !== -1 && part.endsWith("}")) {
      const subPrefix = part.slice(0, braceIdx).trim().replace(/::$/, "");
      const inner = part.slice(braceIdx + 1, -1);
      const next = [prefix, subPrefix].filter(Boolean).join("::");
      results.push(...expandRustUseTree(next, inner));
      continue;
    }
    const [rawTarget, rawAlias] = part.split(/\s+as\s+/);
    const target = (rawTarget ?? "").trim();
    if (!target) continue;
    const specifier =
      target === "self" ? prefix : [prefix, target].filter(Boolean).join("::").replace(/::\*$/, "");
    if (specifier) {
      results.push({
        specifier,
        ...(rawAlias?.trim() ? { alias: rawAlias.trim() } : {}),
      });
    }
  }
  return results;
}

function expandPhpUseGroup(prefix: string, body: string): { specifier: string; alias?: string }[] {
  const base = prefix.replaceAll("\\", ".").replace(/^\.+|\.+$/g, "");
  return body
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean)
    .map((part) => {
      const [rawTarget, rawAlias] = part.split(/\s+as\s+/i);
      const target = (rawTarget ?? "").trim().replaceAll("\\", ".");
      const specifier = [base, target].filter(Boolean).join(".");
      return { specifier, ...(rawAlias?.trim() ? { alias: rawAlias.trim() } : {}) };
    });
}

const CALL_KEYWORDS = new Set([
  "if",
  "elif",
  "else",
  "for",
  "while",
  "switch",
  "match",
  "when",
  "select",
  "catch",
  "except",
  "return",
  "import",
  "from",
  "sizeof",
  "typeof",
  "alignof",
  "new",
  "delete",
  "throw",
  "try",
  "with",
  "yield",
  "await",
  "defer",
  "go",
  "range",
  "func",
  "fn",
  "def",
  "function",
  "fun",
  "class",
  "struct",
  "enum",
  "trait",
  "interface",
  "package",
  "namespace",
  "using",
  "use",
  "mod",
  "pub",
  "super",
  "self",
  "this",
  "print",
  "println",
  "len",
  "make",
  "append",
  "cap",
  "copy",
]);

function symbolKindForKeyword(kw: string): SymbolInfo["kind"] {
  if (kw === "interface") return "interface";
  if (kw === "enum") return "enum";
  if (kw === "struct") return "struct";
  if (kw === "trait") return "trait";
  if (kw === "type") return "type";
  return "class";
}

export function parseOther(f: File, text: string) {
  if (!supported.has(f.language)) return;
  f.fullyAnalyzed = true;
  f.analysisMode = "structured-parser";
  const lang = f.language;
  const py = lang === "Python";
  const go = lang === "Go";
  const rust = lang === "Rust";
  const php = lang === "PHP";
  const cLike = lang === "C" || lang === "C++";
  const funcs: FunctionMetrics[] = (f.functions = [
    { name: "<module>", cost: 1, calls: [], callDetails: [], line: 1 },
  ]);
  let current = funcs[0]!;
  let depth = 0;
  let outer = 0;
  let indent = 0;
  let goImportBlock = false;
  let pyAllEntries: string[] | undefined;

  // Read multiline statements cleanly without losing original line numbers.
  const commentFree = stripCommentsPreservingStrings(text, lang);
  const rawLines = commentFree.split(/\r?\n/);

  const addImport = (
    specifier: string | undefined,
    line: number,
    alias?: string,
    names?: string[],
    type: "static" | "type" | "re-export" = "static",
  ) => {
    const clean = specifier?.trim();
    if (!clean) return;
    f.imports.push({
      specifier: clean,
      line,
      type,
      confidence: "structured-parser",
      ...(alias ? { alias } : {}),
      ...(names?.length ? { names } : {}),
    });
  };

  // Multi-line import accumulation buffers
  let pendingPyFrom: { base: string; line: number; body: string } | undefined;
  let pendingRustUse: { line: number; body: string; isPub: boolean } | undefined;
  let pendingPhpUse: { line: number; body: string } | undefined;

  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i]!;
    const s = raw.trim();
    const line = i + 1;
    if (!s) continue;

    // 1. Handle ongoing multi-line import blocks
    if (pendingPyFrom) {
      pendingPyFrom.body += " " + s;
      if (s.includes(")")) {
        const body = pendingPyFrom.body.replace(/[()]/g, "");
        const base = pendingPyFrom.base;
        for (const part of body.split(",")) {
          const item = part.trim();
          if (!item || item === "*") continue;
          const [rawName, rawAlias] = item.split(/\s+as\s+/);
          const name = rawName?.trim();
          if (name) {
            addImport(
              base + (base.endsWith(".") ? "" : ".") + name,
              pendingPyFrom.line,
              rawAlias?.trim(),
              [name],
            );
          }
        }
        pendingPyFrom = undefined;
      }
      continue;
    }

    if (pendingRustUse) {
      pendingRustUse.body += " " + s;
      if (s.includes(";")) {
        const stmt = pendingRustUse.body.replace(/;.*$/, "").trim();
        const expanded = expandRustUseTree("", stmt);
        for (const item of expanded) {
          addImport(
            item.specifier,
            pendingRustUse.line,
            item.alias,
            undefined,
            pendingRustUse.isPub ? "re-export" : "static",
          );
        }
        pendingRustUse = undefined;
      }
      continue;
    }

    if (pendingPhpUse) {
      pendingPhpUse.body += " " + s;
      if (s.includes(";")) {
        const stmt = pendingPhpUse.body.replace(/;.*$/, "").trim();
        const g = stmt.match(/^([\w\\]+)\\\{([\s\S]*)\}$/);
        if (g) {
          for (const item of expandPhpUseGroup(g[1]!, g[2]!)) {
            addImport(item.specifier, pendingPhpUse.line, item.alias);
          }
        }
        pendingPhpUse = undefined;
      }
      continue;
    }

    // 2. Namespace / package declarations
    const ns = s.match(/^(?:package|namespace)\s+([\w.\\]+)/)?.[1];
    if (ns && !s.endsWith("(")) f.namespace = ns.replaceAll("\\", ".");

    // 3. Language-specific import extraction
    if (py) {
      const allMatch = s.match(/^__all__\s*=\s*\[([^\]]*)\]/);
      if (allMatch) {
        pyAllEntries = Array.from(allMatch[1]!.matchAll(/["'](\w+)["']/g), (m) => m[1]!);
      }
      const fromOpen = s.match(/^from\s+([.\w]+)\s+import\s*\(([^)]*)$/);
      if (fromOpen) {
        pendingPyFrom = { base: fromOpen[1]!, line, body: fromOpen[2]! };
        continue;
      }
      const from = s.match(/^from\s+([.\w]+)\s+import\s+(.+)/);
      if (from) {
        const base = from[1]!;
        const list = from[2]!.replace(/[()]/g, "");
        for (const part of list.split(",")) {
          const item = part.trim();
          if (!item) continue;
          const [rawName, rawAlias] = item.split(/\s+as\s+/);
          const name = rawName?.trim().match(/^(\w+|\*)/)?.[1];
          if (name === "*") addImport(base, line);
          else if (name) {
            addImport(base + (base.endsWith(".") ? "" : ".") + name, line, rawAlias?.trim(), [
              name,
            ]);
          }
        }
      } else if (s.startsWith("import ")) {
        for (const spec of s.slice(7).split(",")) {
          const [rawTarget, rawAlias] = spec.trim().split(/\s+as\s+/);
          addImport(rawTarget?.split(/\s+/)[0], line, rawAlias?.trim());
        }
      }
    } else if (go) {
      if (/^import\s*\(\s*$/.test(s)) {
        goImportBlock = true;
        continue;
      }
      if (/^import\s*\(/.test(s) && s.includes(")")) {
        for (const m of s.matchAll(/(?:(\w+|\.|_)\s+)?["`]([^"`]+)["`]/g)) {
          addImport(m[2], line, m[1] && m[1] !== "_" && m[1] !== "." ? m[1] : undefined);
        }
        continue;
      }
      if (goImportBlock) {
        if (s.startsWith(")")) {
          goImportBlock = false;
          continue;
        }
        const m = s.match(/^(?:(\w+|\.|_)\s+)?["`]([^"`]+)["`]/);
        if (m) addImport(m[2], line, m[1] && m[1] !== "_" && m[1] !== "." ? m[1] : undefined);
        continue;
      }
      if (s.startsWith("import ")) {
        const m = s.match(/^import\s+(?:(\w+|\.|_)\s+)?["`]([^"`]+)["`]/);
        if (m) addImport(m[2], line, m[1] && m[1] !== "_" && m[1] !== "." ? m[1] : undefined);
      }
    } else if (rust) {
      const useMatch = s.match(/^(pub(?:\([^)]*\))?\s+)?use\s+([\s\S]+)$/);
      if (useMatch) {
        const isPub = Boolean(useMatch[1]);
        const rest = useMatch[2]!;
        if (rest.includes("{") && !rest.includes(";")) {
          pendingRustUse = { line, body: rest, isPub };
          continue;
        }
        const stmt = rest.replace(/;.*$/, "").trim();
        for (const item of expandRustUseTree("", stmt)) {
          addImport(item.specifier, line, item.alias, undefined, isPub ? "re-export" : "static");
        }
      } else {
        const modMatch = s.match(/^(?:pub(?:\([^)]*\))?\s+)?mod\s+(\w+)\s*;/);
        if (modMatch) addImport(modMatch[1], line);
      }
    } else if (cLike) {
      const inc = s.match(/^#\s*include\s*"([^"]+)"/);
      if (inc) addImport(inc[1], line);
    } else if (php) {
      const groupOpen = s.match(/^use\s+(?:function\s+|const\s+)?([\w\\]+)\\\{([^}]*)$/);
      if (groupOpen) {
        pendingPhpUse = { line, body: groupOpen[1] + "\\{" + groupOpen[2] };
        continue;
      }
      const group = s.match(/^use\s+(?:function\s+|const\s+)?([\w\\]+)\\\{([^}]+)\}\s*;/);
      if (group) {
        for (const item of expandPhpUseGroup(group[1]!, group[2]!)) {
          addImport(item.specifier, line, item.alias);
        }
      } else {
        const useStmt = s.match(/^use\s+(?:function\s+|const\s+)?([\w\\]+)(?:\s+as\s+(\w+))?\s*;/i);
        if (useStmt)
          addImport(useStmt[1]!.replaceAll("\\", ".").replace(/^\./, ""), line, useStmt[2]);
        const req = s.match(/^(?:include|require)(?:_once)?\s*\(?\s*['"]([^'"]+)['"]/i);
        if (req) addImport(req[1], line);
      }
    } else if (lang === "Java" || lang === "Kotlin" || lang === "C#") {
      const m = s.match(
        /^(?:import|using)\s+(?:static\s+)?(?:(\w+)\s*=\s*)?([\w.*]+)(?:\s+as\s+(\w+))?/,
      );
      if (m) {
        const isGlobalUsing = lang === "C#" && s.startsWith("global using ");
        if (!isGlobalUsing) addImport(m[2]!.replace(/^\./, ""), line, m[3] ?? m[1]);
      } else if (lang === "C#") {
        const g = s.match(/^global\s+using\s+(?:static\s+)?(?:(\w+)\s*=\s*)?([\w.*]+)/);
        if (g) addImport(g[2]!.replace(/^\./, ""), line, g[1]);
      }
    }

    // 4. Symbol, complexity & call graph extraction on string-stripped code
    const code = stripQuoted(s);
    const klassMatch =
      code.match(/\b(class|interface|struct|enum|trait|object|record)\s+(\w+)/) ??
      (go ? code.match(/^type\s+(\w+)\s+(struct|interface)\b/) : null);
    let klass: string | undefined;
    let klassKind: SymbolInfo["kind"] = "class";
    if (klassMatch) {
      if (go && code.startsWith("type ")) {
        klass = klassMatch[1];
        klassKind = symbolKindForKeyword(klassMatch[2]!);
      } else {
        klassKind = symbolKindForKeyword(klassMatch[1]!);
        klass = klassMatch[2];
      }
    }
    const fnMatch =
      code.match(
        /\b(?:async\s+)?(?:def|func|fn|function|fun)\s+(?:\([^)]*\)\s*)?&?(\w+)\s*(?:<[^>]*>)?\s*\(/,
      ) ??
      (!py &&
      !go &&
      !rust &&
      !/^(?:if|while|switch|return|throw|for|else|new|catch|using|package|import)\b/.test(code)
        ? code.match(
            /^[\w~:<>,[\]?*&\s]+\s+(\w+)\s*\([^;{}]*\)\s*(?:const\s*)?(?:throws\s+[\w., ]+)?(?:\{|$|=>)/,
          )
        : null);
    const fn = fnMatch?.[1];
    const spaces = raw.length - raw.trimStart().length;
    if (py && spaces <= indent && !s.startsWith("@")) current = funcs[0]!;

    const isExported = (name: string) => {
      if (py) return pyAllEntries ? pyAllEntries.includes(name) : !name.startsWith("_");
      if (go) return /^[A-Z]/.test(name);
      if (rust) return /\bpub(?:\([^)]*\))?\s+/.test(code);
      if (lang === "Java" || lang === "C#" || lang === "PHP")
        return (
          /\bpublic\b/.test(code) ||
          (!/\b(?:private|protected|internal)\b/.test(code) && !name.startsWith("_"))
        );
      if (lang === "Kotlin") return !/\b(?:private|protected|internal)\b/.test(code);
      return !name.startsWith("_");
    };

    const name = fn || klass;
    if (name && !CALL_KEYWORDS.has(name)) {
      const exp = isExported(name);
      f.symbols.push({
        name,
        line,
        kind: fn ? "function" : klassKind,
        exported: exp,
      });
      if (exp) {
        if (!f.exports.includes(name)) f.exports.push(name);
        f.exportLines[name] = line;
      }
    }
    if (fn && !CALL_KEYWORDS.has(fn)) {
      current = {
        name: fn,
        line,
        cost: 1,
        calls: [],
        callDetails: [],
        exported: isExported(fn),
      };
      funcs.push(current);
      outer = depth;
      indent = spaces;
    }

    // Cyclomatic complexity branches tailored to language syntax
    const branches = code.match(
      py
        ? /\b(?:if|elif|for|while|except|and|or)\b|\bcase\s+[^:]+:/g
        : rust
          ? /\b(?:if|else\s+if|for|while|loop|match)\b|=>|&&|\|\|/g
          : go
            ? /\b(?:if|for|case|select)\b|&&|\|\|/g
            : lang === "Kotlin"
              ? /\b(?:if|for|while|when|catch)\b|&&|\|\||\?:/g
              : /\b(?:if|for|while|case|catch)\b|&&|\|\||\?(?![.?:])/g,
    );
    current.cost += branches?.length ?? 0;

    // Qualified and unqualified calls
    for (const match of code.matchAll(/(?:([a-zA-Z_]\w*)(?:\.|::|->))?([a-zA-Z_]\w*)\s*\(/g)) {
      const qualifier = match[1];
      const callee = match[2]!;
      if (callee === fn || CALL_KEYWORDS.has(callee) || current.calls.length >= 500) continue;
      if (!current.calls.includes(callee)) current.calls.push(callee);
      if (current.callDetails && current.callDetails.length < 250) {
        current.callDetails.push({
          name: callee,
          line,
          ...(qualifier ? { qualifier } : {}),
        });
      }
    }

    depth += (code.match(/\{/g) ?? []).length - (code.match(/\}/g) ?? []).length;
    if (!py && depth <= outer && code.includes("}")) current = funcs[0]!;
  }

  // Finalize Python __all__ filter if declared after symbols
  if (py && pyAllEntries) {
    const allowed = new Set(pyAllEntries);
    f.exports = f.exports.filter((e) => allowed.has(e));
    for (const s of f.symbols) s.exported = allowed.has(s.name);
  }

  f.complexity = funcs.reduce((n, fn) => Math.max(n, fn.cost), 1);
}

export function languageIndex(files: File[], inputs: SourceInput[]) {
  const names = new Map<string, string[]>();
  const paths = new Set(files.map((f) => f.path));
  const add = (key: string, path: string) => {
    const v = names.get(key) ?? [];
    if (!v.includes(path) && v.length < 100) v.push(path);
    names.set(key, v);
  };

  // Go module roots
  const goMods = inputs
    .filter((f) => /(^|\/)go\.mod$/.test(f.path))
    .map((f) => ({
      dir: directory(normalizePath(f.path)) === "." ? "" : directory(normalizePath(f.path)) + "/",
      name: f.content.match(/^module\s+(\S+)/m)?.[1],
    }));

  // PHP PSR-4 composer.json autoload roots
  const psr4: { prefix: string; dir: string }[] = [];
  for (const input of inputs) {
    if (!/(^|\/)composer\.json$/.test(input.path)) continue;
    try {
      const data = JSON.parse(input.content) as {
        autoload?: { "psr-4"?: Record<string, string | string[]> };
        "autoload-dev"?: { "psr-4"?: Record<string, string | string[]> };
      };
      const baseDir = directory(normalizePath(input.path));
      for (const map of [data.autoload?.["psr-4"], data["autoload-dev"]?.["psr-4"]]) {
        if (!map || typeof map !== "object") continue;
        for (const [nsPrefix, target] of Object.entries(map)) {
          const targets = Array.isArray(target) ? target : [target];
          for (const t of targets) {
            if (typeof t !== "string") continue;
            psr4.push({
              prefix: nsPrefix.replaceAll("\\", ".").replace(/\.$/, ""),
              dir: normalizePath((baseDir === "." ? "" : baseDir + "/") + t),
            });
          }
        }
      }
    } catch {
      continue;
    }
  }

  for (const f of files) {
    if (!supported.has(f.language)) continue;
    if (f.namespace) {
      add(f.language + ":" + f.namespace, f.path);
      for (const s of f.symbols) {
        if (["class", "interface", "struct", "enum", "trait"].includes(s.kind)) {
          add(f.language + ":" + f.namespace + "." + s.name, f.path);
        }
      }
    }
    if (f.language === "Go") {
      for (const m of goMods) {
        if (m.name && f.path.startsWith(m.dir)) {
          const relDir = directory(f.path.slice(m.dir.length));
          const pkgPath = relDir === "." ? m.name : m.name + "/" + relDir;
          add("Go:" + pkgPath, f.path);
        }
      }
    }
    if (["C", "C++", "Rust", "Python"].includes(f.language)) add(f.name, f.path);
  }

  return (f: File, s: string): string[] | undefined => {
    if (!supported.has(f.language)) return;
    const matches = (key: string) => names.get(f.language + ":" + key)?.filter((p) => p !== f.path);
    const path = (...variants: string[]) => variants.map(normalizePath).find((v) => paths.has(v));
    const dir = f.directory === "." ? "" : f.directory + "/";
    let hit: string | undefined;

    if (f.language === "Python") {
      const dots = s.match(/^\.+/)?.[0].length ?? 0;
      const parts = s.slice(dots).split(".").filter(Boolean);
      const prefixes = dots ? [dir + "../".repeat(dots - 1)] : ["", "src/", "app/", dir];
      // Also support monorepo package roots (e.g. packages/<pkg>/src/)
      if (!dots && f.path.includes("/")) {
        const segs = f.path.split("/");
        for (let k = 1; k < segs.length - 1; k++) {
          const p = segs.slice(0, k).join("/") + "/";
          prefixes.push(p, p + "src/");
        }
      }
      for (let n = 0; n < 2 && !hit && parts.length; n++) {
        const mod = parts.join("/");
        if (mod) {
          for (const prefix of prefixes) {
            hit = path(prefix + mod + ".py", prefix + mod + "/__init__.py");
            if (hit) break;
          }
        }
        parts.pop();
      }
      if (!hit && !dots && !s.includes(".")) {
        const found = path(dir + s + ".py", s + ".py");
        if (found) hit = found;
      }
    } else if (f.language === "Rust") {
      const parts = s.split("::").filter(Boolean);
      let prefix = dir;
      if (parts[0] === "crate") {
        prefix = f.path.includes("src/") ? f.path.split("src/")[0] + "src/" : "";
        parts.shift();
      } else if (parts[0] === "self") {
        parts.shift();
      }
      while (parts[0] === "super") {
        prefix += "../";
        parts.shift();
      }
      while (parts.length && !hit) {
        const base = prefix + parts.join("/");
        hit = path(base + ".rs", base + "/mod.rs");
        parts.pop();
      }
    } else if (f.language === "C" || f.language === "C++") {
      hit =
        path(dir + s, s, "include/" + s, "src/" + s) ??
        (names.get(s)?.length === 1 ? names.get(s)![0] : undefined);
    } else if (f.language === "PHP") {
      if (s.endsWith(".php")) {
        hit = path(dir + s, s);
      } else {
        const key = s.replaceAll("\\", ".").replace(/^\./, "");
        const results = matches(key) ?? matches(key.split(".").slice(0, -1).join("."));
        if (results?.length) return results;
        for (const mapping of psr4) {
          if (key === mapping.prefix || key.startsWith(mapping.prefix + ".")) {
            const rel = key.slice(mapping.prefix.length).replace(/^\./, "").replaceAll(".", "/");
            const candidate = path(mapping.dir + "/" + rel + ".php");
            if (candidate) return [candidate];
          }
        }
        hit = path(key.replaceAll(".", "/") + ".php", "src/" + key.replaceAll(".", "/") + ".php");
      }
    } else {
      const key = s.replace(/\.\*$/, "");
      const results = matches(key) ?? matches(key.split(".").slice(0, -1).join("."));
      if (results?.length) return results;
      const ext = f.extension;
      hit = path(
        key.replaceAll(".", "/") + "." + ext,
        "src/" + key.replaceAll(".", "/") + "." + ext,
        "src/main/" +
          (f.language === "Java" ? "java" : "kotlin") +
          "/" +
          key.replaceAll(".", "/") +
          "." +
          ext,
      );
    }
    return hit ? [hit] : [];
  };
}
