import { useState } from "react";
import { htmlReport, portableHtmlReport } from "../../engine/publication";
import { exportSarif } from "../../engine/sarif";
import { exportCycloneDX, exportSPDX } from "../../engine/dependencies";
import { exportHistoryJson } from "../../engine/history";
import { useProject } from "@/stores/workspace";
import { useProjectNav } from "@/hooks/useProjectNav";
import { report, download, csv, mermaid, svg } from "@/services/exportService";
import { architecture } from "@/services/graphService";
import { Title } from "../common/Common";
import { toast } from "sonner";

export function Reports() {
  const project = useProject(),
    a = project.analysis,
    go = useProjectNav();
  const text = report(a),
    d = architecture(a, "module");

  const [redactPaths, setRedactPaths] = useState(false);
  const [redactSnippets, setRedactSnippets] = useState(true);
  const [redactAuthors, setRedactAuthors] = useState(false);
  const [redactMetadata, setRedactMetadata] = useState(false);
  const [interactive, setInteractive] = useState(true);

  return (
    <div className="page stack">
      <Title
        title="Reports"
        description="Generated locally. Nothing leaves your device unless you explicitly export and share a file."
      />
      <div className="row no-print">
        <button
          className="btn primary"
          onClick={() =>
            download(
              "repolens.md",
              text.replace(/[<>[\]`]/g, (c) => "\\" + c),
              "text/markdown",
            )
          }
        >
          Markdown
        </button>
        <button
          className="btn"
          onClick={() => download("analysis.json", JSON.stringify(a, null, 2), "application/json")}
        >
          Analysis JSON
        </button>
        <button className="btn" onClick={() => download("dependencies.csv", csv(a), "text/csv")}>
          Dependency CSV
        </button>
        <button
          className="btn"
          onClick={() =>
            download("repolens.sarif", exportSarif(a, project.rules), "application/sarif+json")
          }
        >
          SARIF 2.1.0
        </button>
        {a.inventory && (
          <>
            <button
              className="btn"
              onClick={() =>
                download(
                  "sbom.spdx.json",
                  exportSPDX(a.name, a.analyzedAt, a.inventory!),
                  "application/json",
                )
              }
            >
              SPDX 2.3
            </button>
            <button
              className="btn"
              onClick={() =>
                download(
                  "sbom.cdx.json",
                  exportCycloneDX(a.name, a.analyzedAt, a.inventory!),
                  "application/json",
                )
              }
            >
              CycloneDX 1.5
            </button>
          </>
        )}
        {!!project.history?.length && (
          <button
            className="btn"
            onClick={() =>
              download(
                "quality-history.json",
                exportHistoryJson(project.history!),
                "application/json",
              )
            }
          >
            History JSON
          </button>
        )}
        <button className="btn" onClick={() => download("architecture.mmd", mermaid(d))}>
          Mermaid
        </button>
        <button
          className="btn"
          onClick={() =>
            svg(d)
              .then((data) => download("architecture.svg", data, "image/svg+xml"))
              .catch(() => toast.error("Try a smaller diagram."))
          }
        >
          Architecture SVG
        </button>
        <button className="btn" onClick={() => go("graph")}>
          Graph PNG ↗
        </button>
        <button
          className="btn"
          onClick={() => download("repolens.html", htmlReport(a, project.rules), "text/html")}
        >
          Standalone HTML
        </button>
        <button className="btn" onClick={() => window.print()}>
          Print / PDF
        </button>
      </div>
      <section className="panel stack no-print">
        <h2>Portable Interactive Report (with Redaction)</h2>
        <p>
          Configure what to redact before generating a self-contained shareable HTML report. Source
          file bodies are never embedded.
        </p>
        <div className="row" style={{ flexWrap: "wrap", gap: 16 }}>
          <label>
            <input
              type="checkbox"
              checked={redactSnippets}
              onChange={(e) => setRedactSnippets(e.target.checked)}
            />{" "}
            Redact source snippets & evidence
          </label>
          <label>
            <input
              type="checkbox"
              checked={redactPaths}
              onChange={(e) => setRedactPaths(e.target.checked)}
            />{" "}
            Anonymize file paths
          </label>
          <label>
            <input
              type="checkbox"
              checked={redactAuthors}
              onChange={(e) => setRedactAuthors(e.target.checked)}
            />{" "}
            Redact authors
          </label>
          <label>
            <input
              type="checkbox"
              checked={redactMetadata}
              onChange={(e) => setRedactMetadata(e.target.checked)}
            />{" "}
            Redact repository metadata
          </label>
          <label>
            <input
              type="checkbox"
              checked={interactive}
              onChange={(e) => setInteractive(e.target.checked)}
            />{" "}
            Interactive filters
          </label>
        </div>
        <button
          className="btn primary self-start"
          onClick={() => {
            download(
              "repolens-portable.html",
              portableHtmlReport(a, project.rules, {
                redactPaths,
                redactSnippets,
                redactAuthors,
                redactMetadata,
                interactive,
              }),
              "text/html",
            );
            toast.success("Portable report downloaded.");
          }}
        >
          Export Portable HTML
        </button>
      </section>
      <article className="panel report">
        {text
          .split("\n\n")
          .map((s, i) =>
            s.startsWith("#") ? <h2 key={i}>{s.replace(/^#+ /, "")}</h2> : <p key={i}>{s}</p>,
          )}
      </article>
    </div>
  );
}
