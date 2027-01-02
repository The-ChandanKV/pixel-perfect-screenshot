import { useMemo, useState, useRef, useEffect } from "react";
import { SlidersHorizontal, PanelRight, ArrowDownUp } from "lucide-react";
import { toast } from "sonner";
import {
  patchProject,
  useProject,
  useWorkspace,
  update,
  selectFile,
  bookmark,
} from "@/stores/workspace";
import { useProjectNav, useDebounced } from "@/hooks/useProjectNav";
import { fileGraph, architecture, neighbors, subset } from "@/services/graphService";
import {
  decodeShareableQuery,
  encodeShareableQuery,
  runGraphQuery,
  type GraphQueryKind,
  type SavedQuery,
} from "@/services/graphQuery";
import { Canvas } from "./Canvas";
import { Inspector } from "./Inspector";
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from "../ui/resizable";
import { useIsMobile } from "@/hooks/use-mobile";
export function Graph() {
  const p = useProject(),
    a = p.analysis,
    go = useProjectNav(),
    mobile = useIsMobile();
  const { path, settings, inspector } = useWorkspace();
  const [input, set] = useState(""),
    q = useDebounced(input).toLowerCase();
  const [lang, language] = useState(""),
    [dir, folder] = useState(""),
    [external, packages] = useState(false),
    [isolated, isolates] = useState(true),
    [cycles, circular] = useState(false),
    [grouped, group] = useState(false),
    [filters, toggle] = useState(false);
  const [direction, orient] = useState(settings.direction),
    [depth, depthSet] = useState(0),
    [mode, view] = useState("both");
  const [queryOpen, setQueryOpen] = useState(false);
  const [qKind, setQKind] = useState<GraphQueryKind>("cycles");
  const [qName, setQName] = useState("");
  const [qFrom, setQFrom] = useState("");
  const [qTo, setQTo] = useState("");
  const [qFilter, setQFilter] = useState("");
  const [qLang, setQLang] = useState("");
  const [qImport, setQImport] = useState("");
  const [qResult, setQResult] = useState<ReturnType<typeof runGraphQuery>>();
  const [menu, show] = useState<{ id: string; x: number; y: number }>();
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (menu) menuRef.current?.querySelector("button")?.focus();
  }, [menu]);
  const whole = useMemo(() => fileGraph(a, external), [a, external]);
  const focus = depth ? path : "";
  const selected = inspector || depth ? path : undefined;
  const [useSaved, setUseSaved] = useState(true);
  const index = whole.items.findIndex((i) => i.id === path);
  const promote = index >= 120 ? path : "";
  const diagram = useMemo(() => {
    if (grouped) return architecture(a, "folder");
    const scope = focus ? neighbors(whole, focus, depth, mode) : null;
    const circularFiles = new Set(a.circularGroups.flat());
    const items = whole.items.filter(
      ({ id, file, inc, out }) =>
        (!scope || scope.has(id)) &&
        (!lang || file?.language === lang) &&
        (!dir || file?.directory === dir) &&
        (!q || id.toLowerCase().includes(q)) &&
        (!cycles || circularFiles.has(id)) &&
        (isolated || inc || out || !file),
    );
    if (promote) items.sort((a, b) => Number(b.id === promote) - Number(a.id === promote));
    return subset(whole, items);
  }, [whole, focus, depth, mode, lang, dir, q, cycles, isolated, grouped, a, promote]);
  function choose(id: string) {
    if (id.startsWith("group:")) {
      group(false);
      folder(id.slice(6));
      toggle(true);
      return;
    }
    if (id.startsWith("external:")) {
      toast.info("External import · " + id.slice(9));
      return;
    }
    selectFile(id);
    update({ inspector: true });
    show(undefined);
  }
  const menuActions = menu
    ? {
        "View source": () => go("code", menu.id),
        "View dependencies": () => {
          view("dependencies");
          depthSet(1);
        },
        "View dependents": () => {
          view("dependents");
          depthSet(1);
        },
        "Analyse impact": () => go("impact", menu.id),
        "Focus node": () => {
          view("both");
          depthSet(1);
        },
        "Copy path": () =>
          navigator.clipboard.writeText(menu.id).then(
            () => toast.success("Path copied"),
            () => toast.error("Clipboard unavailable"),
          ),
        Bookmark: () => bookmark(menu.id),
      }
    : {};
  const inspect = (
    <Inspector path={path} close={() => update({ inspector: false })} onSelect={choose} />
  );
  return (
    <div className="graph-page">
      <div className="toolbar">
        <h2>Dependency Graph</h2>
        <input
          value={input}
          onChange={(e) => {
            set(e.target.value);
            group(false);
          }}
          placeholder="Find a file…"
          aria-label="Search nodes"
        />
        <button className="btn" onClick={() => setQueryOpen(!queryOpen)}>
          Queries
        </button>
        <button className="btn" onClick={() => toggle(!filters)}>
          <SlidersHorizontal />
          Filters
        </button>
        <button
          className="icon"
          title="Switch layout"
          onClick={() => {
            setUseSaved(false);
            orient(direction === "LR" ? "TB" : "LR");
          }}
        >
          <ArrowDownUp />
        </button>
        <button
          className="icon"
          title="Inspector"
          onClick={() => update({ inspector: !inspector })}
        >
          <PanelRight />
        </button>
      </div>
      {queryOpen && (
        <div
          className="toolbar filters"
          style={{ flexDirection: "column", alignItems: "stretch", gap: 8 }}
        >
          <div className="row" style={{ flexWrap: "wrap" }}>
            <input
              placeholder="Query name"
              value={qName}
              onChange={(e) => setQName(e.target.value)}
            />
            <select
              aria-label="Query kind"
              value={qKind}
              onChange={(e) => setQKind(e.target.value as GraphQueryKind)}
            >
              <option value="cycles">Cycles</option>
              <option value="paths">Shortest path</option>
              <option value="dependencies">Dependencies</option>
              <option value="dependents">Dependents</option>
              <option value="api">API routes</option>
              <option value="findings">Findings</option>
              <option value="language">Language relationships</option>
            </select>
            {qKind === "paths" && (
              <>
                <input
                  placeholder="From file"
                  value={qFrom}
                  onChange={(e) => setQFrom(e.target.value)}
                />
                <input placeholder="To file" value={qTo} onChange={(e) => setQTo(e.target.value)} />
              </>
            )}
            {(qKind === "dependencies" || qKind === "dependents") && (
              <input
                placeholder="Target file"
                value={qFrom}
                onChange={(e) => setQFrom(e.target.value)}
              />
            )}
            {qKind === "language" && (
              <select value={qLang} onChange={(e) => setQLang(e.target.value)}>
                <option value="">All languages</option>
                {a.metrics.languages.map((l) => (
                  <option key={l.language}>{l.language}</option>
                ))}
              </select>
            )}
            <input
              placeholder="Filter text"
              value={qFilter}
              onChange={(e) => setQFilter(e.target.value)}
            />
            <button
              className="btn primary"
              onClick={() => {
                const qObj: SavedQuery = {
                  id: String(Date.now()),
                  name: qName.trim() || qKind,
                  kind: qKind,
                  createdAt: new Date().toISOString(),
                  ...(qFrom ? { from: qFrom, target: qFrom } : {}),
                  ...(qTo ? { to: qTo } : {}),
                  ...(qFilter ? { filter: qFilter } : {}),
                  ...(qLang ? { language: qLang } : {}),
                };
                const res = runGraphQuery(qObj, a, p.rules);
                setQResult(res);
                if (res.highlightedFiles[0]) selectFile(res.highlightedFiles[0]);
              }}
            >
              Run query
            </button>
            <button
              className="btn"
              onClick={() => {
                const qObj: SavedQuery = {
                  id: String(Date.now()),
                  name: qName.trim() || qKind,
                  kind: qKind,
                  createdAt: new Date().toISOString(),
                  ...(qFrom ? { from: qFrom, target: qFrom } : {}),
                  ...(qTo ? { to: qTo } : {}),
                  ...(qFilter ? { filter: qFilter } : {}),
                  ...(qLang ? { language: qLang } : {}),
                };
                patchProject({ queries: [...(p.queries ?? []), qObj] });
                toast.success("Query saved locally.");
              }}
            >
              Save
            </button>
            <input
              placeholder="Paste shared query…"
              value={qImport}
              onChange={(e) => setQImport(e.target.value)}
            />
            <button
              className="btn"
              disabled={!qImport.trim()}
              onClick={() => {
                try {
                  const decoded = decodeShareableQuery(qImport);
                  patchProject({
                    queries: [...(p.queries ?? []), { ...decoded, id: String(Date.now()) }],
                  });
                  setQImport("");
                  toast.success(`Imported query "${decoded.name}".`);
                } catch (err) {
                  toast.error((err as Error).message);
                }
              }}
            >
              Import
            </button>
          </div>
          {!!p.queries?.length && (
            <div className="row" style={{ flexWrap: "wrap" }}>
              {p.queries.map((sq) => (
                <div key={sq.id} className="row">
                  <button className="btn" onClick={() => setQResult(runGraphQuery(sq, a, p.rules))}>
                    {sq.name}
                  </button>
                  <button
                    className="btn"
                    title="Copy shareable string (contains query filters/paths)"
                    onClick={() =>
                      navigator.clipboard.writeText(encodeShareableQuery(sq)).then(
                        () =>
                          toast.success("Shareable query copied (review paths before sharing)."),
                        () => toast.error("Clipboard unavailable."),
                      )
                    }
                  >
                    Share
                  </button>
                  <button
                    title="Delete saved query"
                    onClick={() =>
                      patchProject({ queries: (p.queries ?? []).filter((x) => x.id !== sq.id) })
                    }
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
          {qResult && (
            <div className="notice">
              <strong>{qResult.summary}</strong>{" "}
              {qResult.rows.slice(0, 8).map((r, i) => (
                <button key={i} className="underline ml-2" onClick={() => r.file && choose(r.file)}>
                  {r.title}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {filters && (
        <div className="toolbar filters">
          <button
            className="btn"
            onClick={() => {
              const name = prompt("Name this view")?.trim();
              if (!name) return;
              const next = {
                name,
                input,
                lang,
                dir,
                path,
                depth,
                mode,
                external,
                isolated,
                cycles,
                grouped,
                direction,
                positions: p.positions,
              };
              patchProject({ views: [...(p.views ?? []).filter((v) => v.name !== name), next] });
              toast.success("View saved.");
            }}
          >
            Save view
          </button>
          {p.views?.map((v) => (
            <div key={v.name} className="row">
              <button
                className="btn"
                onClick={() => {
                  set(v.input);
                  language(v.lang);
                  folder(v.dir);
                  depthSet(v.depth);
                  view(v.mode);
                  packages(v.external);
                  isolates(v.isolated);
                  circular(v.cycles);
                  group(v.grouped);
                  orient(v.direction);
                  selectFile(a.files.some((f) => f.path === v.path) ? v.path : a.files[0]!.path);
                  patchProject({ positions: v.positions });
                  setUseSaved(true);
                }}
              >
                {v.name}
              </button>
              <button
                title={"Remove " + v.name}
                onClick={() => patchProject({ views: (p.views ?? []).filter((x) => x !== v) })}
              >
                ×
              </button>
            </div>
          ))}
          <select value={lang} aria-label="Language" onChange={(e) => language(e.target.value)}>
            <option value="">All languages</option>
            {a.metrics.languages.map((l) => (
              <option key={l.language}>{l.language}</option>
            ))}
          </select>
          <select value={dir} aria-label="Directory" onChange={(e) => folder(e.target.value)}>
            <option value="">All directories</option>
            {[...new Set(a.files.map((f) => f.directory))].sort().map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
          <select
            value={depth}
            aria-label="Depth"
            onChange={(e) => {
              depthSet(+e.target.value);
              view("both");
            }}
          >
            <option value="0">All depths</option>
            {[1, 2, 3, 4, 5].map((i) => (
              <option key={i} value={i}>
                Depth {i}
              </option>
            ))}
          </select>
          {(
            [
              ["External", external, packages],
              ["Isolated", isolated, isolates],
              ["Cycles only", cycles, circular],
              ["Group folders", grouped, group],
            ] as const
          ).map(([label, checked, change]) => (
            <label key={label}>
              <input type="checkbox" checked={checked} onChange={() => change(!checked)} />
              {label}
            </label>
          ))}
        </div>
      )}
      {(depth > 0 || grouped || dir) && (
        <button
          className="notice"
          onClick={() => {
            depthSet(0);
            group(false);
            folder("");
          }}
        >
          {grouped ? "Folder overview" : dir || path + " · " + mode + " · depth " + depth} · Clear
          focus ×
        </button>
      )}
      <div className="work">
        <ResizablePanelGroup orientation="horizontal">
          <ResizablePanel id="graph" minSize="30%">
            <Canvas
              diagram={diagram}
              {...(selected && !grouped ? { active: selected } : {})}
              select={choose}
              open={(id) => (id.includes(":") ? choose(id) : void go("code", id))}
              editable
              direction={direction}
              {...(useSaved ? { positions: p.positions } : {})}
              context={(id, x, y) => {
                if (!id.includes(":")) {
                  choose(id);
                  show({ id, x: Math.min(x, innerWidth - 210), y: Math.min(y, innerHeight - 285) });
                }
              }}
            />
          </ResizablePanel>
          {inspector && !mobile && <ResizableHandle />}
          {inspector && !mobile && (
            <ResizablePanel id="details" defaultSize="300px" minSize="235px" maxSize="45%">
              {inspect}
            </ResizablePanel>
          )}
        </ResizablePanelGroup>
        {mobile && inspector && <div className="right-drawer">{inspect}</div>}
      </div>
      <div className="legend">
        <span>{diagram.items.length} nodes</span>
        <span className="violet">● Dependencies</span>
        <span className="cyan">● Dependents</span>
        <span className="red">● Cycle</span>
        <span>↑ imports · ↓ dependents</span>
      </div>
      {menu && (
        <div
          className="context"
          role="menu"
          ref={menuRef}
          style={{ left: menu.x, top: menu.y }}
          onKeyDown={(e) => {
            if (e.key === "Escape") show(undefined);
          }}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) show(undefined);
          }}
        >
          {Object.entries(menuActions).map(([label, run]) => (
            <button
              role="menuitem"
              key={label}
              onClick={() => {
                run();
                show(undefined);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
