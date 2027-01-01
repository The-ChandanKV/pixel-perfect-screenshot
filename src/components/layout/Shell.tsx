import { Watch } from "../workspace/Watch";
import { useState, useEffect } from "react";
import { Link, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import {
  Orbit,
  GitCompare,
  Gauge,
  MessageSquareText,
  PanelLeft,
  LayoutDashboard,
  Workflow,
  Layers,
  FolderCode,
  ScanSearch,
  Lightbulb,
  Search,
  FileDown,
  Bookmark,
  History,
  Settings,
  CheckCircle2,
  ShieldCheck,
  Download,
  Menu,
  X,
} from "lucide-react";
import { useWorkspace, openProject, update } from "@/stores/workspace";
import { useProjectNav, type Page } from "@/hooks/useProjectNav";
import { Logo, Theme, Loading } from "../common/Common";
import { useIsMobile } from "@/hooks/use-mobile";
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from "../ui/resizable";

const sections: [string, [Page | "workspace" | "settings", string, typeof Menu][]][] = [
  [
    "Repository",
    [
      ["", "Overview", LayoutDashboard],
      ["graph", "Dependency Graph", Workflow],
      ["architecture", "Architecture", Layers],
      ["code", "Code Explorer", FolderCode],
    ],
  ],
  [
    "Analysis",
    [
      ["impact", "Impact Analysis", ScanSearch],
      ["insights", "Code Insights", Lightbulb],
      ["quality", "Quality", Gauge],
      ["changes", "Changes", GitCompare],
      ["visuals", "Visualizations", Orbit],
      ["assistant", "Assistant", MessageSquareText],
      ["search", "Search", Search],
      ["reports", "Reports", FileDown],
    ],
  ],
  [
    "Workspace",
    [
      ["bookmarks", "Bookmarks", Bookmark],
      ["workspace", "Recent Projects", History],
      ["settings", "Settings", Settings],
    ],
  ],
];
function Sidebar() {
  const go = useProjectNav(),
    navigate = useNavigate(),
    pathname = useLocation({ select: (l) => l.pathname });
  return (
    <nav className="side">
      <button
        className="icon mobile-only"
        title="Close navigation"
        onClick={() => update({ mobile: false })}
      >
        <X />
      </button>
      {sections.map(([label, items]) => (
        <div key={label}>
          <small>{label}</small>
          {items.map(([page, name, Icon]) => (
            <button
              key={page}
              className={
                pathname.split("/").filter(Boolean)[2] === (page || undefined) ? "active" : ""
              }
              onClick={() => {
                update({ mobile: false });
                if (page === "settings" || page === "workspace")
                  void navigate({ to: page === "settings" ? "/settings" : "/workspace" });
                else void go(page);
              }}
            >
              <Icon />
              {name}
            </button>
          ))}
        </div>
      ))}
    </nav>
  );
}

export function Shell({ id }: { id: string }) {
  const { project: p, ready, collapsed, recent, path, mobile } = useWorkspace();
  const narrow = useIsMobile();
  const navigate = useNavigate(),
    go = useProjectNav();
  const [error, fail] = useState("");
  useEffect(() => {
    if (!ready) return;
    const ctrl = new AbortController();
    openProject(id, ctrl.signal).catch((e) => fail(e.message));
    return () => ctrl.abort();
  }, [id, ready]);
  if (error)
    return (
      <main className="standalone stack">
        <h1>Project unavailable</h1>
        <p>{error}</p>
        <Link to="/workspace" className="btn">
          Back to workspace
        </Link>
      </main>
    );
  if (!p || p.id !== id) return <Loading />;
  const a = p.analysis,
    m = a.metrics;
  return (
    <div className="ide">
      <header className="bar">
        <button
          className="icon mobile-only"
          title="Open navigation"
          onClick={() => update({ mobile: true })}
        >
          <Menu />
        </button>
        <Logo />
        <button
          title="Toggle sidebar"
          className="icon desktop"
          onClick={() => update({ collapsed: !collapsed })}
        >
          <PanelLeft />
        </button>
        <select
          aria-label="Repository"
          value={p.id}
          onChange={(e) =>
            e.target.value
              ? navigate({ to: "/project/$id", params: { id: e.target.value } })
              : navigate({ to: "/workspace" })
          }
        >
          {recent.map((r) => (
            <option value={r.id} key={r.id}>
              {r.name}
            </option>
          ))}
          <option value="">Open project…</option>
        </select>
        <button
          className="searchbox"
          title="Search commands and files"
          onClick={() => update({ palette: true })}
        >
          <Search />
          <span>Search repository</span>
          <kbd>Ctrl K</kbd>
        </button>
        <small className="status">
          <CheckCircle2 />
          Analyzed
        </small>
        <button className="icon" title="Export" onClick={() => go("reports")}>
          <Download />
        </button>
        <Link className="icon" title="Settings" to="/settings">
          <Settings />
        </Link>
        <Theme />
      </header>
      <div className="work">
        {mobile && (
          <>
            <button
              aria-label="Dismiss"
              className="backdrop"
              onClick={() => update({ mobile: false })}
            />
            <div className="drawer">
              <Sidebar />
            </div>
          </>
        )}
        <ResizablePanelGroup orientation="horizontal">
          {!collapsed && !narrow && (
            <ResizablePanel
              id="navigation"
              className="desktop"
              defaultSize="214px"
              minSize="185px"
              maxSize="320px"
            >
              <Sidebar />
            </ResizablePanel>
          )}
          {!collapsed && !narrow && <ResizableHandle className="desktop" />}
          <ResizablePanel id="view" minSize="25%">
            <main className="view">
              <Outlet />
            </main>
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>
      <footer className="statusbar">
        <Watch id={id} />
        <span>{m.totalFiles} files</span>
        <span>{m.internalDependencies} dependencies</span>
        <span>{a.warnings.length + m.unresolvedImports} warnings</span>
        <span>{a.files.find((f) => f.path === path)?.language}</span>
        <span>
          <ShieldCheck />
          Local processing
        </span>
      </footer>
    </div>
  );
}
