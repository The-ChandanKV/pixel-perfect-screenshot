import { analyzeRepository } from "../engine/analyze";
import { scan, type Selection } from "../services/importService";
import type { Settings } from "../types/settings";
import type { AnalysisProgress, StoredProject } from "../types/repository";
export type RequestData = { selection: Selection; settings: Settings; id: string };
export type WorkerResponse =
  | { type: "progress"; progress: AnalysisProgress }
  | { type: "complete"; project: StoredProject }
  | { type: "error"; message: string };

self.onmessage = async ({ data: { selection, settings, id } }: MessageEvent<RequestData>) => {
  const send = (message: WorkerResponse) => self.postMessage(message);
  const report = (progress: AnalysisProgress) => send({ type: "progress", progress });
  try {
    const { name, files, warnings } = await scan(selection, settings, report);
    const analysis = await analyzeRepository(files, name, id, report, undefined, {
      large: settings.large,
      coupling: settings.coupling,
      fileLimit: settings.fileKB * 1000,
      warnings,
    });
    send({
      type: "complete",
      project: {
        id,
        name,
        analyzedAt: analysis.analyzedAt,
        analysis,
        sourceFiles: files,
        positions: {},
        bookmarks: [],
      },
    });
  } catch (e) {
    send({
      type: "error",
      message: e instanceof Error ? e.message : "Could not analyze this selection.",
    });
  }
};
