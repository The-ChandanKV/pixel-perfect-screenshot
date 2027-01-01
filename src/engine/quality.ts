import type {
  AnalyzedFile,
  SourceInput,
  RepositoryAnalysis as Analysis,
} from "../types/repository";
import { fingerprint } from "./fingerprint";
import { indexEdges } from "./graph";

export type Rules = {
  complexity: number;
  lines: number;
  boundary: string;
  licenses: string;
  entries: string;
};
export const standard: Rules = {
  complexity: 10,
  lines: 500,
  boundary: "",
  licenses: "MIT, ISC, Apache-2.0, BSD-2-Clause, BSD-3-Clause",
  entries: "",
};
export type Endpoint = {
  side: "client" | "handler";
  method: string;
  route: string;
  file: string;
  line: number;
};
export type Table = { name: string; refs: string[]; file: string; line: number };
export type Dependency = {
  name: string;
  requested: string;
  version: string;
  license: string;
  file: string;
};
export type Details = {
  duplicates: string[][];
  blocks: { file: string; line: number; original: string; start: number }[];
  api: Endpoint[];
  tables: Table[];
  packages: Dependency[];
  workspaces: { name: string; file: string; license: string }[];
};
const str = (x: unknown) => (typeof x === "string" ? x : "");
export function collectDetails(files: AnalyzedFile[], inputs: SourceInput[]): Details {
  const result: Details = {
    duplicates: [],
    blocks: [],
    api: [],
    tables: [],
    packages: [],
    workspaces: [],
  };
  // Bound memory for repeated six-line fragments. Fold overlapping hits into one finding.
  const windows = new Map<string, { file: string; line: number }>();
  const copies = new Map<string, string[]>(),
    locks = new Map<string, { version: string; license: string }>(),
    local = new Map<string, { version: string; license: string }>();
  for (const [i, { content }] of inputs.entries()) {
    const f = files[i]!,
      file = f.path;
    if (f.name === "package.json" || f.name === "package-lock.json") {
      try {
        const pkg = JSON.parse(content);
        if (f.name === "package-lock.json") {
          for (const [key, v] of Object.entries(pkg.packages ?? {})) {
            if (!key.startsWith("node_modules/") || !v || typeof v !== "object") continue;
            locks.set(f.directory + "/" + key.slice(13), {
              version: "version" in v ? str(v.version) : "",
              license: "license" in v ? str(v.license) : "",
            });
          }
        } else {
          const name = str(pkg.name),
            license = str(pkg.license);
          result.workspaces.push({ name: name || f.directory, file, license });
          if (name) local.set(name, { version: str(pkg.version), license });
          for (const [name, requested] of Object.entries({
            ...pkg.peerDependencies,
            ...pkg.devDependencies,
            ...pkg.optionalDependencies,
            ...pkg.dependencies,
          })) {
            // Do not retain arbitrary registry URLs or embedded credentials.
            result.packages.push({
              file,
              name,
              requested: /^[\d~^xXv|*<>= .+-]{1,80}$/.test(str(requested))
                ? str(requested)
                : str(requested).startsWith("workspace:")
                  ? "workspace"
                  : "custom",
              version: "",
              license: "",
            });
          }
        }
      } catch {
        continue;
      }
    }
    if (f.fullyAnalyzed) {
      const clean = content
        .replace(/^\s*\/\/.*$/gm, "")
        .replace(/\s+/g, " ")
        .trim();
      if (clean.length >= 30) {
        const id = fingerprint(clean);
        if (!copies.has(id)) copies.set(id, []);
        copies.get(id)!.push(file);
      }
      const fragment: string[] = [];
      let through = 0;
      const fullCopy = (copies.get(fingerprint(clean))?.length ?? 0) > 1;
      for (const [ln, row] of content.split("\n").entries()) {
        if (!fullCopy && windows.size < 100000 && row.length < 1500) {
          fragment.push(row.trim().replace(/\s+/g, " "));
          if (fragment.length > 6) fragment.shift();
          if (fragment.length === 6) {
            const text = fragment.join("\n");
            if (text.length >= 110 && fragment.filter(Boolean).length >= 5) {
              const id = fingerprint(text),
                match = windows.get(id),
                line = ln - 4;
              if (!match) windows.set(id, { file, line });
              else if (match.file !== file || line - match.line >= 6) {
                if (line > through)
                  result.blocks.push({ file, line, original: match.file, start: match.line });
                through = line + 5;
              }
            }
          }
        } else fragment.length = 0;
        if (
          !/fetch|axios|router|app\.|server\.|requests\.|http\.|Mapping|@.*\.(?:get|post|put|delete|patch)/i.test(
            row,
          ) ||
          /^\s*(?:\/\/|#)/.test(row)
        )
          continue;
        const line = ln + 1;
        for (const m of row.matchAll(
          /\b(fetch|axios|requests|http|app|router|server)(?:\.(get|post|delete|put|patch))?\s*\(\s*["'\x60]([^"'\x60]+)["'\x60]/gi,
        )) {
          const side = /^(app|router|server)$/.test(m[1]!) ? "handler" : "client";
          const route = m[3]!
            .replace(/^https?:\/\/[^/]+/, "")
            .split(/[?#]/)[0]!
            .replace(/\$\{[^}]*\}/g, ":id");
          if (!route.startsWith("/") || route.length > 240) continue;
          const method = (
            m[2] ??
            row.slice(m.index).match(/method\s*:\s*['"](\w+)/i)?.[1] ??
            "GET"
          ).toUpperCase();
          result.api.push({ side, method, route, line, file });
        }
        const java = row.match(/@(Get|Post|Put|Delete|Patch)Mapping\(\s*"([^"]+)"/);
        if (java)
          result.api.push({
            side: "handler",
            method: java[1]!.toUpperCase(),
            route: java[2]!,
            line,
            file,
          });
      }
      const route = file.match(/(?:^|\/)app\/(api\/.+)\/route\.[jt]s$/);
      if (route)
        for (const n of f.exports)
          if (/^(GET|POST|PUT|PATCH|DELETE)$/.test(n))
            result.api.push({
              side: "handler",
              method: n,
              route: "/" + route[1],
              file,
              line: f.exportLines[n] ?? 1,
            });
    }
    if (f.extension === "sql" || f.extension === "prisma") {
      const prisma = f.extension === "prisma";
      const pattern = prisma
        ? /\bmodel\s+(\w+)\s*\{([^}]*)\}/gi
        : /\bcreate\s+table\s+(?:if\s+not\s+exists\s+)?["\x60[]?([\w.]+)["\x60\]]?\s*\(([^;]*)\)/gi;
      let last = 0,
        line = 1;
      for (const m of content.matchAll(pattern)) {
        line += content.slice(last, m.index).split("\n").length - 1;
        last = m.index!;
        const refs = Array.from(
          m[2]!.matchAll(
            prisma ? /^\s*\w+\s+(\w+)\??\s+@relation/gm : /\breferences\s+["\x60[]?([\w.]+)/gi,
          ),
          (v) => v[1]!,
        );
        result.tables.push({ name: m[1]!, file, line, refs });
      }
    }
  }
  for (const p of result.packages) {
    const parent = p.file.includes("/") ? p.file.slice(0, -13) : ".";
    const resolved =
      locks.get(parent + "/" + p.name) ?? locks.get("./" + p.name) ?? local.get(p.name);
    if (resolved) Object.assign(p, resolved);
  }
  result.duplicates = [...copies.values()].filter((paths) => paths.length > 1);
  return result;
}
export function entryPoints(a: Analysis, entries = "") {
  const custom = new Set(
    entries
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean),
  );
  const candidates = a.files.filter((f) => f.fullyAnalyzed);
  return candidates
    .filter((f) =>
      custom.size
        ? custom.has(f.path)
        : /(?:^|\/)(?:main|app|index|server|__main__|program|lib)\.\w+$/i.test(f.path) ||
          f.symbols.some((s) => s.name === "main"),
    )
    .map((f) => f.path);
}
export type Finding = {
  file: string;
  category: string;
  message: string;
  line: number;
  points: number;
};
export function evaluate(a: Analysis, rules = standard) {
  const issues: Finding[] = [];
  const flag = (file: string, category: string, message: string, points = 1, line = 1) =>
    issues.push({ file, category, message, points, line });
  const roots = entryPoints(a, rules.entries),
    seen = new Set(roots),
    out = indexEdges(a.edges).outgoing;
  for (const file of seen) for (const next of out.get(file) ?? []) seen.add(next);
  for (const f of a.files) {
    if (f.lines > rules.lines) flag(f.path, "Size", f.lines + " lines exceed " + rules.lines, 2);
    for (const fn of f.functions ?? [])
      if (fn.cost > rules.complexity)
        flag(
          f.path,
          "Complexity",
          fn.name + " has " + fn.cost + " paths. Extract decisions or use guard clauses.",
          3,
          fn.line,
        );
    if (
      roots.length &&
      f.fullyAnalyzed &&
      !seen.has(f.path) &&
      !/(?:\.test\.|\.spec\.|\.config\.|\.d\.ts|[\\/]tests?[\\/])/.test(f.path)
    )
      flag(
        f.path,
        "Unreachable",
        "No static path from selected entry points. Check dynamic loading.",
      );
  }
  for (const i of a.issues)
    if (!["large", "isolated"].includes(i.category))
      flag(
        i.file,
        i.category,
        i.title + " · " + i.recommendation,
        i.severity === "high" ? 4 : i.severity === "medium" ? 2 : 1,
      );
  for (const group of a.detail?.duplicates ?? [])
    for (const path of group.slice(1))
      flag(path, "Duplicate", "Matches " + group[0] + " after whitespace normalization.", 2);
  for (const block of a.detail?.blocks ?? [])
    flag(
      block.file,
      "Duplicate",
      "Repeated block also appears in " + block.original + " at line " + block.start + ".",
      2,
      block.line,
    );
  for (const row of rules.boundary.split("\n")) {
    const [from, to] = row.split("->").map((v) => v.trim());
    if (!from || !to) continue;
    for (const e of a.edges)
      if (e.kind === "internal" && e.source.includes(from) && e.target.includes(to))
        flag(e.source, "Boundary", "Forbidden dependency on " + e.target, 4, e.line);
  }
  for (const p of a.detail?.packages ?? []) {
    if (
      p.license &&
      rules.licenses.trim() &&
      !rules.licenses.split(",").some((l) => l.trim() === p.license)
    )
      flag(p.file, "License", p.name + " · " + p.license + " outside the allowed license list.", 2);
  }
  issues.sort((a, b) => b.points - a.points);
  const debt = issues.reduce((n, i) => n + i.points, 0);
  return {
    roots,
    issues,
    debt,
    score: Math.max(0, 100 - Math.round((debt * 10) / Math.max(1, a.metrics.sourceFiles))),
  };
}

export function coverage(raw: string, a: Analysis) {
  const paths = new Set(a.files.map((f) => f.path)),
    mapped = new Map<string, Map<number, boolean>>();
  let lines: Map<number, boolean> | undefined;
  for (const row of raw.split(/\r?\n/)) {
    if (row.startsWith("SF:")) {
      let p = row.slice(3).replaceAll("\\", "/").replace(/^\.\//, "");
      while (!paths.has(p) && p.includes("/")) p = p.slice(p.indexOf("/") + 1);
      lines = undefined;
      if (paths.has(p)) {
        lines = mapped.get(p) ?? new Map();
        mapped.set(p, lines);
      }
    } else if (row.startsWith("DA:") && lines) {
      const [line, hits] = row.slice(3).split(",").map(Number);
      if (line && hits !== undefined && Number.isFinite(hits))
        lines.set(line, !!lines.get(line) || hits > 0);
    } else if (row === "end_of_record") lines = undefined;
  }
  return [...mapped]
    .filter(([, v]) => v.size)
    .map(([file, v]) => ({
      file,
      total: v.size,
      covered: [...v.values()].filter(Boolean).length,
      miss: [...v].filter(([, ok]) => !ok).map(([line]) => line),
    }));
}
