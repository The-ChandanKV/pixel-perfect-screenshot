import { analyzeRepository, type AnalysisOptions } from "../src/engine/analyze";
import { collectSourceInputs } from "./local-inputs";

export async function analyzeFolder(directory: string, options: AnalysisOptions = {}) {
  const { name, files, warnings } = await collectSourceInputs(directory);
  return analyzeRepository(files, name, "local", undefined, undefined, {
    ...options,
    warnings: [...warnings, ...(options.warnings ?? [])],
  });
}
