import { fileURLToPath, pathToFileURL } from "node:url";
import { relative, resolve, join } from "node:path";
import type { RepositoryAnalysis, SourceInput } from "../../src/types/repository";
import { normalizePath } from "../../src/engine/scanner";
import { indexEdges, reverseImpact } from "../../src/engine/graph";
import { evaluate, standard } from "../../src/engine/quality";
import { analyzeRepositoryIncremental, type IncrementalCache } from "../../src/engine/incremental";
import { collectSourceInputs } from "../../scripts/local-inputs";

export interface LspMessage {
  jsonrpc: "2.0";
  id?: number | string | null;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code: number; message: string };
}

export interface WorkspaceRootState {
  uri: string;
  fsPath: string;
  name: string;
  inputs: Map<string, string>;
  analysis?: RepositoryAnalysis;
  cache?: IncrementalCache;
}

export interface LspDiagnostic {
  range: { start: { line: number; character: number }; end: { line: number; character: number } };
  severity: 1 | 2 | 3 | 4;
  code: string;
  source: "RepoLens";
  message: string;
}

const MAX_DIAGNOSTICS_PER_FILE = 40;

function uriToRelPath(uri: string, root: WorkspaceRootState): string | undefined {
  let fsPath = uri;
  if (uri.startsWith("file://")) {
    try {
      fsPath = fileURLToPath(uri);
    } catch {
      return undefined;
    }
  }
  const rel = normalizePath(relative(root.fsPath, fsPath));
  if (!rel || rel.startsWith("..") || rel.includes(":")) return undefined;
  return rel;
}

function relPathToUri(root: WorkspaceRootState, relPath: string): string {
  return pathToFileURL(join(root.fsPath, relPath)).toString();
}

export class LspEngine {
  roots: WorkspaceRootState[] = [];
  cancelled = new Set<number | string>();
  initialized = false;
  trusted = true;
  private emitNotification: (method: string, params: unknown) => void;

  constructor(emitNotification: (method: string, params: unknown) => void) {
    this.emitNotification = emitNotification;
  }

  private findRootForUri(uri: string): { root: WorkspaceRootState; rel: string } | undefined {
    for (const root of this.roots) {
      const rel = uriToRelPath(uri, root);
      if (rel && root.inputs.has(rel)) return { root, rel };
    }
    for (const root of this.roots) {
      const rel = uriToRelPath(uri, root);
      if (rel) return { root, rel };
    }
    return undefined;
  }

  async addRoot(uri: string, name?: string) {
    if (!this.trusted) return;
    let fsPath = uri;
    if (uri.startsWith("file://")) {
      try {
        fsPath = fileURLToPath(uri);
      } catch {
        return;
      }
    }
    const resolved = resolve(fsPath);
    if (this.roots.some((r) => resolve(r.fsPath) === resolved)) return;
    const collected = await collectSourceInputs(resolved);
    const root: WorkspaceRootState = {
      uri,
      fsPath: resolved,
      name: name ?? collected.name,
      inputs: new Map(collected.files.map((f) => [f.path, f.content])),
    };
    this.roots.push(root);
    await this.reanalyzeRoot(root);
  }

  addInMemoryRoot(uri: string, fsPath: string, name: string, files: SourceInput[]) {
    const root: WorkspaceRootState = {
      uri,
      fsPath: resolve(fsPath),
      name,
      inputs: new Map(files.map((f) => [normalizePath(f.path), f.content])),
    };
    this.roots.push(root);
    return root;
  }

  removeRoot(uri: string) {
    this.roots = this.roots.filter((r) => r.uri !== uri);
  }

  async reanalyzeRoot(root: WorkspaceRootState, reqId?: number | string) {
    const inputs: SourceInput[] = [...root.inputs.entries()].map(([path, content]) => ({
      path,
      content,
    }));
    if (!inputs.length) return;
    const inc = await analyzeRepositoryIncremental(
      inputs,
      root.name,
      root.name,
      root.cache,
      undefined,
      () => (reqId !== undefined ? this.cancelled.has(reqId) : false),
    );
    root.analysis = inc.analysis;
    root.cache = inc.cache;
    this.publishDiagnostics(root);
  }

