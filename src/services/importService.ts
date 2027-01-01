import { unzipSync } from "fflate";
import { shouldIgnore, detectLanguage, normalizePath } from "../engine/scanner";
import type { Settings } from "../types/settings";
import type { AnalysisProgress, SourceInput } from "../types/repository";

export type Entry = { path: string; file: File };
export type Selection =
  | { kind: "folder"; entries: Entry[] }
  | { kind: "zip"; file: File; name?: string }
  | { kind: "demo"; files: SourceInput[] };
export function validatePath(raw: string, seen: Set<string>) {
  if (
    raw.length > 2048 ||
    /^[\\/]|:|(?:^|[\\/])\.\.(?:[\\/]|$)/.test(raw) ||
    [...raw].some((c) => c.charCodeAt(0) < 32)
  )
    throw new Error("Unsafe repository path. Remove absolute paths and parent segments.");
  const path = normalizePath(raw).normalize("NFC");
  if (!path || seen.has(path)) throw new Error("Empty or duplicate path: " + path);
  seen.add(path);
  return path;
}

export function ignored(path: string, s: Settings) {
  return (
    shouldIgnore(path) ||
    shouldIgnore(
      path,
      s.ignore
        .toLowerCase()
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean),
    )
  );
}
export const folderSelection = (files: File[]) => ({
  kind: "folder" as const,
  entries: files.map((file) => ({ file, path: file.webkitRelativePath || file.name })),
});

export async function dropped(
  items: DataTransferItem[],
  s: Settings,
  signal: AbortSignal,
): Promise<Selection> {
  const roots = items.map((i) => i.webkitGetAsEntry?.()).filter((e): e is FileSystemEntry => !!e);
  const files = items.map((i) => i.getAsFile()).filter((f): f is File => !!f);
  if (files.length === 1 && /\.zip$/i.test(files[0]!.name) && !roots[0]?.isDirectory)
    return { kind: "zip", file: files[0]! };
  if (!roots.length) return folderSelection(files);
  const entries: Entry[] = [];
  for (const entry of roots) {
    signal.throwIfAborted();
    const path = entry.fullPath.slice(1);
    if (entry.isDirectory) {
      if (ignored(path, s)) continue;
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      while (true) {
        const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
          reader.readEntries(resolve, reject),
        );
        if (!batch.length) break;
        roots.push(...batch);
      }
    } else {
      if (entries.length >= s.count) throw new Error("File count limit exceeded.");
      const file = await new Promise<File>((resolve, reject) =>
        (entry as FileSystemFileEntry).file(resolve, reject),
      );
      entries.push({ path, file });
    }
  }
  return { kind: "folder", entries };
}

export async function scan(
  selection: Selection,
  s: Settings,
  report: (p: AnalysisProgress) => void,
) {
  if (selection.kind === "demo")
    return { name: "northstar-store", files: selection.files, warnings: [] };
  const seen = new Set<string>();
  const entries: { path: string; read: () => Promise<Uint8Array> }[] = [];
  let bytes = 0,
    archive = 0,
    count = 0,
    skipped = 0;
  const accept = (path: string, size: number) => {
    if (++count > s.count) throw new Error("File count limit exceeded.");
    if (ignored(path, s) || !detectLanguage(path) || size > s.fileKB * 1000) {
      skipped++;
      return false;
    }
    bytes += size;
    if (bytes > s.repoMB * 1e6) throw new Error("Repository size limit exceeded.");
    return true;
  };
  let name = "Local project";
  if (selection.kind === "zip") {
    name = selection.name ?? selection.file.name.replace(/\.zip$/i, "");
    if (selection.file.size > s.archiveMB * 1e6) throw new Error("ZIP size limit exceeded.");
    const archiveData = new Uint8Array(await selection.file.arrayBuffer());
    const paths = new Map<string, string>();
    const extracted = unzipSync(archiveData, {
      filter: (entry) => {
        const path = validatePath(entry.name, seen);
        archive += entry.originalSize;
        if (archive > s.archiveMB * 1e6) throw new Error("Decompressed ZIP size limit exceeded.");
        if (entry.compression === 0 && entry.size !== entry.originalSize)
          throw new Error("Invalid ZIP size.");
        if (/[\\/]$/.test(entry.name) || !accept(path, entry.originalSize)) return false;
        paths.set(entry.name, path);
        return true;
      },
    });
    for (const [raw, data] of Object.entries(extracted))
      entries.push({ path: paths.get(raw)!, read: async () => data });
  } else {
    for (const entry of selection.entries) {
      const path = validatePath(entry.path, seen);
      if (accept(path, entry.file.size))
        entries.push({ path, read: async () => new Uint8Array(await entry.file.arrayBuffer()) });
    }
  }
  const root = entries[0]?.path.split("/")[0];
  const strip = root && entries.every((e) => e.path.startsWith(root + "/")) ? root + "/" : "";
  if (strip && selection.kind === "folder") name = root!;
  const files: SourceInput[] = [];
  const decoder = new TextDecoder("utf-8", { fatal: true });
  for (const [i, entry] of entries.entries()) {
    const path = entry.path.slice(strip.length);
    const data = await entry.read();
    try {
      const content = decoder.decode(data);
      if (content.includes("\0") || /-----BEGIN [\w ]*PRIVATE KEY-----/.test(content)) skipped++;
      else files.push({ path, content });
    } catch {
      skipped++;
    }
    if (i % 25 === 0 || i === entries.length - 1)
      report({
        stage: "Reading files",
        progress: Math.round(((i + 1) / entries.length) * 20),
        total: entries.length,
        processed: i + 1,
        detail: path,
        warnings: skipped ? 1 : 0,
      });
  }
  return {
    name,
    files,
    warnings: skipped
      ? [skipped + " files skipped (unsupported, ignored, private, oversized or binary)."]
      : [],
  };
}
