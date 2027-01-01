import { it, expect, vi, afterEach } from "vitest";
import { analyzeRepository } from "../engine/analyze";
import { evaluate, standard, coverage } from "../engine/quality";
import { compare } from "../services/compare";
import { diagramFor } from "../services/diagrams";
import { htmlReport } from "../engine/publication";
import { assistant, documentation } from "../engine/assistant";
import { githubActivity, privateArchive } from "../services/githubApi.server";
import { readFolder } from "../services/watch";
import { defaults } from "../types/settings";
import { githubHeader } from "../services/github";
const scan = (files: Record<string, string>) =>
  analyzeRepository(
    Object.entries(files).map(([path, content]) => ({ path, content })),
    "<script>no</script>",
    "test",
  );
const fixture = {
  "src/main.ts": "import { pay } from './services/pay'; export function start(){ return pay(2) }",
  "src/services/pay.ts":
    "export function pay(amount:number) { if(amount && amount>0) return 1;return 0; }",
  "src/copy.ts": "export function pay(amount:number) { if(amount && amount>0) return 1;return 0; }",
  "client.ts": "fetch('/api/products/31');",
  "server.ts": "app.get('/api/products/:id', handler)",
  "tables.sql":
    "CREATE TABLE accounts(id int); CREATE TABLE orders(account int REFERENCES accounts(id));",
};
it("links complexity, calls, routes, schema, duplicates and custom rules to evidence", async () => {
  const a = await scan(fixture);
  expect(a.files[1]?.complexity).toBe(3);
  const quality = evaluate(a, { ...standard, complexity: 2, boundary: "main.ts -> services/" });
  expect(quality.issues.map((i) => i.category)).toEqual(
    expect.arrayContaining(["Unreachable", "Boundary", "Complexity", "Duplicate"]),
  );
  expect(quality.score).toBeLessThan(100);
  for (const mode of ["Function calls", "Database", "API flow", "Execution paths"]) {
    expect(diagramFor(a, mode, "src/main.ts", 3).diagram.wires.length, mode).toBeGreaterThan(0);
  }
  expect(coverage("SF:C:\\repo\\src\\main.ts\nDA:1,1\nDA:2,0\nend_of_record", a)).toEqual([
    { file: "src/main.ts", covered: 1, total: 2, miss: [2] },
  ]);
});
it("builds local project answers and source-free reports", async () => {
  const analysis = await scan({ ...fixture, "private.md": "SENSITIVE_BODY_MARKER" });
  const ask = assistant({
    id: "app",
    name: "app",
    analysis,
    analyzedAt: "",
    positions: {},
    bookmarks: [],
  });
  expect(ask("What breaks if I change it?", "src/services/pay.ts").paths).toContain("src/main.ts");
  expect(ask("Where should I start?", "").paths[0]).toBe("src/main.ts");
  expect(ask("Where is pay defined?", "").paths).toContain("src/services/pay.ts");
  expect(documentation(analysis)).toContain("src/main.ts");
  const html = htmlReport(analysis);
  expect(html).not.toContain("<script>");
  expect(html).not.toContain("SENSITIVE_BODY_MARKER");
});
it("resolves workspace packages and compares snapshots including same-size edits", async () => {
  const base = {
    "package.json": JSON.stringify({
      name: "app",
      dependencies: { "@w/core": "workspace:*", dep: "^1.0.0" },
    }),
    "package-lock.json": JSON.stringify({
      packages: { "node_modules/dep": { version: "1.0.0", license: "custom" } },
    }),
    "main.ts": "import '@w/core'",
    "packages/core/package.json": JSON.stringify({ name: "@w/core", main: "src/index.ts" }),
    "packages/core/src/index.ts": "export const word=12",
  };
  const a = await scan({ ...base, "gone.ts": "1" }),
    b = await scan({
      ...base,
      "packages/core/src/index.ts": "export const word=21",
      "new.ts": "2",
    });
  expect(a.edges[0]?.target).toBe("packages/core/src/index.ts");
  expect(evaluate(a).issues.some((i) => i.category === "License")).toBe(true);
  expect(diagramFor(a, "Workspaces", "", 1).diagram.wires).toHaveLength(1);
  expect(Object.fromEntries(compare(a, b).changes)).toMatchObject({
    "main.ts": "Affected",
    "gone.ts": "Removed",
    "new.ts": "Added",
    "packages/core/src/index.ts": "Modified",
  });
});
it.each([
  ["test.py", "from helpers import pay\npay()", "helpers.py", "def pay():\n  return True"],
  [
    "Test.java",
    "import dev.Pay;\nclass Test {}",
    "dev/Pay.java",
    "package dev;\npublic class Pay {}",
  ],
  ["test.go", 'import "org/app/pay"', "pay/pay.go", "package pay\nfunc Pay() {}"],
  ["main.rs", "mod pay;", "pay.rs", "pub fn pay() {}"],
  ["main.cpp", '#include "pay.hpp"', "include/pay.hpp", "class Pay {};"],
  ["Test.cs", "using Pay.Lib;", "Pay.cs", "namespace Pay.Lib;\nclass Service {}"],
  ["Test.php", "use Billing\\Pay;", "Pay.php", "namespace Billing;\nclass Pay {}"],
  ["Test.kt", "import lib.Pay", "lib/Pay.kt", "package lib\nclass Pay {}"],
])("extracts local imports and symbols for %s", async (path, content, target, body) => {
  const a = await scan({ [path]: content, [target]: body, "go.mod": "module org/app" });
  expect(a.edges[0]).toMatchObject({ source: path, target, kind: "internal" });
  expect(a.files[1]!.symbols.length).toBeGreaterThan(0);
});
afterEach(() => vi.unstubAllGlobals());
it("compares PRs from the merge base and excludes unrelated base branch changes", async () => {
  const sha = (v: string) => v.repeat(40);
  const github = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        title: "Sample",
        base: { sha: sha("a") },
        head: { sha: sha("b"), repo: { full_name: "org/repo" } },
      }),
    )
    .mockResolvedValueOnce(Response.json({ merge_base_commit: { sha: sha("c") } }));
  vi.stubGlobal("fetch", github);
  const req = new Request("http://localhost/api/history", {
    headers: { [githubHeader]: "org/repo", "X-RepoLens-Action": "pull/5" },
  });
  const result = await githubActivity(req);
  expect(await result.json()).toMatchObject({ base: sha("c"), head: sha("b") });
  expect(github.mock.calls[1]?.[0]).toContain("compare/" + sha("a") + "..." + sha("b"));
});
it("detects duplicate blocks in otherwise different files", async () => {
  const code = Array.from(
    { length: 9 },
    (_, n) => "export const sharedNumber" + n + " = " + n,
  ).join("\n");
  const a = await scan({ "a.ts": code + "\nconst end=1", "b.ts": "const start=2\n" + code });
  expect(a.detail?.blocks).toEqual([{ file: "b.ts", line: 2, original: "a.ts", start: 1 }]);
});
it("uses the private credential only for the API request", async () => {
  const mock = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { Location: "https://codeload.github.com/owner/project/zip/main" },
      }),
    )
    .mockResolvedValueOnce(new Response("zip"));
  vi.stubGlobal("fetch", mock);
  const r = new Request("http://localhost/api/github", {
    headers: { Origin: "http://localhost", Authorization: "Bearer example_test_only_value" },
  });
  await privateArchive(r, "owner/project", "main", r.signal);
  expect(mock.mock.calls[0]![1].headers.Authorization).toBe("Bearer example_test_only_value");
  expect(mock.mock.calls[1]![1].headers).toBeUndefined();
});
it("rejects untrusted archive redirect hosts and arbitrary history endpoints", async () => {
  const mock = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(null, { status: 302, headers: { Location: "https://example.org/bad" } }),
    );
  vi.stubGlobal("fetch", mock);
  const r = new Request("http://localhost/api/history", {
    headers: { [githubHeader]: "owner/project", "X-RepoLens-Action": "../users" },
  });
  expect((await githubActivity(r)).status).toBe(400);
  await expect(privateArchive(r, "owner/project", "", r.signal)).rejects.toThrow(
    "Unexpected archive host",
  );
  expect(mock).toHaveBeenCalledTimes(1);
});
it("reads watched metadata and ignores build folders", async () => {
  let time = 0;
  const directory = {
    name: "repo",
    async *values() {
      for (const name of ["app.ts", ".env"])
        yield {
          name,
          kind: "file" as const,
          getFile: async () => new File(["abc"], name, { lastModified: time }),
        };
    },
  };
  const read = () => readFolder(directory, defaults, new AbortController().signal);
  const first = await read();
  time = 1;
  expect(first.entries.length).toBe(1);
  expect((await read()).stamp).not.toBe(first.stamp);
});
