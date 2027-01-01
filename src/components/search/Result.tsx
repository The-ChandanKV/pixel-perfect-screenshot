import type { Match } from "@/services/searchService";
export function Result({ match: m, q }: { match: Match; q: string }) {
  const i = m.text.toLowerCase().indexOf(q.trim().toLowerCase()),
    end = i + q.trim().length;
  return (
    <span className="result">
      <small>{m.kind}</small>{" "}
      <code>
        {i < 0 ? (
          m.text
        ) : (
          <>
            {m.text.slice(0, i)}
            <mark>{m.text.slice(i, end)}</mark>
            {m.text.slice(end)}
          </>
        )}
      </code>
      <small>
        {m.path} · L{m.line}
      </small>
    </span>
  );
}
