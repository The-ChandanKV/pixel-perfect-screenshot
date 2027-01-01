import Dexie, { type Table } from "dexie";
import type { StoredProject } from "../types/repository";
import { defaults, schema, type Settings } from "../types/settings";

class Database extends Dexie {
  projects!: Table<StoredProject, string>;
  preferences!: Table<Settings, string>;
  constructor() {
    super("RepoLens");
    this.version(1).stores({ projects: "id,analyzedAt", preferences: "" });
  }
}
export const db = new Database();
export async function preferences() {
  return schema.safeParse(await db.preferences.get("settings")).data ?? defaults;
}
export async function writeProject(project: StoredProject, s: Settings) {
  if (!s.save) return;
  const { sourceFiles, ...metadata } = project;
  await db.projects.put(s.remember ? project : metadata);
}
export async function readProject(id: string) {
  const p = await db.projects.get(id);
  if (!p) return;
  const a = p.analysis;
  if (
    !a ||
    a.id !== id ||
    typeof p.name !== "string" ||
    !p.positions ||
    !Array.isArray(p.bookmarks) ||
    !Array.isArray(a.files) ||
    !a.files.length ||
    !a.files.every(
      (f) =>
        typeof f.path === "string" &&
        Array.isArray(f.imports) &&
        Array.isArray(f.symbols) &&
        f.exportLines,
    ) ||
    !a.metrics ||
    ![
      a.edges,
      a.issues,
      a.warnings,
      a.circularGroups,
      a.externalPackages,
      a.packageDependencies,
      a.metrics.languages,
      a.metrics.folders,
      a.metrics.largestFiles,
      a.metrics.mostConnected,
    ].every(Array.isArray)
  )
    throw new Error("Invalid saved project. Delete it from Recent projects and re-import.");
  return p;
}
export function clearStorage() {
  return db.transaction("rw", db.projects, db.preferences, async () => {
    await db.projects.clear();
    await db.preferences.clear();
  });
}
