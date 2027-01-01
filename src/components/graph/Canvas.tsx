import { useState, useEffect, useMemo, useRef, memo, type CSSProperties } from "react";
import {
  ReactFlow,
  Handle,
  Position,
  MarkerType,
  MiniMap,
  useNodesState,
  type Node,
  type NodeProps,
  type Edge,
  type ReactFlowInstance,
} from "@xyflow/react";
import {
  TriangleAlert,
  Atom,
  Folder,
  FileCode2,
  Plus,
  Minus,
  Maximize,
  Minimize,
  Scan,
  Save,
  Download,
  RotateCcw,
} from "lucide-react";
import { toast } from "sonner";
import { patchProject, useWorkspace } from "@/stores/workspace";
import { subset, type Diagram, type Item } from "@/services/graphService";
import { Loading } from "../common/Common";

type FlowNode = Node<
  { item: Item; vertical: boolean; compact: boolean; active: boolean },
  "module"
>;
const Module = memo(function Module({
  data: { item, vertical, compact, active },
  selected,
}: NodeProps<FlowNode>) {
  const f = item.file;
  return (
    <div
      className={"module " + (compact ? "compact " : "") + (active || selected ? "picked" : "")}
      style={{ "--tone": item.color } as CSSProperties}
      title={item.id}
    >
      <Handle type="target" position={vertical ? Position.Top : Position.Left} />
      <div className="module-line">
        <span className="glyph">
          {item.members ? (
            <Folder />
          ) : f?.kind === "tsx" || f?.kind === "jsx" ? (
            <Atom />
          ) : f?.kind === "ts" ? (
            "TS"
          ) : f?.kind === "js" ? (
            "JS"
          ) : (
            <FileCode2 />
          )}
        </span>
        <div className="min-w-0 grow">
          <strong>{item.label}</strong>
          {!compact && <small>{item.sub}</small>}
        </div>
        {!compact && item.warning && <TriangleAlert size={14} color="#f59e0b" />}
      </div>
      {!compact && f && (
        <div className="module-meta">
          <span>{f.language}</span>
          <span>
            ↑ {f.imports.length} · ↓ {item.inc ?? 0}
          </span>
        </div>
      )}
      <Handle type="source" position={vertical ? Position.Bottom : Position.Right} />
    </div>
  );
});
const types = { module: Module };
type Positions = Record<string, { x: number; y: number }>;
type Props = {
  diagram: Diagram;
  active?: string;
  select: (id: string) => void;
  open?: (id: string) => void;
  context?: (id: string, x: number, y: number) => void;
  direction?: "LR" | "TB";
  compact?: boolean;
  editable?: boolean;
  positions?: Positions;
  impact?: boolean;
  preview?: boolean;
};
export function Canvas({
  diagram,
  active,
  select,
  open,
  context,
  direction,
  compact = false,
  editable = false,
  positions,
  impact = false,
  preview = false,
}: Props) {
  const settings = useWorkspace((s) => s.settings);
  const vertical = !preview && (direction ?? settings.direction) === "TB";
  const [instance, init] = useState<ReactFlowInstance<FlowNode, Edge>>();
  const [nodes, setNodes, change] = useNodesState<FlowNode>([]);
  const [layout, setLayout] = useState<Positions>({});
  const [limit, more] = useState(120),
    [reset, reflow] = useState(0),
    [full, expand] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const selection = useRef(active);
  selection.current = active;
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(pending.current), []);
  const visible = useMemo(() => subset(diagram, diagram.items.slice(0, limit)), [diagram, limit]);
  const { items, wires } = visible;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") expand(false);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  useEffect(() => {
    if (!items.length) {
      setNodes([]);
      return;
    }
    if (preview) {
      setLayout(Object.fromEntries(items.map((i) => [i.id, { x: i.x!, y: i.y! }])));
      return;
    }
    const worker = new Worker(new URL("../../workers/layout.worker.ts", import.meta.url), {
      type: "module",
    });
    const grid = () =>
      setLayout(
        Object.fromEntries(
          items.map(({ id }, i) => [id, { x: (i % 10) * 290, y: Math.floor(i / 10) * 130 }]),
        ),
      );
    worker.onmessage = (e) => {
      if (e.data) setLayout(e.data);
      else grid();
      worker.terminate();
    };
    worker.onerror = () => {
      toast.error("Layout worker unavailable. Using a grid.");
      grid();
      worker.terminate();
    };
    if (items.length > 300 || wires.length > 650) {
      grid();
      worker.terminate();
    } else
      worker.postMessage({
        ids: items.map((i) => i.id),
        wires,
        direction: vertical ? "TB" : "LR",
        spacing: settings.spacing,
      });
    return () => worker.terminate();
  }, [items, wires, vertical, settings.spacing, preview, setNodes, reset]);
  useEffect(() => {
    if (!items.every((i) => layout[i.id])) return;
    setNodes(
      items.map((item) => ({
        id: item.id,
        type: "module",
        ariaLabel: item.label,
        position: (!reset && positions?.[item.id]) || layout[item.id]!,
        data: { item, vertical, compact, active: false },
      })),
    );
  }, [items, layout, setNodes, vertical, compact, positions, reset]);
  useEffect(() => {
    if (!instance) return;
    const fit = () => {
      const current = instance.getNodes();
      if (!current.length) return;
      if (editable && current.length > 12 && !full) {
        const anchor =
          current.find((n) => n.id === selection.current) ??
          current.reduce((a, b) => ((b.data.item.out ?? 0) > (a.data.item.out ?? 0) ? b : a));
        if (anchor) {
          void instance.setCenter(anchor.position.x + 200, anchor.position.y + 45, {
            zoom: container.current!.clientWidth < 500 ? 0.62 : 0.76,
          });
          return;
        }
      }
      void instance.fitView({ padding: preview ? "5%" : "7%", maxZoom: preview ? 1.3 : 1.1 });
    };
    const t = setTimeout(fit, 75);
    const observer = new ResizeObserver(fit);
    if (container.current) observer.observe(container.current);
    return () => {
      clearTimeout(t);
      observer.disconnect();
    };
  }, [instance, layout, preview, full, editable]);
  const { edges, related } = useMemo(() => {
    const related = new Set<string>();
    const colors = new Map(items.map((item) => [item.id, item.color]));
    const edges: Edge[] = wires.map((w, i) => {
      const out = w.source === active,
        inc = w.target === active;
      if (out || inc) {
        related.add(w.target);
        related.add(w.source);
      }
      const targetColor = colors.get(w.target);
      const color = preview
        ? targetColor
        : impact
          ? colors.get(w.source)
          : w.cycle
            ? "#ef4444"
            : inc
              ? "#22d3ee"
              : out
                ? "#a78bfa"
                : "#64748b";
      return {
        ...w,
        id: "edge" + i,
        type: preview ? "default" : settings.style,
        animated: !!(out || inc) && settings.animate && !settings.reduced,
        style: {
          stroke: color ?? "#8b5cf6",
          strokeWidth: preview ? 2.1 : out || inc || w.cycle ? 2.4 : 1.5,
          opacity: out || inc || w.cycle ? 1 : preview ? 0.68 : active && !impact ? 0.25 : 0.85,
        },
        ...(!preview && {
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color: color ?? "#64748b",
            width: 18,
            height: 18,
          },
        }),
        ...(w.count && {
          label: String(w.count),
          labelStyle: { fill: "var(--foreground)" },
          labelBgStyle: { fill: "var(--card)" },
        }),
      };
    });
    return { edges, related };
  }, [active, wires, items, settings, impact, preview]);
  const styled = useMemo(
    () =>
      nodes.map((n) => ({
        ...n,
        data: { ...n.data, active: n.id === active },
        style: {
          opacity:
            !preview && !impact && active && active !== n.id && !related.has(n.id) ? 0.35 : 1,
        },
      })),
    [nodes, active, related, preview, impact],
  );
  async function saveImage() {
    const el = container.current?.querySelector<HTMLElement>(".react-flow__viewport");
    if (!el || !instance) return;
    try {
      const { toPng } = await import("html-to-image");
      const b = instance.getNodesBounds(nodes),
        scale = Math.min(2, 6500 / Math.max(b.width + 100, b.height + 100));
      const url = await toPng(el, {
        backgroundColor: getComputedStyle(document.body).backgroundColor,
        width: b.width + 100,
        height: b.height + 100,
        pixelRatio: scale,
        skipFonts: true,
        style: { transform: "translate(" + (50 - b.x) + "px," + (50 - b.y) + "px)" },
      });
      const link = document.createElement("a");
      link.download = "dependencies.png";
      link.href = url;
      link.click();
    } catch {
      toast.error("Could not export. Try a smaller graph.");
    }
  }
  return (
    <div className={"canvas " + (full ? "full " : "") + (preview ? "preview" : "")} ref={container}>
      <div className="tools">
        {editable && (
          <>
            <button
              title="Reset layout"
              onClick={() => {
                patchProject({ positions: {} });
                reflow((v) => v + 1);
              }}
            >
              <RotateCcw />
            </button>
            <button
              title="Save layout"
              onClick={() => {
                patchProject({
                  positions: Object.fromEntries(nodes.map((n) => [n.id, n.position])),
                });
                toast.success("Layout saved");
              }}
            >
              <Save />
            </button>
            <button title="Download PNG" onClick={saveImage}>
              <Download />
            </button>
          </>
        )}
        <button title="Zoom out" onClick={() => instance?.zoomOut()}>
          <Minus />
        </button>
        <button title="Zoom in" onClick={() => instance?.zoomIn()}>
          <Plus />
        </button>
        <button title="Fit to screen" onClick={() => instance?.fitView({ padding: "6%" })}>
          <Scan />
        </button>
        <button title="Fullscreen" onClick={() => expand(!full)}>
          {full ? <Minimize /> : <Maximize />}
        </button>
      </div>
      {!items.length ? (
        <p className="empty">No files match these filters.</p>
      ) : (
        <>
          {!nodes.length && <Loading />}
          <ReactFlow<FlowNode, Edge>
            nodes={styled}
            edges={edges}
            nodeTypes={types}
            onNodesChange={change}
            onInit={init}
            minZoom={0.015}
            maxZoom={3}
            onNodeClick={(_, n) => {
              clearTimeout(pending.current);
              if (open && !preview) pending.current = setTimeout(() => select(n.id), 230);
              else select(n.id);
            }}
            onNodeDoubleClick={(_, n) => {
              clearTimeout(pending.current);
              open?.(n.id);
            }}
            onNodeContextMenu={(e, n) => {
              if (context) {
                e.preventDefault();
                context(n.id, e.clientX, e.clientY);
              }
            }}
            nodesConnectable={false}
            zoomOnDoubleClick={false}
            zoomOnScroll={!preview}
            preventScrolling={!preview}
            deleteKeyCode={null}
            onlyRenderVisibleElements={items.length > 150 && !editable}
          >
            {editable && settings.map && (
              <MiniMap
                pannable
                zoomable
                nodeColor={(n) => (n as FlowNode).data.item.color}
                style={{ width: 146, height: 90 }}
              />
            )}
          </ReactFlow>
        </>
      )}
      {items.length < diagram.items.length && (
        <button className="btn more" onClick={() => more((n) => n + 120)}>
          Showing {items.length} / {diagram.items.length} · Load more
        </button>
      )}
    </div>
  );
}
