import { describe, it, expect } from "vitest";
import { pathToFileURL } from "node:url";
import { resolve, join } from "node:path";
import { LspEngine } from "../../integrations/vscode/server";

describe("RepoLens VS Code LSP engine", () => {
  it("supports initialize, diagnostics, hover, definition, references, code actions, incremental updates, cancellation, and untrusted guard", async () => {
    const notifications: Array<{ method: string; params: unknown }> = [];
    const engine = new LspEngine((method, params) => notifications.push({ method, params }));

    // Untrusted workspace rejects requests safely
    await engine.handle({
      jsonrpc: "2.0",
      id: 0,
      method: "initialize",
      params: { initializationOptions: { trusted: false } },
    });
    const blocked = await engine.handle({
      jsonrpc: "2.0",
      id: 1,
      method: "textDocument/hover",
      params: { textDocument: { uri: "file:///a.ts" }, position: { line: 0 } },
    });
    expect(blocked?.error?.code).toBe(-32001);

    // Re-initialize as trusted with an in-memory workspace root
    const init = await engine.handle({
      jsonrpc: "2.0",
      id: 2,
      method: "initialize",
      params: { initializationOptions: { trusted: true } },
    });
    expect(
      (init?.result as { capabilities: { hoverProvider: boolean; definitionProvider: boolean } })
        .capabilities.hoverProvider,
    ).toBe(true);

    const rootDir = resolve("tmp-lsp-root");
    const root = engine.addInMemoryRoot(pathToFileURL(rootDir).toString(), rootDir, "demo", [
      {
        path: "src/main.ts",
        content: "import { helper } from './helper';\nexport const out = helper(1);",
      },
      {
        path: "src/helper.ts",
        content: "export function helper(x: number) { return eval(String(x)); }",
      },
    ]);
    await engine.reanalyzeRoot(root);

    const mainUri = pathToFileURL(join(rootDir, "src/main.ts")).toString();
    const helperUri = pathToFileURL(join(rootDir, "src/helper.ts")).toString();

    // Diagnostics emitted for eval security indicator
    const helperDiags = notifications.filter(
      (n) =>
        n.method === "textDocument/publishDiagnostics" &&
        (n.params as { uri: string }).uri === helperUri,
    );
    expect(helperDiags.length).toBeGreaterThan(0);

    // Hover
    const hover = await engine.handle({
      jsonrpc: "2.0",
      id: 3,
      method: "textDocument/hover",
      params: { textDocument: { uri: mainUri }, position: { line: 0 } },
    });
    expect((hover?.result as { contents: { value: string } }).contents.value).toContain(
      "src/helper.ts",
    );

    // Go to definition
    const def = await engine.handle({
      jsonrpc: "2.0",
      id: 4,
      method: "textDocument/definition",
      params: { textDocument: { uri: mainUri }, position: { line: 0 } },
    });
    expect((def?.result as { uri: string }).uri).toBe(helperUri);

    // Find references
    const refs = await engine.handle({
      jsonrpc: "2.0",
      id: 5,
      method: "textDocument/references",
      params: { textDocument: { uri: helperUri }, position: { line: 0 } },
    });
    expect((refs?.result as Array<{ uri: string }>)[0]?.uri).toBe(mainUri);

    // Dependency preview custom request
    const deps = await engine.handle({
      jsonrpc: "2.0",
      id: 6,
      method: "repolens/dependencies",
      params: { uri: mainUri },
    });
    expect((deps?.result as { outgoing: string[] }).outgoing).toEqual(["src/helper.ts"]);

    // Code actions
    const actions = await engine.handle({
      jsonrpc: "2.0",
      id: 7,
      method: "textDocument/codeAction",
      params: { textDocument: { uri: mainUri } },
    });
    expect((actions?.result as unknown[]).length).toBeGreaterThanOrEqual(2);

    // Incremental didChange update
    await engine.handle({
      jsonrpc: "2.0",
      method: "textDocument/didChange",
      params: {
        textDocument: { uri: helperUri },
        contentChanges: [{ text: "export function helper(x: number) { return x + 1; }" }],
      },
    });
    expect(root.analysis?.security?.summary.total).toBe(0);

    // Cancellation
    await engine.handle({ jsonrpc: "2.0", method: "$/cancelRequest", params: { id: 99 } });
    const cancelled = await engine.handle({
      jsonrpc: "2.0",
      id: 99,
      method: "textDocument/hover",
      params: { textDocument: { uri: mainUri }, position: { line: 0 } },
    });
    expect(cancelled?.error?.code).toBe(-32800);
  });
});
