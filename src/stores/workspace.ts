import { watching } from "../services/watch";
import { setAccess, forgetAccess } from "../services/githubAccess";
import { create } from "zustand";
import { toast } from "sonner";
import {
  db,
  preferences,
  writeProject,
  readProject,
  clearStorage,
} from "../services/storageService";
import type { StoredProject } from "../types/repository";
import { defaults, type Settings } from "../types/settings";
import { getDemoRepository } from "../fixtures/demoRepository";
export type Recent = Pick<StoredProject, "id" | "name" | "analyzedAt">;
type Workspace = {
  ready: boolean;
  settings: Settings;
  recent: Recent[];
  project: StoredProject | undefined;
  path: string;
  line: number;
  collapsed: boolean;
  palette: boolean;
  inspector: boolean;
  mobile: boolean;
};
const initial = {
  path: "",
  line: 1,
  collapsed: false,
  palette: false,
  inspector: false,
  mobile: false,
};
export const useWorkspace = create<Workspace>(() => ({
  ...initial,
  ready: false,
  settings: defaults,
  recent: [],
  project: undefined,
}));
export const update = useWorkspace.setState;
const state = useWorkspace.getState;
const memory = new Map<string, StoredProject>();
function warn() {
  toast.error("Browser storage unavailable or full. Unsaved changes only last in this tab.");
}
export async function initialize() {
  if (state().ready) return;
  try {
    const settings = await preferences(),
      recent: Recent[] = [];
    await db.projects
      .orderBy("analyzedAt")
      .reverse()
      .each((p) => {
        if (typeof p.id === "string")
          recent.push({
            id: p.id,
            name: typeof p.name === "string" ? p.name : "Unreadable project",
            analyzedAt: p.analyzedAt,
          });
      });
    update({ settings, recent });
  } catch {
    warn();
  } finally {
    update({ ready: true });
  }
}
export function changeSettings(patch: Partial<Settings>) {
  const settings = { ...state().settings, ...patch };
  if (!settings.save) settings.remember = false;
  update({ settings });
  void db.preferences.put(settings, "settings").catch(warn);
  if (patch.remember === false || patch.save === false) {
    void db.projects
      .toCollection()
      .modify((p) => {
        delete p.sourceFiles;
      })
      .catch(() => toast.error("Couldn't erase saved sources. Clear browser storage."));
  }
  if (patch.remember && settings.remember && state().project)
    void writeProject(state().project!, settings).catch(warn);
}
export function selectFile(path: string, line = 1) {
  update({ path, line });
}
function activate(project: StoredProject) {
  const f = project.analysis.files;
  update({
    project,
    path: (
      f.find((file) => file.name === "App.tsx") ??
      f.find((file) => file.fullyAnalyzed) ??
      f[0]!
    ).path,
    line: 1,
    inspector: false,
    mobile: false,
  });
}
export async function saveProject(project: StoredProject) {
  memory.set(project.id, project);
  activate(project);
  const { id, name, analyzedAt } = project;
  update({ recent: [{ id, name, analyzedAt }, ...state().recent.filter((r) => r.id !== id)] });
  try {
    await writeProject(project, state().settings);
  } catch {
    warn();
  }
}
export async function openProject(id: string, signal: AbortSignal) {
  if (state().project?.id === id) return;
  const p = memory.get(id) ?? (await readProject(id));
  if (!p) throw new Error("This project isn't available here. Import it from your device.");
  if (!signal.aborted) {
    if (id === "demo") p.sourceFiles = getDemoRepository();
    activate(p);
  }
}
export async function snapshot(id: string) {
  return memory.get(id) ?? (await readProject(id));
}
export function patchProject(
  fields: Partial<
    Pick<
      StoredProject,
      | "positions"
      | "bookmarks"
      | "notes"
      | "views"
      | "rules"
      | "boundaries"
      | "history"
      | "queries"
      | "testMap"
      | "sarif"
      | "advisories"
    >
  >,
) {
  const p = state().project!;
  const project = { ...p, ...fields };
  memory.set(p.id, project);
  update({ project });
  void writeProject(project, state().settings).catch(warn);
}
export function bookmark(path: string) {
  const old = state().project!.bookmarks;
  patchProject({ bookmarks: old.includes(path) ? old.filter((p) => p !== path) : [...old, path] });
}
export async function removeProject(id: string) {
  try {
    await db.projects.delete(id);
  } catch {
    toast.error("Could not delete from local storage.");
    return false;
  }
  const repo = memory.get(id)?.github;
  if (repo) setAccess(repo.slug, "");
  memory.delete(id);
  watching.delete(id);
  update({
    recent: state().recent.filter((p) => p.id !== id),
    ...(state().project?.id === id ? { project: undefined, ...initial } : {}),
  });
  return true;
}
export async function reset() {
  try {
    await clearStorage();
  } catch {
    toast.error("Could not clear storage.");
    return false;
  }
  memory.clear();
  watching.clear();
  forgetAccess();
  update({ ...initial, recent: [], project: undefined, settings: defaults });
  return true;
}
export function toggleTheme() {
  changeSettings({
    theme: document.documentElement.classList.contains("light") ? "dark" : "light",
  });
}
export function useProject() {
  return useWorkspace((s) => s.project)!;
}
