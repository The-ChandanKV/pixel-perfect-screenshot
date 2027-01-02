import type { RepositoryAnalysis } from "../types/repository";
import { evaluate, standard, type Rules } from "./quality";
import { documentation } from "./assistant";
import { fingerprint } from "./fingerprint";

export interface ReportRedactionOptions {
  redactPaths?: boolean;
  redactSnippets?: boolean;
  redactAuthors?: boolean;
  redactMetadata?: boolean;
  interactive?: boolean;
  authors?: string[];
  maxFindings?: number;
  maxEdges?: number;
}

const escapeHtml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

function makePathRedactor(analysis: RepositoryAnalysis, enabled: boolean) {
  if (!enabled) return (p: string) => p;
  const map = new Map<string, string>();
  let idx = 1;
  return (p: string) => {
    const clean = p.trim();
    if (!clean) return clean;
    let mapped = map.get(clean);
    if (!mapped) {
      const ext = clean.includes(".") ? "." + clean.split(".").at(-1) : "";
      mapped = `redacted/file-${idx++}-${fingerprint(clean).split("-")[1] ?? "0"}${ext}`;
      map.set(clean, mapped);
    }
    return mapped;
  };
}

export function htmlReport(a: RepositoryAnalysis, rules = standard) {
  const q = evaluate(a, rules);
  const table = (rows: string[][]) =>
    "<table>" +
    rows
      .map(
        (row) =>
          "<tr>" + row.map((value) => "<td>" + escapeHtml(value) + "</td>").join("") + "</tr>",
      )
      .join("") +
    "</table>";
  return (
    '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><title>RepoLens · ' +
    escapeHtml(a.name) +
    "</title><style>body{max-width:990px;margin:4vh auto;padding:0 5%;font:15px/1.6 system-ui;color:#242339;overflow-wrap:anywhere}strong,h2{color:#673cc4}h1{letter-spacing:-.04em}td{border-bottom:1px solid #ccc;padding:8px;vertical-align:top}table{width:100%;border-collapse:collapse}pre{white-space:pre-wrap}summary{cursor:pointer;font-weight:bold}@media print{details{display:block}}</style><body><strong>RepoLens · " +
    escapeHtml(a.analyzedAt) +
    "</strong><h1>" +
    escapeHtml(a.name) +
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
    escapeHtml(documentation(a)) +
    "</pre><h2>Review findings</h2>" +
    table(q.issues.map((i) => [i.category, i.file + " · L" + i.line, i.message])) +
    "<details><summary>Dependency inventory</summary>" +
    table(a.edges.map((e) => [e.source, e.kind, e.target])) +
    "</details><p>Static scan. Verify inferred relationships and reachability manually.</p></body></html>"
  );
}

/**
 * Generates a portable, optionally redacted, interactive standalone HTML report.
 * Defaults to redacting source snippets and never embeds raw source files.
 */
