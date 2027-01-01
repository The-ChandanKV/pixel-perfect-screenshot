import { useMemo, useRef, useState, lazy, Suspense, useEffect } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Link } from "@tanstack/react-router";
import {
  Folder,
  FolderOpen,
  FileCode2,
  Search,
  WrapText,
  Copy,
  PanelLeft,
  PanelRight,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useProject, useWorkspace, selectFile } from "@/stores/workspace";
import { useIsMobile } from "@/hooks/use-mobile";
import { useDebounced } from "@/hooks/useProjectNav";
import { Inspector } from "../graph/Inspector";
import { Star, Loading } from "../common/Common";
import { ResizablePanelGroup, ResizableHandle, ResizablePanel } from "../ui/resizable";
const Editor = lazy(() => import("./Editor"));
function Tree({ choose }: { choose: (p: string) => void }) {
  const p = useProject(),
    path = useWorkspace((s) => s.path);
  const [closed, collapse] = useState<string[]>([]),
    [filter, set] = useState(""),
    q = useDebounced(filter).toLowerCase();
  const parent = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => {
    const seen = new Set<string>(),
      list: { id: string; name: string; depth: number; folder: boolean }[] = [];
    for (const f of [...p.analysis.files].sort((a, b) => a.path.localeCompare(b.path))) {
      if (!f.path.toLowerCase().includes(q)) continue;
      const parts = f.path.split("/");
      let id = "";
      for (const [depth, name] of parts.entries()) {
        id = id ? id + "/" + name : name;
        if (!seen.has(id)) {
          seen.add(id);
          list.push({ id, name, depth, folder: depth < parts.length - 1 });
        }
        if (!q && closed.includes(id)) break;
      }
    }
    return list;
  }, [p.analysis.files, q, closed]);
  const v = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parent.current,
    estimateSize: () => 31,
    overscan: 10,
  });
  return (
    <div className="tree">
      <input value={filter} placeholder="Filter files…" onChange={(e) => set(e.target.value)} />
      {p.bookmarks.length > 0 && (
        <details>
          <summary>Bookmarks · {p.bookmarks.length}</summary>
          {p.bookmarks.map((b) => (
            <button key={b} onClick={() => choose(b)}>
              {b}
            </button>
          ))}
        </details>
      )}
      <div className="tree-scroll" ref={parent}>
        <div style={{ height: v.getTotalSize(), position: "relative" }}>
          {v.getVirtualItems().map((item) => {
            const r = rows[item.index]!;
            const isClosed = closed.includes(r.id);
            return (
              <button
                key={r.id}
                title={r.id}
                className={r.id === path ? "active" : ""}
                style={{
                  position: "absolute",
                  top: item.start,
                  height: 31,
                  paddingLeft: 6 + 12 * r.depth,
                }}
                onClick={() =>
                  r.folder
                    ? collapse(isClosed ? closed.filter((n) => n !== r.id) : [...closed, r.id])
                    : choose(r.id)
                }
              >
                {r.folder ? isClosed ? <Folder /> : <FolderOpen /> : <FileCode2 />}
                <span>{r.name}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
export function Explorer() {
  const p = useProject(),
    { path, line, settings } = useWorkspace(),
    mobile = useIsMobile();
  const file = p.analysis.files.find((f) => f.path === path)!;
  const text = useMemo(
    () => p.sourceFiles?.find((f) => f.path === path)?.content,
    [p.sourceFiles, path],
  );
  const [tabs, change] = useState([path]),
    [wrap, toggle] = useState(() => typeof window !== "undefined" && window.innerWidth < 821),
    [find, search] = useState(0),
    [tree, left] = useState(true),
    [details, right] = useState(true);
  useEffect(() => {
    change((prev) => (prev.includes(path) ? prev : [...prev, path]));
  }, [path]);
  useEffect(() => {
    left(!mobile);
    right(!mobile);
  }, [mobile]);
  function choose(id: string) {
    selectFile(id);
    if (mobile) {
      left(false);
      right(false);
    }
  }
  const inspector = <Inspector path={path} code close={() => right(false)} onSelect={choose} />;
  return (
    <div className="graph-page">
      <div className="toolbar">
        <button
          className="icon"
          title="File tree"
          onClick={() => {
            left(!tree);
            if (mobile) right(false);
          }}
        >
          <PanelLeft />
        </button>
        <code className="grow truncate" style={{ maxWidth: "50%" }}>
          {path.split("/").join(" › ")} · L{line}
        </code>
        <Star path={path} />
        <button
          className="icon"
          title="Find in file"
          disabled={text === undefined}
          onClick={() => search(find + 1)}
        >
          <Search />
        </button>
        <button
          className="icon"
          title="Word wrap"
          aria-pressed={wrap}
          onClick={() => toggle(!wrap)}
        >
          <WrapText />
        </button>
        <button
          className="icon"
          title="Copy source"
          disabled={text === undefined}
          onClick={() =>
            navigator.clipboard.writeText(text!).then(
              () => toast.success("Source copied"),
              () => toast.error("Clipboard unavailable"),
            )
          }
        >
          <Copy />
        </button>
        <button
          className="icon"
          title="Symbols and imports"
          onClick={() => {
            right(!details);
            if (mobile) left(false);
          }}
        >
          <PanelRight />
        </button>
      </div>
      <div className="work">
        <ResizablePanelGroup orientation="horizontal">
          {tree && !mobile && (
            <ResizablePanel id="files" defaultSize="225px" minSize="150px" maxSize="40%">
              <Tree choose={choose} />
            </ResizablePanel>
          )}
          {tree && !mobile && <ResizableHandle />}
          <ResizablePanel id="source" minSize="25%">
            <div className="source">
              <div className="tabs">
                {tabs.map((t) => (
                  <div key={t} className="row">
                    <button
                      title={t}
                      className={t === path ? "active" : ""}
                      onClick={() => choose(t)}
                    >
                      {t.split("/").at(-1)}
                    </button>
                    {tabs.length > 1 && (
                      <button
                        title="Close tab"
                        onClick={() => {
                          const next = tabs.filter((item) => item !== t);
                          change(next);
                          if (t === path) choose(next.at(-1)!);
                        }}
                      >
                        <X />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {text === undefined ? (
                <div className="page stack">
                  <h2>Source was kept in memory</h2>
                  <p>
                    The analysis is still available. Re-import the project to read source files.
                  </p>
                  <Link className="btn" to="/workspace">
                    Re-import repository
                  </Link>
                </div>
              ) : (
                <Suspense fallback={<Loading />}>
                  <Editor
                    text={text}
                    line={line}
                    file={file}
                    wrap={wrap}
                    font={settings.font}
                    theme={settings.theme}
                    find={find}
                  />
                </Suspense>
              )}
            </div>
          </ResizablePanel>
          {details && !mobile && <ResizableHandle />}
          {details && !mobile && (
            <ResizablePanel id="outline" defaultSize="260px" minSize="185px" maxSize="40%">
              {inspector}
            </ResizablePanel>
          )}
        </ResizablePanelGroup>
        {mobile && (tree || details) && (
          <div className="right-drawer" style={{ top: 145 }}>
            {tree ? <Tree choose={choose} /> : inspector}
          </div>
        )}
      </div>
    </div>
  );
}
