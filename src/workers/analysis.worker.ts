import { analyzeRepository } from "../engine/analyze";
import type { AnalysisProgress, RepositoryAnalysis, SourceInput } from "../types/repository";

type WorkerRequest = { type: "analyze"; files: SourceInput[]; name: string; id: string } | { type: "cancel" };
type WorkerResponse = { type: "progress"; progress: AnalysisProgress } | { type: "complete"; result: RepositoryAnalysis } | { type: "error"; message: string };

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage: (message: WorkerResponse) => void;
};
let cancelled = false;

scope.onmessage = async (event) => {
  if (event.data.type === "cancel") {
    cancelled = true;
    return;
  }
  cancelled = false;
  try {
    const result = await analyzeRepository(
      event.data.files,
      event.data.name,
      event.data.id,
      (progress) => scope.postMessage({ type: "progress", progress }),
      () => cancelled,
    );
    scope.postMessage({ type: "complete", result });
  } catch (error) {
    scope.postMessage({ type: "error", message: error instanceof Error ? error.message : "Analysis failed." });
  }
};
