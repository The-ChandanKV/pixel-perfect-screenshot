import { ignored, type Entry } from "./importService";
import type { Settings } from "../types/settings";
export type Folder = {
  name: string;
  values(): AsyncIterable<
    ({ kind: "directory" } & Folder) | { kind: "file"; name: string; getFile(): Promise<File> }
  >;
};
type Picker = () => Promise<Folder>;
export function picker() {
  return (window as Window & { showDirectoryPicker?: Picker }).showDirectoryPicker;
}
export const watching = new Map<string, { folder: Folder; stamp: string }>();
export async function readFolder(root: Folder, s: Settings, signal: AbortSignal) {
  const entries: Entry[] = [];
  async function visit(folder: Folder, prefix: string) {
    for await (const item of folder.values()) {
      signal.throwIfAborted();
      const path = prefix + "/" + item.name;
      if (ignored(path, s)) continue;
      if (item.kind === "directory") await visit(item, path);
      else {
        if (entries.length >= s.count) throw Error("Folder exceeds file count limit.");
        entries.push({ path, file: await item.getFile() });
      }
    }
  }
  await visit(root, root.name);
  const stamp = JSON.stringify(
    entries
      .map(({ path, file }) => [path, file.size, file.lastModified])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
  );
  return { stamp, kind: "folder" as const, entries };
}
