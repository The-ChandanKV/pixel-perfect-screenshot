import type { RepositoryAnalysis } from "../types/repository";
import { evaluate, standard } from "./quality";
import { documentation } from "./assistant";
export function htmlReport(a: RepositoryAnalysis, rules = standard) {
  const escape = (value: string) =>
    value
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  const q = evaluate(a, rules);
  const table = (rows: string[][]) =>
    "<table>" +
    rows
      .map(
        (row) => "<tr>" + row.map((value) => "<td>" + escape(value) + "</td>").join("") + "</tr>",
      )
      .join("") +
    "</table>";
  return (
    '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><title>RepoLens · ' +
    escape(a.name) +
    "</title><style>body{max-width:990px;margin:4vh auto;padding:0 5%;font:15px/1.6 system-ui;color:#242339;overflow-wrap:anywhere}strong,h2{color:#673cc4}h1{letter-spacing:-.04em}td{border-bottom:1px solid #ccc;padding:8px;vertical-align:top}table{width:100%;border-collapse:collapse}pre{white-space:pre-wrap}summary{cursor:pointer;font-weight:bold}@media print{details{display:block}}</style><body><strong>RepoLens · " +
    escape(a.analyzedAt) +
    "</strong><h1>" +
    escape(a.name) +
    "</h1><p>Health " +
    q.score +
    "/100 · " +
    a.files.length +
    " files · " +
    a.metrics.lines +
    " lines · " +
    a.metrics.internalDependencies +
    " connections · " +
    q.debt +
    " debt points</p><h2>Architecture and onboarding</h2><pre>" +
    escape(documentation(a)) +
    "</pre><h2>Review findings</h2>" +
    table(q.issues.map((i) => [i.category, i.file + " · L" + i.line, i.message])) +
    "<details><summary>Dependency inventory</summary>" +
    table(a.edges.map((e) => [e.source, e.kind, e.target])) +
    "</details><p>Static scan. Verify inferred relationships and reachability manually.</p></body></html>"
  );
}
