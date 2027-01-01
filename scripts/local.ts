import { readdir, readFile, stat } from "node:fs/promises";
import { join, basename, resolve } from "node:path";
import { analyzeRepository } from "../src/engine/analyze";
import { detectLanguage, shouldIgnore } from "../src/engine/scanner";
import { defaults } from "../src/types/settings";
import { validatePath } from "../src/services/importService";
import type { SourceInput } from "../src/types/repository";
export async function analyzeFolder(directory: string) {
  const root = resolve(directory),
    files: SourceInput[] = [],
    seen = new Set<string>();
  let bytes = 0,
    skips = 0;
  async function visit(dir: string, prefix: string) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      const path = prefix + entry.name;
      if (entry.isSymbolicLink() || shouldIgnore(path)) continue;
      if (entry.isDirectory()) {
        await visit(full, path + "/");
        continue;
      }
      if (!entry.isFile() || !detectLanguage(path)) continue;
      if (seen.size >= defaults.count) throw Error("File count limit exceeded");
      const normalized = validatePath(path, seen),
        size = (await stat(full)).size;
      if (size > defaults.fileKB * 1000) {
        skips++;
        continue;
      }
      bytes += size;
      if (bytes > defaults.repoMB * 1e6) throw Error("Input exceeds local repository limit");
      const data = await readFile(full);
      try {
        const content = new TextDecoder("utf-8", { fatal: true }).decode(data);
        if (content.includes("\0") || /-----BEGIN [\w ]*PRIVATE KEY-----/.test(content)) skips++;
        else files.push({ path: normalized, content });
      } catch {
        skips++;
      }
    }
  }
  await visit(root, "");
  return analyzeRepository(files, basename(root), "local", undefined, undefined, {
    warnings: skips ? [skips + " files skipped due to size, binary or private key content."] : [],
  });
}
