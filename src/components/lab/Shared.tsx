import { useState } from "react";
import type { ReactNode } from "react";
export function Switcher({
  items,
  active,
  change,
}: {
  items: string[];
  active: string;
  change: (name: string) => void;
}) {
  return (
    <div className="lab-switch row">
      {items.map((name) => (
        <button
          type="button"
          aria-pressed={active === name}
          key={name}
          onClick={() => change(name)}
        >
          {name}
        </button>
      ))}
    </div>
  );
}
export function Cards({ items }: { items: [string, string | number][] }) {
  return (
    <div className="lab-metrics">
      {items.map(([name, value]) => (
        <div className="panel" key={name}>
          <small>{name}</small>
          <strong>{value}</strong>
        </div>
      ))}
    </div>
  );
}
export function Rows<T>({
  data,
  render,
  empty = "No matching results.",
}: {
  data: T[];
  render: (item: T, i: number) => ReactNode;
  empty?: string;
}) {
  const [limit, set] = useState(60);
  return (
    <>
      {!data.length && <p className="lab-empty">{empty}</p>}
      {data.slice(0, limit).map((v, i) => (
        <div key={i} className="listrow">
          {render(v, i)}
        </div>
      ))}
      {data.length > limit && (
        <button className="btn" onClick={() => set(limit + 100)}>
          Show more · {data.length - limit} left
        </button>
      )}
    </>
  );
}