  private publishDiagnostics(root: WorkspaceRootState) {
    const a = root.analysis;
    if (!a) return;
    const byFile = new Map<string, LspDiagnostic[]>();
    const push = (file: string, diag: LspDiagnostic) => {
      const list = byFile.get(file) ?? [];
      if (list.length < MAX_DIAGNOSTICS_PER_FILE) {
        list.push(diag);
        byFile.set(file, list);
      }
    };

    const q = evaluate(a, standard);
    for (const item of q.issues) {
      const ln = Math.max(0, item.line - 1);
      push(item.file, {
        range: { start: { line: ln, character: 0 }, end: { line: ln, character: 200 } },
        severity: item.points >= 4 ? 1 : item.points >= 2 ? 2 : 3,
        code: `repolens/${item.category.toLowerCase()}`,
        source: "RepoLens",
        message: item.message,
      });
    }

    for (const sec of a.security?.findings ?? []) {
      const ln = Math.max(0, sec.line - 1);
      push(sec.file, {
        range: { start: { line: ln, character: 0 }, end: { line: ln, character: 200 } },
        severity: sec.severity === "high" ? 1 : sec.severity === "medium" ? 2 : 3,
        code: sec.ruleId,
        source: "RepoLens",
        message: `${sec.title} (${sec.confidence} — review required). ${sec.why}`,
      });
    }

    for (const f of a.files) {
      this.emitNotification("textDocument/publishDiagnostics", {
        uri: relPathToUri(root, f.path),
        diagnostics: byFile.get(f.path) ?? [],
      });
    }
  }

