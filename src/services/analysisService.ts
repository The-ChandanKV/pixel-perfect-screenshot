import type { RequestData, WorkerResponse } from "../workers/analysis.worker";
import type { AnalysisProgress, StoredProject } from "../types/repository";

export function runAnalysis(
  data: RequestData,
  signal: AbortSignal,
  report?: (progress: AnalysisProgress) => void,
) {
  return new Promise<StoredProject>((resolve, reject) => {
    signal.throwIfAborted();
    const worker = new Worker(new URL("../workers/analysis.worker.ts", import.meta.url), {
      type: "module",
    });
    function done() {
      worker.terminate();
      signal.removeEventListener("abort", abort);
    }
    function abort() {
      done();
      reject(signal.reason);
    }
    signal.addEventListener("abort", abort, { once: true });
    worker.onerror = () => {
      done();
      reject(new Error("Analysis worker failed. Try a smaller selection or reload."));
    };
    worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
      if (data.type === "progress") {
        report?.(data.progress);
        return;
      }
      done();
      if (data.type === "complete") resolve(data.project);
      else reject(new Error(data.message));
    };
    try {
      worker.postMessage(data);
    } catch (e) {
      done();
      reject(e);
    }
  });
}
