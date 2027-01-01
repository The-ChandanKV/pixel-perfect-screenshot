import { expect, it, describe } from "vitest";
import {
  analyzeRepository,
  normalizePath,
  shouldIgnore,
  reverseImpact,
  dependencyPath,
  findCircularGroups,
} from "@/engine/analyze";
import { getDemoRepository } from "@/fixtures/demoRepository";
import { architecture, fileGraph, neighbors } from "@/services/graphService";
import { search } from "@/services/searchService";
import { csv, report, mermaid, svg } from "@/services/exportService";
import { scan, validatePath } from "@/services/importService";
import { defaults } from "@/types/settings";
import { zipSync, strToU8 } from "fflate";
const demo = analyzeRepository(getDemoRepository(), "Northstar", "demo");
const entry = (path: string, content: string) => ({ path, content });
describe("storefront regression", () => {
  it("analyzes all files and the intended cycle", async () => {
    const a = await demo;
    expect(a.metrics).toMatchObject({
      totalFiles: 40,
      sourceFiles: 37,
      internalDependencies: 40,
      unresolvedImports: 0,
      externalDependencies: 4,
    });
    expect(a.circularGroups).toEqual([
      ["src/services/authService.ts", "src/services/orderService.ts"],
    ]);
    expect(a.issues.filter((i) => i.category === "circular")).toHaveLength(2);
    expect(
      a.edges.some(
        (e) => e.source.endsWith("legacyFormatter.ts") || e.target.endsWith("legacyFormatter.ts"),
      ),
    ).toBe(false);
    expect(
      a.issues
        .filter((i) => i.category === "isolated")
        .every((i) => i.file.endsWith(".ts") || i.file.endsWith(".tsx")),
    ).toBe(true);
  });
  it("resolves App and traverses reverse edges in the correct direction", async () => {
    const a = await demo;
    const direct = a.edges.filter((e) => e.source === "src/App.tsx").map((e) => e.target);
    expect(direct).toEqual([
      "src/pages/CatalogPage.tsx",
      "src/pages/CartPage.tsx",
      "src/context/StoreContext.tsx",
      "src/components/Navbar.tsx",
    ]);
    const target = "src/components/Navbar.tsx";
    expect(reverseImpact(target, a.edges)).toEqual([
      { path: "src/App.tsx", depth: 1 },
      { path: "src/main.tsx", depth: 2 },
    ]);
    expect(dependencyPath("src/main.tsx", target, a.edges)).toEqual([
      "src/main.tsx",
      "src/App.tsx",
      target,
    ]);
    expect(dependencyPath(target, "src/main.tsx", a.edges)).toEqual([]);
    expect(reverseImpact(target, a.edges, 1)).toHaveLength(1);
  });
  it("generates file, module and layer diagrams", async () => {
    const a = await demo,
      g = fileGraph(a);
    expect(g.wires.filter((e) => e.cycle)).toHaveLength(2);
    expect(neighbors(g, "src/App.tsx", 1).size).toBe(6);
    expect(architecture(a, "layer").items.some((i) => i.label === "Services")).toBe(true);
    expect(architecture(a, "folder").wires.some((e) => e.count! > 1)).toBe(true);
  });
  it("searches metadata and source separately", async () => {
    const a = await demo,
      p = {
        analysis: a,
        id: a.id,
        name: a.name,
        analyzedAt: a.analyzedAt,
        positions: {},
        bookmarks: [],
      };
    expect(search(p, "placeorder")).toContainEqual(
      expect.objectContaining({ kind: "function", line: 4 }),
    );
    expect(search(p, "Studio headphones")).toHaveLength(0);
    expect(search({ ...p, sourceFiles: getDemoRepository() }, "Studio headphones")[0]?.line).toBe(
      2,
    );
  });
  it("exports diagrams, quoted CSV and source-free reports", async () => {
    const a = await demo,
      d = architecture(a, "module");
    expect(csv(a).split("\r\n")).toHaveLength(a.edges.length + 1);
    expect(report(a)).toContain("authService.ts");
    expect(report(a)).not.toContain("Studio headphones");
    expect(mermaid(d)).toContain("-->");
    expect(await svg(d)).toContain("polyline");
  });
});
it("extracts symbols, type imports, reexports, dynamic imports and require", async () => {
  const a = await analyzeRepository(
    [
      entry(
        "a.ts",
        `import type { T } from "./b.js"
export { T as U } from "./b"
export const fn = () => 1, other = function() {}
export default class A {}
export interface C {}
const x = import("./c")
const y = require("@scope/lib/path")`,
      ),
      entry("b.ts", "export type T=number"),
      entry("c/index.jsx", "export default () => <div/>"),
    ],
    "a",
    "a",
  );
  const f = a.files[0]!;
  expect(f.imports.map((i) => i.type)).toEqual(["type", "re-export", "dynamic", "require"]);
  expect(f.exports).toEqual(["U", "fn", "other", "default", "C"]);
  expect(f.symbols.filter((s) => s.kind === "function").map((s) => s.name)).toEqual([
    "fn",
    "other",
  ]);
  expect(a.metrics.functions).toBe(3);
  expect(a.metrics.internalDependencies).toBe(2);
  expect(a.externalPackages).toEqual(["@scope/lib"]);
});
it("selects nearest JSONC config, matches wildcard and exact aliases", async () => {
  const a = await analyzeRepository(
    [
      entry("tsconfig.json", '{"compilerOptions":{"paths":{"foo":["./src/x"]}}}'),
      entry(
        "pkg/tsconfig.json",
        `{ // paths
"compilerOptions":{"baseUrl":".","paths":{"foo":["./lib"],"~/*":["lib/*"]},},}`,
      ),
      entry("pkg/package.json", '{"dependencies":{"foo-more":"*"}}'),
      entry("pkg/lib/index.ts", "export const x=1"),
      entry("pkg/lib/data.ts", "export const data=2"),
      entry("pkg/a.js", 'import "foo"; import "~/data"; import "~/missing"; import "foo-more";'),
    ],
    "pkg",
    "1",
  );
  expect(a.edges.map((e) => e.kind)).toEqual(["internal", "internal", "unresolved", "external"]);
  expect(a.packageDependencies).toEqual(["foo-more"]);
});
it("honors thresholds, unsupported input and cancellation", async () => {
  const files = [
    entry("a.js", "import './b'"),
    entry("b.js", "alert(1)"),
    entry("note.xyz", "junk"),
  ];
  const a = await analyzeRepository(files, "t", "t", undefined, undefined, {
    large: 1,
    coupling: 1,
  });
  expect(a.warnings.length).toBe(1);
  expect(a.issues.filter((i) => i.category === "coupling")).toHaveLength(2);
  expect(a.issues.filter((i) => i.category === "large")).toHaveLength(2);
  await expect(analyzeRepository(files, "t", "t", undefined, () => true)).rejects.toThrow(
    /cancelled/,
  );
});
it("handles a deep strongly connected component", () => {
  const files = Array.from({ length: 10000 }, (_, i) => String(i));
  expect(
    findCircularGroups(
      files,
      files.map((source, i) => ({
        source,
        target: String((i + 1) % files.length),
        kind: "internal",
        line: 1,
        specifier: ".",
      })),
    )[0],
  ).toHaveLength(files.length);
});
it("normalizes paths and ignores private and generated files", () => {
  expect(normalizePath("a\\b/../c.ts")).toBe("a/c.ts");
  for (const s of [
    ".env.dev",
    "private.pem",
    "build/index.js",
    "x.min.js",
    "node_modules/a.ts",
    "id_rsa",
    ".git/HEAD",
    ".venv/a.py",
  ])
    expect(shouldIgnore(s)).toBe(true);
});
it("rejects unsafe and ambiguous path variants", () => {
  const seen = new Set<string>();
  for (const path of ["../x", "foo/../a", "C:\\secret", "/root", "\\\\server", "a\0.txt"])
    expect(() => validatePath(path, seen)).toThrow();
  validatePath("dir/a.ts", seen);
  expect(() => validatePath("dir\\.\\a.ts", seen)).toThrow();
});
const fake = (data: Uint8Array) =>
  ({ size: data.length, name: "demo.zip", arrayBuffer: async () => data.buffer }) as File;
