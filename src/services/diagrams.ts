import type { RepositoryAnalysis as Analysis } from "../types/repository";
import { indexEdges } from "../engine/graph";
import { fileGraph, subset, type Diagram, type Item } from "./graphService";

type Link = { file: string; line: number };
export function diagramFor(a: Analysis, mode: string, entry: string, depth: number) {
  const nodes = new Map<string, Item>(),
    links = new Map<string, Link>(),
    wires = new Map<string, Diagram["wires"][number]>();
  function node(id: string, label: string, sub: string, color: string, file: string, line = 1) {
    nodes.set(id, { id, label, sub, color });
    links.set(id, { file, line });
  }
  function connect(source: string, target: string) {
    const key = JSON.stringify([source, target]);
    wires.set(key, { source, target, count: (wires.get(key)?.count ?? 0) + 1 });
  }
  const { outgoing } = indexEdges(a.edges);
  if (mode === "Execution paths") {
    const graph = fileGraph(a),
      seen = new Map([[entry, 0]]);
    for (const [id, level] of seen) {
      if (level >= depth) continue;
      for (const next of outgoing.get(id) ?? []) if (!seen.has(next)) seen.set(next, level + 1);
    }
    const items = graph.items
      .filter((i) => seen.has(i.id))
      .sort((a, b) => seen.get(a.id)! - seen.get(b.id)!);
    for (const n of items) {
      n.sub = "Step " + seen.get(n.id) + " · " + n.sub;
      links.set(n.id, { file: n.id, line: 1 });
    }
    const diagram = subset(graph, items);
    return { diagram, links };
  }
  if (mode === "Function calls") {
    const symbols = new Map<string, Map<string, string>>();
    for (const f of a.files) {
      const ids = new Map<string, string>();
      symbols.set(f.path, ids);
      for (const fn of f.functions ?? []) {
        const id = f.path + ":" + fn.line + ":" + fn.name;
        ids.set(fn.name, id);
        node(
          id,
          fn.name === "<module>" ? f.name : fn.name,
          f.path + " · L" + fn.line,
          fn.cost > 10 ? "#f39a49" : "#a78bfa",
          f.path,
          fn.line,
        );
      }
    }
    for (const f of a.files)
      for (const fn of f.functions ?? []) {
        const source = symbols.get(f.path)!.get(fn.name)!;
        for (const call of fn.calls) {
          const local = symbols.get(f.path)?.get(call);
          if (local) {
            connect(source, local);
            continue;
          }
          const hits = (outgoing.get(f.path) ?? [])
            .map((path) => symbols.get(path)?.get(call))
            .filter((v): v is string => !!v);
          if (hits.length === 1) connect(source, hits[0]!);
        }
      }
    const used = new Set([...wires.values()].flatMap((w) => [w.source, w.target]));
    for (const id of nodes.keys()) if (!used.has(id)) nodes.delete(id);
  } else if (mode === "Database") {
    const tables = a.detail?.tables ?? [];
    for (const t of tables) node(t.name, t.name, t.file, "#38bdf8", t.file, t.line);
    for (const t of tables) for (const ref of t.refs) if (nodes.has(ref)) connect(t.name, ref);
  } else if (mode === "API flow") {
    const routes = a.detail?.api ?? [];
    const handlers = new Map<string, string[]>();
    const routeKey = (route: string, method: string) =>
      method +
      " " +
      route.replace(/\/$/, "").replace(/\/(?::\w+|\[[^\]]+\]|\{[^}]+\}|\d+)(?=\/|$)/g, "/:id");
    for (const [i, r] of routes.entries()) {
      const id = "endpoint:" + i;
      node(
        id,
        r.method + " " + r.route,
        r.side + " · " + r.file,
        r.side === "handler" ? "#34d399" : "#38bdf8",
        r.file,
        r.line,
      );
      if (r.side === "handler") {
        const key = routeKey(r.route, r.method);
        if (!handlers.has(key)) handlers.set(key, []);
        handlers.get(key)!.push(id);
        for (const path of outgoing.get(r.file) ?? []) {
          node(path, path.split("/").at(-1)!, "Imported by handler", "#c084fc", path);
          connect(id, path);
        }
      }
    }
    for (const [i, r] of routes.entries())
      if (r.side === "client")
        for (const h of handlers.get(routeKey(r.route, r.method)) ?? [])
          connect("endpoint:" + i, h);
  } else if (mode === "Workspaces") {
    const owners = new Map<string, string>();
    for (const w of a.detail?.workspaces ?? []) {
      node(w.file, w.name, w.file, "#a78bfa", w.file);
      owners.set(w.name, w.file);
    }
    for (const d of a.detail?.packages ?? [])
      if (owners.has(d.name)) connect(d.file, owners.get(d.name)!);
    const owner = (path: string) => {
      const parts = path.split("/");
      parts.pop();
      while (parts.length) {
        const candidate = parts.join("/") + "/package.json";
        if (nodes.has(candidate)) return candidate;
        parts.pop();
      }
      return nodes.has("package.json") ? "package.json" : "";
    };
    for (const e of a.edges)
      if (e.kind === "internal") {
        const from = owner(e.source),
          to = owner(e.target);
        if (from && to && to !== from) connect(from, to);
      }
  } else if (mode === "Entry → API → DB") {
    const routes = a.detail?.api ?? [];
    const tables = a.detail?.tables ?? [];
    const tableNames = new Set(tables.map((t) => t.name));
    const entryCandidates = a.files
      .filter((f) => /(?:^|\/)(?:main|app|index|server)\.[jt]sx?$/i.test(f.path))
      .slice(0, 6);
    for (const ef of entryCandidates) {
      node("entry:" + ef.path, ef.name, "Entry · " + ef.path, "#22d3ee", ef.path, 1);
    }
    for (const [i, r] of routes.entries()) {
      const id = "api:" + i;
      node(
        id,
        `${r.method} ${r.route}`,
        `${r.side} · ${r.file}`,
        r.side === "handler" ? "#34d399" : "#38bdf8",
        r.file,
        r.line,
      );
      for (const ef of entryCandidates) {
        if (ef.path === r.file || (outgoing.get(ef.path) ?? []).includes(r.file)) {
          connect("entry:" + ef.path, id);
        }
      }
      if (r.side === "handler") {
        for (const dep of outgoing.get(r.file) ?? []) {
          const svcId = "svc:" + dep;
          node(svcId, dep.split("/").at(-1)!, "Service · " + dep, "#c084fc", dep, 1);
          connect(id, svcId);
          for (const t of tables) {
            if (
              dep.toLowerCase().includes(t.name.toLowerCase().replace(/s$/, "")) ||
              t.file === dep
            ) {
              node("db:" + t.name, t.name, "Table · " + t.file, "#f59e0b", t.file, t.line);
              connect(svcId, "db:" + t.name);
            }
          }
        }
      }
    }
    for (const t of tables) {
      node("db:" + t.name, t.name, "Table · " + t.file, "#f59e0b", t.file, t.line);
      for (const ref of t.refs) {
        if (tableNames.has(ref)) connect("db:" + t.name, "db:" + ref);
      }
    }
  }
  return { diagram: { items: [...nodes.values()], wires: [...wires.values()] }, links };
}
