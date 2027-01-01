// The CommonJS entry falls back to window.graphlib in optimized module workers.
// Dagre's standalone distribution includes graphlib and lodash.
import dagre from "dagre/dist/dagre.min.js";
import type { Wire } from "../services/graphService";
self.onmessage = ({
  data,
}: MessageEvent<{ ids: string[]; wires: Wire[]; direction: string; spacing: number }>) => {
  try {
    const graph = new dagre.graphlib.Graph();
    graph.setGraph({
      rankdir: data.direction,
      nodesep: data.spacing,
      ranksep: data.spacing + 50,
      ranker: data.ids.length < 100 ? "network-simplex" : "longest-path",
    });
    graph.setDefaultEdgeLabel(() => ({}));
    const connected = new Set(data.wires.flatMap((w) => [w.source, w.target]));
    const isolated = data.ids.filter((id) => !connected.has(id));
    for (const id of connected) graph.setNode("n:" + id, { width: 220, height: 90 });
    for (const e of data.wires) graph.setEdge("n:" + e.source, "n:" + e.target);
    if (connected.size) dagre.layout(graph);
    self.postMessage(
      Object.fromEntries(
        data.ids.map((id) => {
          if (!connected.has(id)) {
            const index = isolated.indexOf(id);
            const columns = Math.max(1, Math.ceil(Math.sqrt(isolated.length)));
            return [
              id,
              {
                x: (index % columns) * (220 + data.spacing),
                y:
                  (graph.graph().height || 0) +
                  data.spacing +
                  Math.floor(index / columns) * (90 + data.spacing),
              },
            ];
          }
          const p = graph.node("n:" + id);
          return [id, { x: p.x - 110, y: p.y - 45 }];
        }),
      ),
    );
  } catch {
    self.postMessage(null);
  }
};
