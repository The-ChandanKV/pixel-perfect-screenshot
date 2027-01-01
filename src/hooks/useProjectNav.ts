import { useNavigate } from "@tanstack/react-router";
import { selectFile, useWorkspace, update } from "../stores/workspace";
import { useState, useEffect } from "react";
export type Page =
  | "changes"
  | "quality"
  | "visuals"
  | "assistant"
  | "graph"
  | "code"
  | "architecture"
  | "impact"
  | "insights"
  | "reports"
  | "search"
  | "bookmarks"
  | "";
export function useProjectNav() {
  const navigate = useNavigate(),
    project = useWorkspace((s) => s.project);
  return (page: Page, path?: string, line = 1) => {
    if (!project) return navigate({ to: "/workspace" });
    if (path) selectFile(path, line);
    update({ mobile: false, inspector: !!path && page === "graph", palette: false });
    return navigate({
      to: page ? (`/project/$id/${page}` as const) : "/project/$id",
      params: { id: project.id },
    });
  };
}
export function useDebounced(value: string) {
  const [q, set] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => set(value), 140);
    return () => clearTimeout(id);
  }, [value]);
  return q;
}
