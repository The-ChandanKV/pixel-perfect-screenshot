import * as vscode from "vscode";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { join } from "node:path";
import { analyzeFolder } from "../../scripts/local";
import { htmlReport } from "../../src/engine/publication";
import type { LspDiagnostic, LspMessage } from "./server";

class StdioLspClient {
  private proc: ChildProcessWithoutNullStreams;
  private buffer = Buffer.alloc(0);
  private nextId = 1;
  private pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (err: Error) => void }
  >();
  private onNotification: (method: string, params: unknown) => void;

  constructor(serverPath: string, onNotification: (method: string, params: unknown) => void) {
    this.onNotification = onNotification;
    this.proc = spawn(process.execPath, [serverPath, "--stdio"], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.proc.stdout.on("data", (chunk: Buffer) => this.handleChunk(chunk));
    this.proc.on("exit", () => {
      for (const [, p] of this.pending) p.reject(new Error("RepoLens LSP server exited."));
      this.pending.clear();
    });
  }

  private handleChunk(chunk: Buffer) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (true) {
      const headerEnd = this.buffer.indexOf("\r\n\r\n");
      if (headerEnd === -1) break;
      const header = this.buffer.slice(0, headerEnd).toString("ascii");
      const m = header.match(/Content-Length:\s*(\d+)/i);
      if (!m) {
        this.buffer = this.buffer.slice(headerEnd + 4);
        continue;
      }
      const len = Number(m[1]);
      const start = headerEnd + 4;
      if (this.buffer.length < start + len) break;
      const raw = this.buffer.slice(start, start + len).toString("utf8");
      this.buffer = this.buffer.slice(start + len);
      try {
        const msg = JSON.parse(raw) as LspMessage;
        if (typeof msg.id === "number" && this.pending.has(msg.id)) {
          const entry = this.pending.get(msg.id)!;
          this.pending.delete(msg.id);
          if (msg.error) entry.reject(new Error(msg.error.message));
          else entry.resolve(msg.result);
        } else if (msg.method) {
          this.onNotification(msg.method, msg.params);
        }
      } catch {
        // Ignore malformed frame
      }
    }
  }

  private write(msg: LspMessage) {
    if (this.proc.stdin.destroyed) return;
    const body = Buffer.from(JSON.stringify(msg), "utf8");
    this.proc.stdin.write(`Content-Length: ${body.length}\r\n\r\n`);
    this.proc.stdin.write(body);
  }

  request<T = unknown>(
    method: string,
    params?: unknown,
    token?: vscode.CancellationToken,
  ): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: (v) => resolve(v as T), reject });
      this.write({ jsonrpc: "2.0", id, method, params });
      token?.onCancellationRequested(() => {
        this.notify("$/cancelRequest", { id });
      });
    });
  }

  notify(method: string, params?: unknown) {
    this.write({ jsonrpc: "2.0", method, params });
  }

  dispose() {
    try {
      this.notify("shutdown");
      this.notify("exit");
    } catch {
      // ignore
    }
    this.proc.kill();
  }
}

const SUPPORTED_LANGUAGES = [
  "typescript",
  "typescriptreact",
  "javascript",
  "javascriptreact",
  "python",
  "go",
  "rust",
  "java",
  "kotlin",
  "csharp",
  "cpp",
  "c",
  "php",
];

function mapSeverity(s: LspDiagnostic["severity"]): vscode.DiagnosticSeverity {
  if (s === 1) return vscode.DiagnosticSeverity.Error;
  if (s === 2) return vscode.DiagnosticSeverity.Warning;
  return vscode.DiagnosticSeverity.Information;
}

