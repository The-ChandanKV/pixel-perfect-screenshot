import { htmlReport } from "../../engine/publication";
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
  return (
    <div className="page stack">
      <Title
        title="Reports"
        description="Generated locally. Exports include file paths and analysis metadata, without source text."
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
