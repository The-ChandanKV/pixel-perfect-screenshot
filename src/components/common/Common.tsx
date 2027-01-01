import { Link } from "@tanstack/react-router";
import { Sun, Moon, Bookmark, FileCode2 } from "lucide-react";
import type { ReactNode } from "react";
import { bookmark, toggleTheme, useProject } from "@/stores/workspace";
import { useProjectNav } from "@/hooks/useProjectNav";
export function Logo() {
  return (
    <Link to="/" className="brand">
      <img src="/favicon.svg" width="30" height="32" alt="" />
      RepoLens
    </Link>
  );
}
export function Theme() {
  return (
    <button className="icon" title="Toggle theme" aria-label="Toggle theme" onClick={toggleTheme}>
      <Sun className="sun" />
      <Moon className="moon" />
    </button>
  );
}
export function SimpleBar() {
  return (
    <header className="bar">
      <Logo />
      <div className="grow" />
      <Link to="/workspace">Workspace</Link>
      <Theme />
      <Link to="/settings">Settings</Link>
    </header>
  );
}
export function Title({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <div className="title row">
      <div className="grow">
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {children}
    </div>
  );
}
export function FileLink({
  path,
  line = 1,
  label,
}: {
  path: string;
  line?: number;
  label?: string;
}) {
  const go = useProjectNav();
  return (
    <button className="filelink" title={path} onClick={() => go("code", path, line)}>
      <FileCode2 />
      {label ?? path}
    </button>
  );
}
export function Star({ path }: { path: string }) {
  const on = useProject().bookmarks.includes(path);
  return (
    <button
      className="icon"
      title={on ? "Remove bookmark" : "Bookmark"}
      aria-pressed={on}
      onClick={() => bookmark(path)}
    >
      <Bookmark fill={on ? "currentColor" : "none"} />
    </button>
  );
}
export function Loading() {
  return (
    <div className="loading" role="status">
      <span className="sr-only">Loading…</span>
      <i />
      <i />
      <i />
    </div>
  );
}
