import type {
  RepositoryAnalysis as Analysis,
  AnalyzedFile,
  StoredProject,
} from "../types/repository";
import { entryPoints, evaluate } from "./quality";
import { indexEdges, reverseImpact } from "./graph";
export function explain(a: Analysis, f: AnalyzedFile) {
  const { incoming, outgoing } = indexEdges(a.edges);
  const deps = outgoing.get(f.path) ?? [],
    users = incoming.get(f.path) ?? [];
  const functions = f.symbols
    .filter((s) => s.kind === "function" || s.kind === "class")
    .map((s) => s.name);
  const uses = [...new Set(f.functions?.flatMap((fn) => fn.calls) ?? [])].slice(0, 5);
  const role = entryPoints(a).includes(f.path)
    ? "a likely entry point"
    : users.length > 3
      ? "a shared dependency"
      : /test|spec/i.test(f.path)
        ? "a likely test"
        : deps.length
          ? "a module that connects other files"
          : "a leaf in the scanned graph";
  return [
    f.path + " is " + role + " (" + f.language + ", " + f.lines + " lines).",
    functions.length ? "It defines " + functions.slice(0, 8).join(", ") + "." : "",
    f.exports.length ? "It exposes " + f.exports.slice(0, 8).join(", ") + "." : "",
    uses.length ? "Detected calls include " + uses.join(", ") + "." : "",
    deps.length ? "It depends directly on " + deps.slice(0, 5).join(", ") + "." : "",
    users.length
      ? "Used by " +
        users.slice(0, 5).join(", ") +
        (users.length > 5 ? " and " + (users.length - 5) + " more." : ".")
      : "No direct consumers found in the scan.",
    !f.fullyAnalyzed ? "Only file metadata is available for this format." : "",
  ]
    .filter(Boolean)
    .join(" ");
}
export function guide(a: Analysis) {
  const files = new Map(a.files.map((f) => [f.path, f]));
  const starts = entryPoints(a);
  const { outgoing } = indexEdges(a.edges);
  const plan = new Map<string, string>();
  function add(path: string, reason: string) {
    if (files.has(path) && !plan.has(path) && plan.size < 12) plan.set(path, reason);
  }
  for (const f of a.files)
    if (/^(?:README\.md|package.json|go.mod)$/i.test(f.path))
      add(f.path, "Review setup and project conventions.");
  for (const p of starts.slice(0, 3)) {
    add(p, "Start at a likely entry point.");
    for (const next of (outgoing.get(p) ?? []).slice(0, 2))
      add(next, "Follow a direct dependency of " + p + ".");
  }
  for (const p of a.metrics.mostConnected.slice(0, 4))
    add(p.path, "Trace this hub's " + p.total + " direct connections.");
  for (const f of a.files)
    if (/\b(test|spec)\b/.test(f.path)) add(f.path, "Check the behavior expected by tests.");
  if (!plan.size) add(a.files[0]!.path, "Inspect the first available file.");
  return [...plan].map(([path, reason]) => ({ path, reason }));
}
export function suggestions(p: StoredProject, path?: string) {
  const issues = evaluate(p.analysis, p.rules).issues.filter((i) => !path || path === i.file);
  return issues.slice(0, 12).map((i) => ({
    ...i,
    advice:
      i.category === "Duplicate"
        ? "Extract a shared implementation and keep callers thin."
        : i.category === "Boundary"
          ? "Move the contract to a neutral module and inject the implementation."
          : i.category === "Size"
            ? "Split distinct responsibilities into smaller modules."
            : i.category === "Unreachable"
              ? "Verify entry points and dynamic imports before removing anything."
              : "",
  }));
}
const stop = new Set(
  "in of the how an a this is does file where which what show are and by can you to me for about it my do code repo project".split(
    " ",
  ),
);
function words(s: string) {
  return (
    s
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .toLowerCase()
      .match(/[a-z0-9_]{2,}/g) ?? []
  ).filter((w) => !stop.has(w));
}
const intents = {
  onboarding: "start onboarding first read learn guide understand new beginning tour navigate",
  impact:
    "affected impact break breaks changing change changes modify dependent dependents callers uses imports who calls",
  cycles: "circular cycle cycles loops",
  refactor:
    "refactor improve improve simplify debt quality issue issues problems complex problems risky cleanup",
  overview:
    "architecture overview summary summarize structure languages packages dependencies statistics count files many",
  search:
    "explain find function implementation class defined handles locate search logic used meaning",
};
// Multinomial naive Bayes over small local intent examples, plus a per-project
// TF-IDF retrieval model. The generated answer always cites scanned evidence.
function classify(tokens: string[]) {
  const known = new Set(words(Object.values(intents).join(" ")));
  const query = tokens.filter((t) => known.has(t));
  const scores = Object.entries(intents).map(([intent, examples]) => {
    const training = words(examples);
    return {
      intent,
      score: query.reduce(
        (sum, t) =>
          sum +
          Math.log((1 + training.filter((x) => x === t).length) / (training.length + known.size)),
        0,
      ),
    };
  });
  return query.length ? scores.sort((a, b) => b.score - a.score)[0]!.intent : "search";
}
export type Reply = { text: string; paths: string[] };
export function assistant(p: StoredProject) {
  const a = p.analysis,
    df = new Map<string, number>();
  const files = new Map(p.sourceFiles?.map((f) => [f.path, f.content]));
  let budget = 4e6;
  const vectors = a.files.map((f) => {
    const counts = new Map<string, number>(),
      source = (files.get(f.path) ?? "").slice(0, Math.min(6000, budget));
    budget -= source.length;
    const add = (text: string, weight: number) => {
      for (const t of words(text)) counts.set(t, (counts.get(t) ?? 0) + weight);
    };
    add(f.path, 20);
    add(
      f.symbols
        .slice(0, 120)
        .map((s) => s.name)
        .join(" "),
      10,
    );
    add(source, 1);
    for (const key of counts.keys()) df.set(key, (df.get(key) ?? 0) + 1);
    return { f, counts };
  });
  return (question: string, context: string): Reply => {
    const query = words(question),
      intent = classify(query);
    const ranked = vectors
      .map(({ f, counts }) => ({
        f,
        score: query.reduce(
          (s, t) =>
            s + Math.log1p(counts.get(t) ?? 0) * Math.log(1 + a.files.length / (df.get(t) ?? 1)),
          0,
        ),
      }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score);
    const chosen = a.files.find((f) => f.path === context) ?? a.files[0]!;
    const file = /\b(this|it|that|selected)\b/i.test(question) ? chosen : (ranked[0]?.f ?? chosen);
    if (intent === "onboarding")
      return {
        text: "Follow this reading order from setup into connected modules.",
        paths: guide(a).map((s) => s.path),
      };
    if (intent === "cycles")
      return {
        text:
          a.circularGroups.length +
          " circular groups detected. Break shared contracts out of cycles, starting with these modules.",
        paths: a.circularGroups.flat().slice(0, 12),
      };
    if (intent === "refactor") {
      const list = suggestions(
        p,
        /\b(this|it|selected)\b/i.test(question) ? file.path : undefined,
      ).slice(0, 4);
      return {
        text:
          list.map((s) => s.file + " — " + s.message + " " + s.advice).join("\n") ||
          "No matching findings under your current rules.",
        paths: [...new Set(list.map((i) => i.file))],
      };
    }
    if (intent === "overview") {
      return {
        text:
          a.name +
          " includes " +
          a.files.length +
          " files in " +
          a.metrics.languages.map((l) => l.language).join(", ") +
          ", with " +
          a.metrics.internalDependencies +
          " internal connections and " +
          a.externalPackages.length +
          " external packages. The most connected modules are listed below.",
        paths: a.metrics.mostConnected.slice(0, 5).map((f) => f.path),
      };
    }
    if (intent === "impact") {
      const affected = reverseImpact(file.path, a.edges);
      return {
        text:
          "Changing " +
          file.path +
          " could affect " +
          affected.length +
          " other files via static imports. " +
          affected.filter((x) => x.depth === 1).length +
          " are direct dependents.",
        paths: [file.path, ...affected.slice(0, 8).map((f) => f.path)],
      };
    }
    if (!ranked.length && !/\b(this|it|that|selected|explain)\b/i.test(question))
      return { text: "No matching evidence found. Try a file, symbol or package name.", paths: [] };
    return {
      text: explain(a, file),
      paths: [...new Set([file.path, ...ranked.slice(0, 4).map((r) => r.f.path)])],
    };
  };
}
export function documentation(a: Analysis) {
  const plan = guide(a);
  const names = new Map(a.files.map((f) => [f.path, f]));
  const { outgoing } = indexEdges(a.edges);
  return [
    "# " + a.name,
    "## Project overview",
    a.files.length +
      " files · " +
      a.metrics.lines +
      " lines · " +
      a.metrics.languages.map((x) => x.language).join(", "),
    "## Getting oriented",
    plan.map(({ path, reason }, i) => i + 1 + ". " + path + " — " + reason).join("\n"),
    "## Architecture",
    a.metrics.folders.map((f) => "- " + f.path + " (" + f.files + " files)").join("\n"),
    ...plan.map(
      ({ path }) =>
        "### " +
        path +
        "\n\n" +
        explain(a, names.get(path)!) +
        "\n\nDirect dependencies · " +
        ((outgoing.get(path) ?? []).join(", ") || "None detected"),
    ),
    "## External dependencies",
    a.externalPackages.join(", ") || "None detected.",
    "Generated by RepoLens from static evidence. Verify dynamic behavior and setup steps with a maintainer.",
  ]
    .join("\n\n")
    .replace(/[<>[\]\x60]/g, (c) => "\\" + c);
}
