import type { SourceKind } from "../types/repository";
export const DEFAULT_IGNORES = [
  "node_modules",
  ".git",
  "dist",
  "build",
  "coverage",
  ".next",
  ".venv",
  "__pycache__",
  ".turbo",
  ".cache",
  "vendor",
  "target",
];

const SUPPORTED: Record<string, { language: string; kind: SourceKind; parse: boolean }> = {
  ts: { language: "TypeScript", kind: "ts", parse: true },
  tsx: { language: "TypeScript React", kind: "tsx", parse: true },
  js: { language: "JavaScript", kind: "js", parse: true },
  jsx: { language: "JavaScript React", kind: "jsx", parse: true },
  mts: { language: "TypeScript", kind: "ts", parse: true },
  cts: { language: "TypeScript", kind: "ts", parse: true },
  cc: { language: "C++", kind: "other", parse: false },
  cxx: { language: "C++", kind: "other", parse: false },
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
  cs: { language: "C#", kind: "other", parse: false },
  php: { language: "PHP", kind: "other", parse: false },
  kt: { language: "Kotlin", kind: "other", parse: false },
  kts: { language: "Kotlin", kind: "other", parse: false },
  hh: { language: "C++", kind: "other", parse: false },
  hxx: { language: "C++", kind: "other", parse: false },
  prisma: { language: "Prisma", kind: "other", parse: false },
  mod: { language: "Go module", kind: "other", parse: false },
  html: { language: "HTML", kind: "other", parse: false },
  sql: { language: "SQL", kind: "other", parse: false },
  md: { language: "Markdown", kind: "other", parse: false },
  yaml: { language: "YAML", kind: "other", parse: false },
  yml: { language: "YAML", kind: "other", parse: false },
};

export const EXTENSIONS = [".tsx", ".ts", ".jsx", ".js", ".mts", ".cts", ".mjs", ".cjs", ".json"];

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
  if (
    /^(\.env($|\.)|id_(rsa|dsa|ecdsa|ed25519)|.*\.env($|\.)|.*\.(pem|key|p12|pfx|crt|cer))/.test(
      name,
    )
  )
    return true;
  if (/\.(min\.(m?js|cjs|css)|map|lock)$/.test(name)) return true;
  return false;
}

export function detectLanguage(path: string) {
  const ext = path.toLowerCase().match(/\.([a-z]+)$/)?.[1] ?? "";
  return Object.hasOwn(SUPPORTED, ext) ? SUPPORTED[ext] : undefined;
}
export const directory = (path: string) =>
  path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : ".";
