import type { DependencyEdge } from "../types/repository";

export function indexEdges(edges: DependencyEdge[]) {
  const incoming = new Map<string, string[]>(),
    outgoing = new Map<string, string[]>();
  for (const { source, target, kind } of edges) {
    if (kind !== "internal") continue;
    if (!outgoing.has(source)) outgoing.set(source, []);
    if (!incoming.has(target)) incoming.set(target, []);
    outgoing.get(source)!.push(target);
    incoming.get(target)!.push(source);
  }
  return { incoming, outgoing };
}

// Iterative Kosaraju traversal avoids call-stack limits on long import chains.
export function findCircularGroups(files: string[], edges: DependencyEdge[]) {
  const { incoming, outgoing } = indexEdges(edges);
  const visited = new Set<string>(),
    order: string[] = [],
    groups: string[][] = [];
  for (const root of files) {
    if (visited.has(root)) continue;
    const stack = [{ path: root, i: 0 }];
    visited.add(root);
    while (stack.length) {
      const top = stack.at(-1)!;
      const next = outgoing.get(top.path)?.[top.i++];
      if (next === undefined) {
        order.push(top.path);
        stack.pop();
      } else if (!visited.has(next)) {
        visited.add(next);
        stack.push({ path: next, i: 0 });
      }
    }
  }
  visited.clear();
  for (const root of order.reverse()) {
    if (visited.has(root)) continue;
    const group = [root];
    visited.add(root);
    for (const path of group)
      for (const next of incoming.get(path) ?? []) {
        if (!visited.has(next)) {
          visited.add(next);
          group.push(next);
        }
      }
    if (group.length > 1 || outgoing.get(root)?.includes(root)) groups.push(group.sort());
  }
  return groups;
}

export function reverseImpact(file: string, edges: DependencyEdge[], maxDepth = Infinity) {
  const { incoming } = indexEdges(edges);
  const found = [{ path: file, depth: 0 }];
  const seen = new Set([file]);
  for (const { path, depth } of found) {
    if (depth >= maxDepth) break;
    for (const next of incoming.get(path) ?? []) {
      if (!seen.has(next)) {
        seen.add(next);
        found.push({ path: next, depth: depth + 1 });
      }
    }
  }
  return found.slice(1);
}

export function dependencyPath(from: string, to: string, edges: DependencyEdge[]) {
  const { outgoing } = indexEdges(edges);
  const queue = [from],
    previous = new Map<string, string>();
  previous.set(from, "");
  for (const path of queue) {
    if (path === to) {
      const chain: string[] = [];
      for (let p = path; p; p = previous.get(p) ?? "") chain.push(p);
      return chain.reverse();
    }
    for (const next of outgoing.get(path) ?? [])
      if (!previous.has(next)) {
        previous.set(next, path);
        queue.push(next);
      }
  }
  return [];
}