  async handle(msg: LspMessage): Promise<LspMessage | undefined> {
    const id = msg.id;
    if (msg.method === "$/cancelRequest") {
      const targetId = (msg.params as { id?: number | string } | undefined)?.id;
      if (targetId !== undefined) this.cancelled.add(targetId);
      return undefined;
    }

    if (msg.method === "initialize") {
      const params = (msg.params ?? {}) as {
        workspaceFolders?: Array<{ uri: string; name?: string }>;
        initializationOptions?: { trusted?: boolean };
      };
      this.trusted = params.initializationOptions?.trusted !== false;
      this.initialized = true;
      if (this.trusted && Array.isArray(params.workspaceFolders)) {
        for (const folder of params.workspaceFolders) {
          try {
            await this.addRoot(folder.uri, folder.name);
          } catch {
            // Skip unreadable roots without crashing server
          }
        }
      }
      return {
        jsonrpc: "2.0",
        id: id ?? null,
        result: {
          capabilities: {
            textDocumentSync: 1,
            hoverProvider: true,
            definitionProvider: true,
            referencesProvider: true,
            codeActionProvider: true,
            workspace: {
              workspaceFolders: { supported: true, changeNotifications: true },
            },
          },
          serverInfo: { name: "RepoLens LSP", version: "0.2.0" },
        },
      };
    }

    if (msg.method === "initialized") return undefined;
    if (msg.method === "shutdown") {
      return { jsonrpc: "2.0", id: id ?? null, result: null };
    }
    if (msg.method === "exit") {
      return undefined;
    }

    if (!this.trusted) {
      if (id !== undefined) {
        return {
          jsonrpc: "2.0",
          id,
          error: { code: -32001, message: "Workspace is not trusted. RepoLens LSP disabled." },
        };
      }
      return undefined;
    }

    if (msg.method === "workspace/didChangeWorkspaceFolders") {
      const event = (
        msg.params as {
          event?: {
            added?: Array<{ uri: string; name?: string }>;
            removed?: Array<{ uri: string }>;
          };
        }
      )?.event;
      for (const rem of event?.removed ?? []) this.removeRoot(rem.uri);
      for (const add of event?.added ?? []) {
        try {
          await this.addRoot(add.uri, add.name);
        } catch {
          // ignore
        }
      }
      return undefined;
    }

    if (msg.method === "textDocument/didOpen" || msg.method === "textDocument/didChange") {
      const p = msg.params as {
        textDocument?: { uri?: string; text?: string };
        contentChanges?: Array<{ text?: string }>;
      };
      const uri = p.textDocument?.uri;
      const text = p.textDocument?.text ?? p.contentChanges?.at(-1)?.text;
      if (uri && typeof text === "string") {
        const hit = this.findRootForUri(uri);
        if (hit) {
          hit.root.inputs.set(hit.rel, text);
          await this.reanalyzeRoot(hit.root);
        }
      }
      return undefined;
    }

    if (msg.method === "textDocument/didSave" || msg.method === "textDocument/didClose") {
      return undefined;
    }

    if (id !== undefined && id !== null && this.cancelled.has(id)) {
      this.cancelled.delete(id);
      return {
        jsonrpc: "2.0",
        id,
        error: { code: -32800, message: "Request cancelled" },
      };
    }

    if (msg.method === "textDocument/hover") {
      const p = msg.params as { textDocument: { uri: string }; position: { line: number } };
      const hit = this.findRootForUri(p.textDocument.uri);
      const a = hit?.root.analysis;
      const file = a?.files.find((f) => f.path === hit?.rel);
      if (!hit || !a || !file) return { jsonrpc: "2.0", id: id ?? null, result: null };
      const { incoming, outgoing } = indexEdges(a.edges);
      const inc = incoming.get(file.path) ?? [];
      const out = outgoing.get(file.path) ?? [];
      const lineNo = p.position.line + 1;
      const sym = file.symbols.find((s) => s.line === lineNo);
      const imp = file.imports.find((i) => i.line === lineNo);
      const inCycle = a.circularGroups.some((g) => g.includes(file.path));

      const md = [
        `**RepoLens** · \`${file.path}\` (${file.analysisMode ?? "metadata"})`,
        `${file.lines} lines · max complexity ${file.complexity ?? 1} · ↑ ${out.length} dependencies · ↓ ${inc.length} dependents${inCycle ? " · **⚠ In circular group**" : ""}`,
        ...(sym
          ? [`Symbol: \`${sym.name}\` (${sym.kind}${sym.exported ? ", exported" : ""})`]
          : []),
        ...(imp
          ? [
              `Import: \`${imp.specifier}\`${imp.resolvedPath ? ` → \`${imp.resolvedPath}\`` : " (unresolved/external)"}`,
            ]
          : []),
      ].join("\n\n");
      return {
        jsonrpc: "2.0",
        id: id ?? null,
        result: { contents: { kind: "markdown", value: md } },
      };
    }

    if (msg.method === "textDocument/definition") {
      const p = msg.params as { textDocument: { uri: string }; position: { line: number } };
      const hit = this.findRootForUri(p.textDocument.uri);
      const a = hit?.root.analysis;
      const file = a?.files.find((f) => f.path === hit?.rel);
      if (!hit || !a || !file) return { jsonrpc: "2.0", id: id ?? null, result: null };
      const lineNo = p.position.line + 1;
      const imp = file.imports.find((i) => i.line === lineNo && i.resolvedPath);
      if (imp?.resolvedPath) {
        const target = a.files.find((f) => f.path === imp.resolvedPath);
        const symName = imp.names?.find((n) => n !== "*" && n !== "default");
        const targetLine = symName && target ? (target.exportLines[symName] ?? 1) : 1;
        return {
          jsonrpc: "2.0",
          id: id ?? null,
          result: {
            uri: relPathToUri(hit.root, imp.resolvedPath),
            range: {
              start: { line: Math.max(0, targetLine - 1), character: 0 },
              end: { line: Math.max(0, targetLine - 1), character: 0 },
            },
          },
        };
      }
      return { jsonrpc: "2.0", id: id ?? null, result: null };
    }

    if (msg.method === "textDocument/references") {
      const p = msg.params as { textDocument: { uri: string }; position: { line: number } };
      const hit = this.findRootForUri(p.textDocument.uri);
      const a = hit?.root.analysis;
      if (!hit || !a) return { jsonrpc: "2.0", id: id ?? null, result: [] };
      const refs = a.edges
        .filter((e) => e.kind === "internal" && e.target === hit.rel)
        .map((e) => ({
          uri: relPathToUri(hit.root, e.source),
          range: {
            start: { line: Math.max(0, e.line - 1), character: 0 },
            end: { line: Math.max(0, e.line - 1), character: 0 },
          },
        }));
      return { jsonrpc: "2.0", id: id ?? null, result: refs };
    }

    if (msg.method === "textDocument/codeAction") {
      const p = msg.params as { textDocument: { uri: string } };
      const hit = this.findRootForUri(p.textDocument.uri);
      const a = hit?.root.analysis;
      if (!hit || !a) return { jsonrpc: "2.0", id: id ?? null, result: [] };
      const actions = [
        {
          title: "RepoLens: Show dependencies & dependents",
          kind: "quickfix",
          command: {
            command: "repolens.showDeps",
            title: "Show dependencies",
            arguments: [p.textDocument.uri],
          },
        },
        {
          title: "RepoLens: Open full workspace report",
          kind: "source",
          command: { command: "repolens.analyze", title: "Analyze Workspace" },
        },
      ];
      return { jsonrpc: "2.0", id: id ?? null, result: actions };
    }

    if (msg.method === "repolens/dependencies") {
      const p = msg.params as { uri: string };
      const hit = this.findRootForUri(p.uri);
      const a = hit?.root.analysis;
      const file = a?.files.find((f) => f.path === hit?.rel);
      if (!hit || !a || !file) return { jsonrpc: "2.0", id: id ?? null, result: null };
      const { incoming, outgoing } = indexEdges(a.edges);
      const cycle = a.circularGroups.find((g) => g.includes(file.path)) ?? [];
      return {
        jsonrpc: "2.0",
        id: id ?? null,
        result: {
          file: file.path,
          analysisMode: file.analysisMode ?? "metadata",
          incoming: incoming.get(file.path) ?? [],
          outgoing: outgoing.get(file.path) ?? [],
          dependents: reverseImpact(file.path, a.edges, 4),
          cycle,
        },
      };
    }

    return id !== undefined
      ? { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${msg.method}` } }
      : undefined;
  }
}

// Stdio JSON-RPC 2.0 transport when launched directly as a Language Server process.
function startStdioServer() {
  const send = (msg: LspMessage) => {
    const body = Buffer.from(JSON.stringify(msg), "utf8");
    process.stdout.write(`Content-Length: ${body.length}\r\n\r\n`);
    process.stdout.write(body);
  };
  const engine = new LspEngine((method, params) => {
    send({ jsonrpc: "2.0", method, params });
  });

  let buffer = Buffer.alloc(0);
  process.stdin.on("data", (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (true) {
      const headerEnd = buffer.indexOf("\r\n\r\n");
      if (headerEnd === -1) break;
      const header = buffer.slice(0, headerEnd).toString("ascii");
      const m = header.match(/Content-Length:\s*(\d+)/i);
      if (!m) {
        buffer = buffer.slice(headerEnd + 4);
        continue;
      }
      const len = Number(m[1]);
      const start = headerEnd + 4;
      if (buffer.length < start + len) break;
      const raw = buffer.slice(start, start + len).toString("utf8");
      buffer = buffer.slice(start + len);
      let msg: LspMessage;
      try {
        msg = JSON.parse(raw) as LspMessage;
      } catch {
        continue;
      }
      void engine.handle(msg).then((reply) => {
        if (reply) send(reply);
        if (msg.method === "exit") process.exit(0);
      });
    }
  });
}

if (typeof process !== "undefined" && process.argv.includes("--stdio")) {
  startStdioServer();
}