export function activate(context: vscode.ExtensionContext) {
  const diagnostics = vscode.languages.createDiagnosticCollection("repolens");
  context.subscriptions.push(diagnostics);

  let client: StdioLspClient | undefined;
  const startClient = async () => {
    if (!vscode.workspace.isTrusted || client) return;
    const serverPath = join(context.extensionPath, "server.cjs");
    client = new StdioLspClient(serverPath, (method, params) => {
      if (method === "textDocument/publishDiagnostics") {
        const p = params as { uri: string; diagnostics: LspDiagnostic[] };
        const items = (p.diagnostics ?? []).map((d) => {
          const range = new vscode.Range(
            d.range.start.line,
            d.range.start.character,
            d.range.end.line,
            d.range.end.character,
          );
          const diag = new vscode.Diagnostic(range, d.message, mapSeverity(d.severity));
          diag.source = "RepoLens";
          diag.code = d.code;
          return diag;
        });
        diagnostics.set(vscode.Uri.parse(p.uri), items);
      }
    });
    const folders = (vscode.workspace.workspaceFolders ?? [])
      .filter((f) => f.uri.scheme === "file")
      .map((f) => ({ uri: f.uri.toString(), name: f.name }));
    await client.request("initialize", {
      processId: process.pid,
      workspaceFolders: folders,
      initializationOptions: { trusted: vscode.workspace.isTrusted },
    });
    client.notify("initialized", {});
  };

  if (vscode.workspace.isTrusted) {
    void startClient();
  }
  context.subscriptions.push(
    { dispose: () => client?.dispose() },
    vscode.workspace.onDidGrantWorkspaceTrust(() => {
      void startClient();
    }),
    vscode.workspace.onDidChangeWorkspaceFolders((e) => {
      client?.notify("workspace/didChangeWorkspaceFolders", {
        event: {
          added: e.added
            .filter((f) => f.uri.scheme === "file")
            .map((f) => ({ uri: f.uri.toString(), name: f.name })),
          removed: e.removed.map((f) => ({ uri: f.uri.toString(), name: f.name })),
        },
      });
    }),
    vscode.workspace.onDidOpenTextDocument((doc) => {
      if (doc.uri.scheme === "file") {
        client?.notify("textDocument/didOpen", {
          textDocument: { uri: doc.uri.toString(), text: doc.getText() },
        });
      }
    }),
    vscode.workspace.onDidChangeTextDocument((e) => {
      if (e.document.uri.scheme === "file") {
        client?.notify("textDocument/didChange", {
          textDocument: { uri: e.document.uri.toString(), version: e.document.version },
          contentChanges: [{ text: e.document.getText() }],
        });
      }
    }),
    vscode.languages.registerHoverProvider(SUPPORTED_LANGUAGES, {
      async provideHover(doc, pos, token) {
        if (!client || doc.uri.scheme !== "file") return null;
        const res = await client.request<{ contents?: { value: string } } | null>(
          "textDocument/hover",
          {
            textDocument: { uri: doc.uri.toString() },
            position: { line: pos.line, character: pos.character },
          },
          token,
        );
        return res?.contents?.value
          ? new vscode.Hover(new vscode.MarkdownString(res.contents.value))
          : null;
      },
    }),
    vscode.languages.registerDefinitionProvider(SUPPORTED_LANGUAGES, {
      async provideDefinition(doc, pos, token) {
        if (!client || doc.uri.scheme !== "file") return null;
        const res = await client.request<{
          uri: string;
          range: { start: { line: number; character: number } };
        } | null>(
          "textDocument/definition",
          {
            textDocument: { uri: doc.uri.toString() },
            position: { line: pos.line, character: pos.character },
          },
          token,
        );
        if (!res) return null;
        return new vscode.Location(
          vscode.Uri.parse(res.uri),
          new vscode.Position(res.range.start.line, res.range.start.character),
        );
      },
    }),
    vscode.languages.registerReferenceProvider(SUPPORTED_LANGUAGES, {
      async provideReferences(doc, pos, _ctx, token) {
        if (!client || doc.uri.scheme !== "file") return [];
        const res = await client.request<
          Array<{ uri: string; range: { start: { line: number; character: number } } }>
        >(
          "textDocument/references",
          {
            textDocument: { uri: doc.uri.toString() },
            position: { line: pos.line, character: pos.character },
          },
          token,
        );
        return (res ?? []).map(
          (r) =>
            new vscode.Location(
              vscode.Uri.parse(r.uri),
              new vscode.Position(r.range.start.line, r.range.start.character),
            ),
        );
      },
    }),
    vscode.languages.registerCodeActionsProvider(SUPPORTED_LANGUAGES, {
      async provideCodeActions(doc, _range, _ctx, token) {
        if (!client || doc.uri.scheme !== "file") return [];
        const res = await client.request<
          Array<{ title: string; kind?: string; command?: vscode.Command }>
        >("textDocument/codeAction", { textDocument: { uri: doc.uri.toString() } }, token);
        return (res ?? []).map((a) => {
          const action = new vscode.CodeAction(a.title, vscode.CodeActionKind.QuickFix);
          if (a.command) action.command = a.command;
          return action;
        });
      },
    }),
    vscode.commands.registerCommand("repolens.showDeps", async (uriStr?: string) => {
      if (!vscode.workspace.isTrusted) {
        void vscode.window.showErrorMessage("Open a trusted folder first.");
        return;
      }
      const targetUri = uriStr ?? vscode.window.activeTextEditor?.document.uri.toString();
      if (!client || !targetUri) {
        void vscode.window.showInformationMessage("Open a file in a trusted workspace.");
        return;
      }
      const info = await client.request<{
        file: string;
        analysisMode: string;
        incoming: string[];
        outgoing: string[];
        dependents: Array<{ path: string; depth: number }>;
        cycle: string[];
      } | null>("repolens/dependencies", { uri: targetUri });
      if (!info) {
        void vscode.window.showInformationMessage("File not indexed by RepoLens yet.");
        return;
      }
      const lines = [
        `RepoLens · ${info.file} (${info.analysisMode})`,
        "",
        `Direct dependencies (${info.outgoing.length}):`,
        ...(info.outgoing.length ? info.outgoing.map((p) => `  → ${p}`) : ["  (none)"]),
        "",
        `Direct dependents (${info.incoming.length}):`,
        ...(info.incoming.length ? info.incoming.map((p) => `  ← ${p}`) : ["  (none)"]),
        "",
        `Reverse impact up to depth 4 (${info.dependents.length}):`,
        ...(info.dependents.length
          ? info.dependents.map((d) => `  [d${d.depth}] ${d.path}`)
          : ["  (none)"]),
        ...(info.cycle.length ? ["", `Circular dependency group: ${info.cycle.join(" ↔ ")}`] : []),
      ];
      const doc = await vscode.workspace.openTextDocument({
        content: lines.join("\n"),
        language: "text",
      });
      await vscode.window.showTextDocument(doc, vscode.ViewColumn.Beside);
    }),
    vscode.commands.registerCommand("repolens.analyze", async () => {
      if (!vscode.workspace.isTrusted) {
        void vscode.window.showErrorMessage("Open a trusted folder first.");
        return;
      }
      const folders = vscode.workspace.workspaceFolders;
      const folder =
        folders?.length === 1 ? folders[0] : await vscode.window.showWorkspaceFolderPick();
      if (!folder || folder.uri.scheme !== "file") {
        void vscode.window.showInformationMessage("Open a local folder in VS Code.");
        return;
      }
      try {
        const a = await vscode.window.withProgress(
          { location: vscode.ProgressLocation.Notification, title: "RepoLens · " + folder.name },
          () => analyzeFolder(folder.uri.fsPath),
        );
        const panel = vscode.window.createWebviewPanel(
          "repolens.report",
          "RepoLens · " + a.name,
          vscode.ViewColumn.Beside,
          { enableScripts: false, localResourceRoots: [] },
        );
        panel.webview.html = htmlReport(a);
      } catch (error) {
        vscode.window.showErrorMessage(error instanceof Error ? error.message : "Analysis failed.");
      }
    }),
  );
}