export function portableHtmlReport(
  a: RepositoryAnalysis,
  rules: Rules = standard,
  options: ReportRedactionOptions = {},
): string {
  const redactPaths = Boolean(options.redactPaths);
  const redactSnippets = options.redactSnippets !== false;
  const redactAuthors = Boolean(options.redactAuthors);
  const redactMetadata = Boolean(options.redactMetadata);
  const maxFindings = options.maxFindings ?? 500;
  const maxEdges = options.maxEdges ?? 1000;
  const rp = makePathRedactor(a, redactPaths);
  const q = evaluate(a, rules);

  const displayName = redactMetadata ? "Redacted Repository" : a.name;
  const displayDate = redactMetadata ? "Timestamp redacted" : a.analyzedAt;
  const authors = redactAuthors ? [] : (options.authors ?? []);

  const findingRows = q.issues.slice(0, maxFindings).map((i) => ({
    category: i.category,
    file: rp(i.file),
    line: i.line,
    severity: i.points >= 4 ? "high" : i.points >= 2 ? "medium" : "low",
    message: redactSnippets ? i.message.replace(/["'`][^"'`]{12,}["'`]/g, "[REDACTED]") : i.message,
  }));

  const secRows = (a.security?.findings ?? []).slice(0, maxFindings).map((s) => ({
    ruleId: s.ruleId,
    category: s.category,
    severity: s.severity,
    confidence: s.confidence,
    file: rp(s.file),
    line: s.line,
    title: s.title,
    evidence: redactSnippets ? "[Snippet redacted]" : s.evidence,
  }));

  const edgeRows = a.edges.slice(0, maxEdges).map((e) => ({
    source: rp(e.source),
    target: e.kind === "internal" ? rp(e.target) : e.target,
    kind: e.kind,
    confidence: e.confidence ?? "heuristic",
  }));

  const docText =
    redactPaths || redactMetadata
      ? `Health ${q.score}/100 across ${a.files.length} files (${a.metrics.lines} lines), ${a.metrics.internalDependencies} internal links, ${a.circularGroups.length} cycle group(s).`
      : documentation(a);

  const payload = JSON.stringify({
    name: displayName,
    analyzedAt: displayDate,
    score: q.score,
    debt: q.debt,
    files: a.files.length,
    lines: a.metrics.lines,
    edges: edgeRows,
    findings: findingRows,
    security: secRows,
    redactions: { redactPaths, redactSnippets, redactAuthors, redactMetadata },
    authors,
  }).replace(/</g, "\\u003c");

  const tableRows = (rows: string[][]) =>
    rows
      .map((r) => "<tr>" + r.map((c) => "<td>" + escapeHtml(c) + "</td>").join("") + "</tr>")
      .join("");

  const interactiveScript = options.interactive
    ? `<script>
(function(){
  var q = document.getElementById('filter');
  var sev = document.getElementById('sev');
  function apply(){
    var term = (q.value || '').toLowerCase();
    var level = sev.value;
    document.querySelectorAll('tbody tr[data-filter]').forEach(function(row){
      var text = row.getAttribute('data-filter') || '';
      var rsev = row.getAttribute('data-sev') || '';
      var ok = (!term || text.indexOf(term) !== -1) && (!level || !rsev || rsev === level);
      row.style.display = ok ? '' : 'none';
    });
  }
  q.addEventListener('input', apply);
  sev.addEventListener('change', apply);
})();
</script>`
    : "";

  const csp = options.interactive
    ? "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'"
    : "default-src 'none'; style-src 'unsafe-inline'";

  const controls = options.interactive
    ? `<div class="bar"><input id="filter" type="search" placeholder="Filter findings, files or edges…"><select id="sev"><option value="">All severities</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select></div>`
    : "";

  const redactionBanner = [
    redactPaths && "paths",
    redactSnippets && "snippets",
    redactAuthors && "authors",
    redactMetadata && "metadata",
  ].filter(Boolean);

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="${csp}"><title>RepoLens Portable Report · ${escapeHtml(displayName)}</title>
<style>
body{max-width:1080px;margin:0 auto;padding:32px 24px;font:14px/1.55 system-ui,-apple-system,sans-serif;color:#1e1b2e;background:#fafafe}
header{border-bottom:1px solid #d9d6ea;padding-bottom:16px;margin-bottom:20px}
h1{margin:4px 0;font-size:28px;letter-spacing:-.03em}
h2{color:#5b21b6;margin-top:26px;font-size:18px}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin:16px 0}
.kpi{background:#fff;border:1px solid #e2def2;border-radius:10px;padding:12px}
.kpi b{display:block;font-size:22px;color:#4c1d95}
.banner{background:#f3f0ff;border:1px solid #d4c6ff;border-radius:8px;padding:10px 12px;font-size:12px;margin:12px 0}
.bar{display:flex;gap:8px;flex-wrap:wrap;margin:14px 0}
.bar input,.bar select{padding:8px 10px;border:1px solid #ccc;border-radius:6px;background:#fff;font:inherit}
.bar input{flex:1;min-width:220px}
table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #e2def2;border-radius:8px;overflow:hidden}
th,td{border-bottom:1px solid #ebe8f5;padding:8px 10px;text-align:left;vertical-align:top;overflow-wrap:anywhere}
th{background:#f5f3ff;font-size:12px;text-transform:uppercase;letter-spacing:.04em}
.badge{display:inline-block;padding:1px 7px;border-radius:99px;font-size:11px;font-weight:600;background:#ede9fe;color:#4c1d95}
.badge.high{background:#fee2e2;color:#991b1b}.badge.medium{background:#fef3c7;color:#92400e}
pre{background:#fff;border:1px solid #e2def2;padding:12px;border-radius:8px;white-space:pre-wrap}
summary{cursor:pointer;font-weight:600;color:#5b21b6;padding:8px 0}
@media print{.bar{display:none}details{display:block}}
</style></head><body>
<header>
  <div><strong>RepoLens Portable Report</strong> · ${escapeHtml(displayDate)}</div>
  <h1>${escapeHtml(displayName)}</h1>
  ${redactionBanner.length ? `<div class="banner">Redacted fields: ${escapeHtml(redactionBanner.join(", "))}</div>` : ""}
</header>
<div class="kpis">
  <div class="kpi"><small>Health</small><b>${q.score}/100</b></div>
  <div class="kpi"><small>Debt points</small><b>${q.debt}</b></div>
  <div class="kpi"><small>Files</small><b>${a.files.length}</b></div>
  <div class="kpi"><small>Internal deps</small><b>${a.metrics.internalDependencies}</b></div>
  <div class="kpi"><small>Cycles</small><b>${a.circularGroups.length}</b></div>
  <div class="kpi"><small>Security (review)</small><b>${a.security?.summary.total ?? 0}</b></div>
</div>
${controls}
<h2>Summary</h2>
<pre>${escapeHtml(docText)}</pre>
${authors.length ? `<h2>Contributors</h2><p>${escapeHtml(authors.join(", "))}</p>` : ""}
<h2>Quality Findings (${findingRows.length}${q.issues.length > maxFindings ? ` of ${q.issues.length}` : ""})</h2>
<table><thead><tr><th>Severity</th><th>Category</th><th>Location</th><th>Message</th></tr></thead><tbody>
${findingRows.map((i) => `<tr data-sev="${escapeHtml(i.severity)}" data-filter="${escapeHtml((i.category + " " + i.file + " " + i.message).toLowerCase())}"><td><span class="badge ${escapeHtml(i.severity)}">${escapeHtml(i.severity)}</span></td><td>${escapeHtml(i.category)}</td><td>${escapeHtml(i.file)} · L${i.line}</td><td>${escapeHtml(i.message)}</td></tr>`).join("")}
</tbody></table>
<h2>Security Findings — Review Required (${secRows.length})</h2>
${secRows.length ? `<table><thead><tr><th>Severity</th><th>Rule</th><th>Location</th><th>Finding</th><th>Evidence</th></tr></thead><tbody>${secRows.map((s) => `<tr data-sev="${escapeHtml(s.severity)}" data-filter="${escapeHtml((s.ruleId + " " + s.category + " " + s.file + " " + s.title).toLowerCase())}"><td><span class="badge ${escapeHtml(s.severity)}">${escapeHtml(s.severity)}</span></td><td>${escapeHtml(s.ruleId)}</td><td>${escapeHtml(s.file)} · L${s.line}</td><td>${escapeHtml(s.title)} (${escapeHtml(s.confidence)})</td><td>${escapeHtml(s.evidence)}</td></tr>`).join("")}</tbody></table>` : "<p>No local security heuristics triggered.</p>"}
<details><summary>Dependency Inventory (${edgeRows.length}${a.edges.length > maxEdges ? ` of ${a.edges.length}` : ""})</summary>
<table><thead><tr><th>Source</th><th>Kind</th><th>Target</th><th>Confidence</th></tr></thead><tbody>
${tableRows(edgeRows.map((e) => [e.source, e.kind, e.target, e.confidence]))}
</tbody></table></details>
<script type="application/json" id="repolens-report-data">${payload}</script>
<p><small>Generated locally by RepoLens. Heuristic findings require manual review.</small></p>
${interactiveScript}
</body></html>`;
}
