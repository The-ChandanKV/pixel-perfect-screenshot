import { useMemo, useState } from "react";
import { useProject } from "@/stores/workspace";
import { useProjectNav, useDebounced } from "@/hooks/useProjectNav";
import { Title } from "../common/Common";
import { search } from "@/services/searchService";
import { Result } from "./Result";
export function SearchPage() {
  const p = useProject(),
    go = useProjectNav(),
    [input, set] = useState(""),
    q = useDebounced(input);
  const hits = useMemo(() => search(p, q), [p, q]);
  return (
    <div className="page">
      <Title
        title="Search"
        description={
          p.sourceFiles
            ? "Find files, folders, symbols, exports and source lines."
            : "Searching metadata only. Re-import to search source text."
        }
      />
      <input
        className="w-full mb-4"
        autoFocus
        placeholder="Search repository…"
        value={input}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && hits[0]) void go("code", hits[0].path, hits[0].line);
        }}
      />
      {q && <p>{hits.length === 200 ? "First 200" : hits.length} results</p>}
      {hits.map((m, i) => (
        <button key={i} className="listrow w-full" onClick={() => go("code", m.path, m.line)}>
          <Result match={m} q={q} />
        </button>
      ))}
    </div>
  );
}