it("reads ZIP and folder contents with a single common root", async () => {
  const data = strToU8("export const a=2");
  const zip = zipSync({
    "root/src/a.ts": data,
    "root/.env": data,
    "root/secret.js": strToU8("\0x"),
  });
  const result = await scan({ kind: "zip", file: fake(zip) }, defaults, () => {});
  expect(result.files).toEqual([entry("src/a.ts", "export const a=2")]);
  expect(result.warnings.length).toBe(1);
  const folder = await scan(
    { kind: "folder", entries: [{ path: "project\\src\\a.ts", file: fake(data) }] },
    defaults,
    () => {},
  );
  expect(folder.files).toEqual(result.files);
});
it("enforces count, decompressed bytes, duplicates and traversal checks", async () => {
  for (const zip of [
    zipSync({ "../x.ts": strToU8("bad") }),
    zipSync({ "a.ts": new Uint8Array(), "./a.ts": new Uint8Array() }),
    zipSync({ "a.ts": new Uint8Array(1100000) }),
    zipSync({ "a.ts": new Uint8Array(), "b.ts": new Uint8Array() }),
  ]) {
    await expect(
      scan({ kind: "zip", file: fake(zip) }, { ...defaults, archiveMB: 1, count: 1 }, () => {}),
    ).rejects.toThrow();
  }
});
