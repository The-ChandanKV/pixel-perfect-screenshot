import { useEffect, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { changeSettings, useWorkspace, reset, removeProject } from "@/stores/workspace";
import { schema, type Settings } from "@/types/settings";
import { SimpleBar, Title } from "../common/Common";
type Field = [keyof Settings, string, string[]?];
const groups: Record<string, Field[]> = {
  Appearance: [
    ["theme", "Theme", ["dark", "light", "system"]],
    ["font", "Editor size (px)"],
    ["reduced", "Reduce motion"],
  ],
  "Analysis · next import": [
    ["ignore", "Additional ignored folders (comma-separated)"],
    ["fileKB", "Per-file limit (KB)"],
    ["count", "File count limit"],
    ["repoMB", "Repository limit (MB)"],
    ["archiveMB", "Archive and decompressed limit (MB)"],
    ["large", "Large file threshold (lines)"],
    ["coupling", "Coupling threshold (links)"],
  ],
  Graph: [
    ["direction", "Direction", ["LR", "TB"]],
    ["spacing", "Node spacing (px)"],
    ["style", "Edge style", ["default", "smoothstep", "straight"]],
    ["map", "Show mini-map"],
    ["animate", "Animate selected edges"],
  ],
  Privacy: [
    ["save", "Save analysis locally"],
    ["remember", "Remember source files on this device"],
  ],
};
function Preference({ field: [key, label, values] }: { field: Field }) {
  const s = useWorkspace((s) => s.settings),
    v = s[key];
  const [text, set] = useState(String(v));
  useEffect(() => set(String(v)), [v]);
  const disabled = key === "remember" && !s.save;
  return (
    <label className="listrow">
      {label}
      {values ? (
        <select value={String(v)} onChange={(e) => changeSettings({ [key]: e.target.value })}>
          {values.map((k) => (
            <option key={k} value={k}>
              {k === "LR" ? "Horizontal" : k === "TB" ? "Vertical" : k}
            </option>
          ))}
        </select>
      ) : typeof v === "boolean" ? (
        <input
          type="checkbox"
          checked={v}
          disabled={disabled}
          onChange={() => changeSettings({ [key]: !v })}
        />
      ) : typeof v === "number" ? (
        <input
          type="number"
          style={{ width: 120 }}
          min={key === "font" ? 10 : key === "spacing" ? 16 : 1}
          value={text}
          onChange={(e) => {
            set(e.target.value);
            const n = Number(e.target.value);
            if (schema.shape[key].safeParse(n).success) changeSettings({ [key]: n });
          }}
          onBlur={() => set(String(v))}
        />
      ) : (
        <input value={v} onChange={(e) => changeSettings({ [key]: e.target.value })} />
      )}
    </label>
  );
}
export function SettingsPage() {
  const { project: p, recent } = useWorkspace(),
    navigate = useNavigate();
  const [usage, set] = useState("");
  useEffect(() => {
    void navigator.storage
      ?.estimate()
      .then((info) =>
        set(
          ((info.usage ?? 0) / 1e6).toFixed(2) +
            " MB used of " +
            ((info.quota ?? 0) / 1e6).toFixed(0) +
            " MB available to this origin",
        ),
      )
      .catch(() => set("Storage estimate unavailable"));
  }, [recent]);
  return (
    <>
      <SimpleBar />
      <main className="standalone stack">
        <Title title="Settings" description="Changes apply in this browser.">
          {p && (
            <Link className="btn" to="/project/$id" params={{ id: p.id }}>
              Back to project
            </Link>
          )}
        </Title>
        {Object.entries(groups).map(([group, fields]) => (
          <section className="panel" key={group}>
            <h2>{group}</h2>
            {fields.map((field) => (
              <Preference key={field[0]} field={field} />
            ))}
          </section>
        ))}
        <p>
          Remembering sources saves the open project and future imports to IndexedDB. Turning it off
          removes saved sources. Disabling analysis storage stops future saves. Previously saved
          metadata stays until deleted.
        </p>
        <small>{usage}</small>
        <div className="row">
          {p && (
            <button
              className="btn"
              onClick={async () => {
                if (
                  confirm("Delete the current project and saved source?") &&
                  (await removeProject(p.id))
                )
                  void navigate({ to: "/workspace" });
              }}
            >
              Clear repository
            </button>
          )}
          <button
            className="btn red"
            onClick={async () => {
              if (
                confirm("Erase all RepoLens projects, sources, bookmarks and preferences?") &&
                (await reset())
              )
                void navigate({ to: "/workspace" });
            }}
          >
            Clear all application data
          </button>
        </div>
      </main>
    </>
  );
}
