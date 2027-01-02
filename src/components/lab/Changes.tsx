import { useEffect, useState, useMemo, useRef } from "react";
import { GitCompare, RefreshCw } from "lucide-react";
import type { RepositoryAnalysis as Analysis } from "../../types/repository";
import { snapshot, useProject, useWorkspace, saveProject } from "../../stores/workspace";
import { compare, changeColors } from "../../services/compare";
import { buildReviewSummary, diffLines } from "../../services/diff";
import { download } from "../../services/exportService";
import { toast } from "sonner";
import {
  activity,
  loadRevision,
  type Commit,
  type Pull,
  type Owner,
} from "../../services/activity";
import { setAccess, hasAccess, canAuthenticate } from "../../services/githubAccess";
import { parseGitHubRepo } from "../../services/github";
import { architecture, type Diagram } from "../../services/graphService";
import { Title, FileLink } from "../common/Common";
import { Canvas } from "../graph/Canvas";
import { Cards, Rows, Switcher } from "./Shared";
import type { SourceInput } from "../../types/repository";

type Result = {
  before: Analysis;
  after: Analysis;
  label: string;
  beforeSources?: SourceInput[];
  afterSources?: SourceInput[];
  prNumber?: number;
  headSha?: string;
};
type Frame = { commit: Commit; diagram: Diagram; files: number; cycles: number };
function Difference({ result }: { result: Result }) {
  const { before, after, label, beforeSources, afterSources, prNumber, headSha } = result,
    [filter, set] = useState(""),
    [focus, pick] = useState(""),
    [diffFile, setDiffFile] = useState(""),
    [confirmWrite, setConfirmWrite] = useState(false),
    [writeToken, setWriteToken] = useState(""),
    [writeTargetPr, setWriteTargetPr] = useState(prNumber ? String(prNumber) : ""),
    [writeStatus, setWriteStatus] = useState("");
  const project = useProject();
  const repo = project.github;
  const diff = useMemo(() => compare(before, after), [before, after]);
  const summary = useMemo(
    () =>
      buildReviewSummary(label, before, after, {
        ...(beforeSources ? { beforeSources } : {}),
        ...(afterSources ? { afterSources } : {}),
        ...(project.rules ? { rules: project.rules } : {}),
        ...(project.testMap ? { testMap: project.testMap } : {}),
      }),
    [label, before, after, beforeSources, afterSources, project.rules, project.testMap],
  );
  const rows = [...diff.changes];
  const current = project.analysis;
  const matches = rows.filter(
    ([file, status]) =>
      !filter || status === filter || file.toLowerCase().includes(filter.toLowerCase()),
  );
  const beforeSrcMap = useMemo(
    () => new Map((beforeSources ?? []).map((s) => [s.path, s.content])),
    [beforeSources],
  );
  const afterSrcMap = useMemo(
    () => new Map((afterSources ?? []).map((s) => [s.path, s.content])),
    [afterSources],
  );
  const lineDiff = useMemo(() => {
    if (!diffFile) return [];
    const oldText = beforeSrcMap.get(diffFile) ?? "";
    const newText = afterSrcMap.get(diffFile) ?? "";
    if (!oldText && !newText) return [];
    return diffLines(oldText, newText, 3);
  }, [diffFile, beforeSrcMap, afterSrcMap]);

  return (
    <section className="stack">
      <h2>{label}</h2>
      <p>
        {before.name} → {after.name}
      </p>
      <div className="lab-metrics">
        {Object.entries(changeColors).map(([name, color]) => (
          <button
            key={name}
            className="panel"
            aria-pressed={filter === name}
            onClick={() => set(filter === name ? "" : name)}
          >
            <small>{name}</small>
            <strong style={{ color }}>{rows.filter(([, status]) => status === name).length}</strong>
          </button>
        ))}
      </div>
      {summary.renames.length > 0 && (
        <div className="notice">
          <strong>Detected renames ({summary.renames.length}):</strong>{" "}
          {summary.renames
            .map((r) => `${r.from} → ${r.to} (${Math.round(r.similarity * 100)}%)`)
            .join(" · ")}
        </div>
      )}
      {summary.riskItems.length > 0 && (
        <details className="panel" open>
          <summary>Elevated dependency risk · {summary.riskItems.length} file(s)</summary>
          {summary.riskItems.map((r) => (
            <p key={r.file}>
              <strong className="red">Risk {r.score}</strong> ·{" "}
              <button className="underline" onClick={() => pick(r.file)}>
                {r.file}
              </button>{" "}
              — {r.reasons.join("; ")}
            </p>
          ))}
        </details>
      )}
      <details className="panel">
        <summary>
          Review summary · Health {summary.beforeScore} → {summary.afterScore} · +
          {summary.addedEdges.length}/-{summary.removedEdges.length} relationships
        </summary>
        <div className="row" style={{ marginTop: 8 }}>
          <button
            className="btn"
            onClick={() =>
              navigator.clipboard.writeText(summary.markdown).then(
                () => toast.success("Review summary copied."),
                () => toast.error("Clipboard unavailable."),
              )
            }
          >
            Copy Markdown
          </button>
          <button
            className="btn"
            onClick={() => download("review-summary.md", summary.markdown, "text/markdown")}
          >
            Download Markdown
          </button>
        </div>
        <pre style={{ marginTop: 8, overflow: "auto", maxHeight: 280 }}>{summary.markdown}</pre>
        {repo && canAuthenticate() && (
          <details className="panel" style={{ marginTop: 12 }}>
            <summary>Opt-in: Post summary comment to GitHub PR (requires confirmation)</summary>
            <p>
              Target repository: <code>{repo.slug}</code> · Endpoint:{" "}
              <code>
                https://api.github.com/repos/{repo.slug}/issues/{writeTargetPr || "<pr>"}/comments
              </code>
              . Tokens stay in tab memory only and are never saved.
            </p>
            <div className="row">
              <input
                aria-label="Target PR number"
                placeholder="PR number"
                inputMode="numeric"
                value={writeTargetPr}
                onChange={(e) => {
                  setWriteTargetPr(e.target.value);
                  setConfirmWrite(false);
                }}
              />
              <input
                type="password"
                aria-label="GitHub write token"
                autoComplete="off"
                placeholder="Token with pull_requests:write"
                value={writeToken}
                onChange={(e) => {
                  setWriteToken(e.target.value);
                  setConfirmWrite(false);
                }}
              />
            </div>
            <label>
              <input
                type="checkbox"
                checked={confirmWrite}
                onChange={(e) => setConfirmWrite(e.target.checked)}
              />{" "}
              I confirm posting the exact review summary above to <strong>{repo.slug}</strong> PR #
              {writeTargetPr || "?"}
            </label>
            <div className="row">
              <button
                className="btn primary"
                disabled={!confirmWrite || !writeToken || !/^[1-9]\d{0,8}$/.test(writeTargetPr)}
                onClick={async () => {
                  setWriteStatus("Sending...");
                  try {
                    const res = await fetch("/api/github-write", {
                      method: "POST",
                      headers: {
                        "Content-Type": "application/json",
                        Authorization: `Bearer ${writeToken}`,
                      },
                      body: JSON.stringify({
                        action: "comment",
                        repo: repo.slug,
                        pullNumber: Number(writeTargetPr),
                        body: summary.markdown,
                        confirmed: true,
                      }),
                    });
                    const data = (await res.json()) as {
                      ok?: boolean;
                      url?: string;
                      error?: string;
                    };
                    if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
                    setWriteStatus(`Posted: ${data.url ?? "success"}`);
                    setConfirmWrite(false);
                    setWriteToken("");
                  } catch (err) {
                    setWriteStatus(`Error: ${(err as Error).message}`);
                  }
                }}
              >
                Confirm & Post Comment
              </button>
              {headSha && (
                <button
                  className="btn"
                  disabled={!confirmWrite || !writeToken}
                  onClick={async () => {
                    setWriteStatus("Creating check run...");
                    try {
                      const res = await fetch("/api/github-write", {
                        method: "POST",
                        headers: {
                          "Content-Type": "application/json",
                          Authorization: `Bearer ${writeToken}`,
                        },
                        body: JSON.stringify({
                          action: "check",
                          repo: repo.slug,
                          headSha,
                          name: "RepoLens Review",
                          conclusion: summary.introducedCycles.length
                            ? "action_required"
                            : "success",
                          summary: summary.markdown,
                          annotations: summary.riskItems.slice(0, 20).map((r) => ({
                            path: r.file,
                            start_line: 1,
                            end_line: 1,
                            annotation_level: "warning" as const,
                            title: `Elevated risk (${r.score})`,
                            message: r.reasons.join("; "),
                          })),
                          confirmed: true,
                        }),
                      });
                      const data = (await res.json()) as {
                        ok?: boolean;
                        url?: string;
                        error?: string;
                      };
                      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
                      setWriteStatus(`Check run posted: ${data.url ?? "success"}`);
                      setConfirmWrite(false);
                      setWriteToken("");
                    } catch (err) {
                      setWriteStatus(`Error: ${(err as Error).message}`);
                    }
                  }}
                >
                  Confirm & Post Check Run
                </button>
              )}
            </div>
            {writeStatus && <small role="status">{writeStatus}</small>}
          </details>
        )}
      </details>
      {rows.some(([, s]) => s === "Unverified") ? (
        <p>Older snapshots lack fingerprints. Re-import to verify unchanged sizes.</p>
      ) : null}
      {diff.introduced.length > 0 && (
        <div className="notice">
          New or changed cycles · {diff.introduced.map((g) => g.join(", ")).join(" / ")}
        </div>
      )}
      {diff.packages.length > 0 && (
        <details className="panel">
          <summary>Dependency version changes · {diff.packages.length}</summary>
          {diff.packages.map((v, i) => (
            <p key={i}>{v}</p>
          ))}
        </details>
      )}
      {!!rows.length && (
        <>
          <div className="lab-canvas">
            <Canvas diagram={diff.diagram} select={pick} active={focus} />
          </div>
          {focus && (
            <code>
              {focus} · {diff.changes.get(focus)}
            </code>
          )}
        </>
      )}
      <section className="panel">
        <div className="row">
          <h2 className="grow">Files · {matches.length}</h2>
          <input
            aria-label="Filter differences"
            value={filter}
            placeholder="Status or path"
            onChange={(e) => set(e.target.value)}
          />
        </div>
        <Rows
          data={matches}
          empty="No matching differences."
          render={([path, status]) => (
            <>
              <span style={{ color: changeColors[status] }}>{status}</span>
              <button
                className="grow text-left"
                onClick={() => {
                  pick(path);
                  if (beforeSrcMap.has(path) || afterSrcMap.has(path)) setDiffFile(path);
                }}
              >
                {path}
              </button>
              {(beforeSrcMap.has(path) || afterSrcMap.has(path)) && (
                <button className="btn" onClick={() => setDiffFile(diffFile === path ? "" : path)}>
                  Diff
                </button>
              )}
              {((current === before && status !== "Added") ||
                (current === after && status !== "Removed")) && (
                <FileLink path={path} label="Source" />
              )}
            </>
          )}
        />
      </section>
      {diffFile && (
        <section className="panel stack">
          <div className="row">
            <h2 className="grow">Line diff · {diffFile}</h2>
            <FileLink path={diffFile} label="Open source" />
            <button className="btn" onClick={() => setDiffFile("")}>
              Close
            </button>
          </div>
          {lineDiff.length === 0 ? (
            <p>No line-level changes available (source text may not be stored in memory).</p>
          ) : (
            <pre style={{ overflow: "auto", maxHeight: 380, fontSize: 12 }}>
              {lineDiff.map((ln, idx) => (
                <div
                  key={idx}
                  style={{
                    background:
                      ln.type === "add"
                        ? "#16a34a26"
                        : ln.type === "remove"
                          ? "#dc262626"
                          : "transparent",
                  }}
                >
                  <span style={{ opacity: 0.6, display: "inline-block", width: 72 }}>
                    {ln.oldLine ?? ""} {ln.newLine ?? ""}
                  </span>
                  {ln.type === "add" ? "+ " : ln.type === "remove" ? "- " : "  "}
                  {ln.text}
                </div>
              ))}
            </pre>
          )}
        </section>
      )}
    </section>
  );
}

function Playback({ frames }: { frames: Frame[] }) {
  const [frame, seek] = useState(0),
    [playing, play] = useState(false),
    [node, pick] = useState("");
  const item = frames[frame]!;
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => seek((i) => (i + 1) % frames.length), 2600);
    return () => clearInterval(id);
  }, [playing, frames]);
  return (
    <div className="stack">
      <div className="row">
        <button className="btn" onClick={() => play(!playing)}>
          {playing ? "Pause" : "Play timeline"}
        </button>
        <input
          className="grow"
          type="range"
          min="0"
          max={frames.length - 1}
          value={frame}
          aria-label="Commit frame"
          onChange={(e) => {
            play(false);
            seek(+e.target.value);
          }}
        />
        <code>{item.commit.sha.slice(0, 8)}</code>
      </div>
      <p>
        {item.commit.title} · {item.files} files · {item.cycles} cycles
      </p>
      <div className="lab-canvas">
        <Canvas diagram={item.diagram} active={node} select={pick} />
      </div>
      <p>
        {item.diagram.items
          .find((n) => n.id === node)
          ?.members?.slice(0, 12)
          .join(" · ")}
      </p>
    </div>
  );
}

export function Changes() {
  const p = useProject(),
    repo = p.github,
    recent = useWorkspace((s) => s.recent).filter((r) => r.id !== p.id);
  const [tab, show] = useState(repo ? "GitHub" : "Compare projects"),
    [other, choose] = useState(recent[0]?.id ?? ""),
    [base, setBase] = useState(repo?.ref ?? ""),
    [head, setHead] = useState(""),
    [pull, setPull] = useState(""),
    [branches, list] = useState<string[]>([]);
  const [commits, history] = useState<Commit[]>([]),
    [owners, people] = useState<Owner[]>([]),
    [touches, touch] = useState<{ path: string; authors: string[] }[]>([]),
    [frames, setFrames] = useState<Frame[]>([]),
    [count, limit] = useState(3);
  const [result, set] = useState<Result>(),
    [busy, report] = useState(""),
    [error, fail] = useState(""),
    [token, enter] = useState(""),
    [auth, login] = useState(repo ? hasAccess(repo.slug) : false);
  const job = useRef<AbortController | null>(null);
  useEffect(() => () => job.current?.abort(), []);
  async function run(task: (signal: AbortSignal) => Promise<void>) {
    job.current?.abort();
    const c = new AbortController();
    job.current = c;
    fail("");
    report("Loading…");
    set(undefined);
    try {
      await task(c.signal);
    } catch (e) {
      if (!c.signal.aborted) fail((e as Error).message);
    } finally {
      if (job.current === c) report("");
    }
  }
  async function load(signal: AbortSignal) {
    const data = await activity<Commit[]>(repo!, "commits", signal);
    history(data);
    return data;
  }
  function compareRefs(
    left: string,
    right: string,
    label: string,
    fork?: string,
    prNumber?: number,
    headSha?: string,
  ) {
    return async (signal: AbortSignal) => {
      const before = await loadRevision({ slug: repo!.slug, ref: left }, signal, report);
      const after = await loadRevision({ slug: fork || repo!.slug, ref: right }, signal, report);
      set({
        before: before.analysis,
        after: after.analysis,
        label,
        ...(before.sourceFiles ? { beforeSources: before.sourceFiles } : {}),
        ...(after.sourceFiles ? { afterSources: after.sourceFiles } : {}),
        ...(prNumber ? { prNumber } : {}),
        ...(headSha ? { headSha } : {}),
      });
    };
  }
  return (
    <div className="page stack lab">
      <Title
        title="Changes"
        description="Compare snapshots, explore GitHub history and trace affected dependencies."
      >
        {repo && (
          <button
            className="btn"
            disabled={!!busy}
            onClick={() =>
              run(async (signal) => {
                const next = await loadRevision(repo, signal, report);
                signal.throwIfAborted();
                const after = { ...next.analysis, id: p.id };
                await saveProject({
                  ...p,
                  ...next,
                  id: p.id,
                  analysis: after,
                  positions: p.positions,
                  bookmarks: p.bookmarks,
                });
                set({
                  before: p.analysis,
                  after,
                  label: "Since last refresh",
                  ...(p.sourceFiles ? { beforeSources: p.sourceFiles } : {}),
                  ...(next.sourceFiles ? { afterSources: next.sourceFiles } : {}),
                });
              })
            }
          >
            <RefreshCw />
            Refresh repository
          </button>
        )}
      </Title>
      <Switcher
        items={["Compare projects", ...(repo ? ["GitHub", "Activity", "Timeline"] : [])]}
        active={tab}
        change={(name) => {
          show(name);
          set(undefined);
          fail("");
        }}
      />
      {!repo && (
        <div className="notice">
          Import a GitHub link in Workspace for branches, pull requests, contributors and an
          architecture timeline. Local projects can compare saved snapshots.
        </div>
      )}
      {repo && canAuthenticate() && (
        <details className="lab-access">
          <summary>
            {repo.slug} · {auth ? "Token active" : "GitHub access"}
          </summary>
          <div className="row">
            <input
              type="password"
              aria-label="Repository token"
              autoComplete="off"
              placeholder="Read-only GitHub token"
              value={token}
              onChange={(e) => enter(e.target.value)}
            />
            <button
              className="btn"
              disabled={!token}
              onClick={() => {
                try {
                  setAccess(repo.slug, token);
                  enter("");
                  login(true);
                  fail("");
                } catch (e) {
                  fail((e as Error).message);
                }
              }}
            >
              Use for this tab
            </button>
            <button
              className="btn"
              onClick={() => {
                setAccess(repo.slug, "");
                enter("");
                login(false);
              }}
            >
              Clear token
            </button>
          </div>
        </details>
      )}
      {busy && (
        <div className="notice" role="status">
          {busy}{" "}
          <button className="btn" onClick={() => job.current?.abort()}>
            Cancel
          </button>
        </div>
      )}
      {error && (
        <div className="notice" role="alert">
          {error}
        </div>
      )}
      <fieldset disabled={!!busy} className="stack min-w-0">
        {tab === "Compare projects" && (
          <section className="panel stack">
            <h2>Compare with {p.name}</h2>
            <p>
              Choose an earlier snapshot or a different repository as the baseline. Affected files
              include indirect dependents in either graph.
            </p>
            <div className="row">
              <select
                className="grow"
                aria-label="Baseline project"
                value={other}
                onChange={(e) => choose(e.target.value)}
              >
                {!recent.length && <option value="">Open another project first</option>}
                {recent.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} · {new Date(r.analyzedAt).toLocaleString()}
                  </option>
                ))}
              </select>
              <button
                className="btn primary"
                disabled={!other}
                onClick={() =>
                  run(async (signal) => {
                    const old = await snapshot(other);
                    signal.throwIfAborted();
                    if (!old) throw Error("Baseline no longer available.");
                    set({
                      before: old.analysis,
                      after: p.analysis,
                      label: "Project comparison",
                      ...(old.sourceFiles ? { beforeSources: old.sourceFiles } : {}),
                      ...(p.sourceFiles ? { afterSources: p.sourceFiles } : {}),
                    });
                  })
                }
              >
                <GitCompare />
                Compare projects
              </button>
            </div>
          </section>
        )}
        {repo && tab === "GitHub" && (
          <section className="panel stack">
            <div className="row">
              <h2 className="grow">Compare branches or commits</h2>
              <button
                className="btn"
                onClick={() =>
                  run(async (s) => list(await activity<string[]>(repo, "branches", s)))
                }
              >
                Load branches
              </button>
            </div>
            <p>
              Leave the base empty for the default branch. Each comparison downloads and analyzes
              two snapshots.
            </p>
            <datalist id="refs">
              {branches.map((b) => (
                <option key={b} value={b} />
              ))}
            </datalist>
            <div className="row">
              <input
                list="refs"
                aria-label="Base ref"
                className="grow"
                placeholder="Default branch"
                value={base}
                onChange={(e) => setBase(e.target.value)}
              />
              →
              <input
                list="refs"
                aria-label="Head ref"
                className="grow"
                value={head}
                onChange={(e) => setHead(e.target.value)}
                placeholder="Branch or commit SHA"
              />
              <button
                className="btn primary"
                disabled={!head.trim()}
                onClick={() => run(compareRefs(base.trim(), head.trim(), "Revision comparison"))}
              >
                Compare revisions
              </button>
            </div>
            <div className="row">
              <input
                aria-label="Pull request number"
                placeholder="Pull request number"
                inputMode="numeric"
                value={pull}
                onChange={(e) => setPull(e.target.value)}
              />
              <button
                className="btn"
                disabled={!/^[1-9]\d{0,8}$/.test(pull)}
                onClick={() =>
                  run(async (signal) => {
                    const pr = await activity<Pull>(repo, "pull/" + pull, signal);
                    if (pr.fork && !parseGitHubRepo(pr.fork)) throw Error("Invalid fork.");
                    await compareRefs(
                      pr.base,
                      pr.head,
                      "#" + pull + " · " + pr.title,
                      pr.fork,
                      Number(pull),
                      pr.head,
                    )(signal);
                  })
                }
              >
                Analyze pull request
              </button>
            </div>
            <small>
              Compares the pull request head with its common ancestor on the base branch. The head
              repository must be accessible.
            </small>
          </section>
        )}
        {repo && tab === "Activity" && (
          <>
            <section className="panel stack">
              <div className="row">
                <button
                  className="btn primary"
                  onClick={() =>
                    run(async (s) => {
                      await load(s);
                      people(await activity<Owner[]>(repo, "contributors", s));
                    })
                  }
                >
                  Load activity
                </button>
                <button
                  className="btn"
                  disabled={!commits.length}
                  onClick={() =>
                    run(async (signal) => {
                      const files = new Map<string, string[]>();
                      for (const c of commits.slice(0, 8)) {
                        report("Reading " + c.sha.slice(0, 8));
                        const data = await activity<{ files: string[] }>(
                          repo,
                          "commits/" + c.sha,
                          signal,
                        );
                        for (const path of data.files) {
                          if (!files.has(path)) files.set(path, []);
                          files.get(path)!.push(c.author);
                        }
                      }
                      touch(
                        [...files]
                          .map(([path, authors]) => ({ path, authors }))
                          .sort((a, b) => b.authors.length - a.authors.length),
                      );
                    })
                  }
                >
                  Map recent ownership
                </button>
              </div>
              <p>
                Up to 30 recent commits and 50 top contributors. Ownership estimates use files
                touched in the last eight commits.
              </p>
              {owners.length > 0 && (
                <div className="lab-chips">
                  {owners.map((o) => (
                    <code key={o.author}>
                      {o.author} · {o.count}
                    </code>
                  ))}
                </div>
              )}
              {!!touches.length && (
                <div className="lab-tiles">
                  {touches.map((t) => (
                    <div
                      key={t.path}
                      className="lab-tile"
                      style={{
                        borderTopColor: "hsl(" + (160 - t.authors.length * 19) + " 75% 55%)",
                      }}
                    >
                      <strong>{t.path}</strong>
                      <p>
                        {t.authors.length} commits · {[...new Set(t.authors)].join(", ")}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </section>
            <section className="panel">
              <h2>Commit history</h2>
              <Rows
                data={commits}
                empty="Load activity to read recent commits from GitHub."
                render={(c) => (
                  <>
                    <code>{c.sha.slice(0, 8)}</code>
                    <div className="grow">
                      <strong>{c.title}</strong>
                      <p>
                        {c.author} · {new Date(c.date).toLocaleDateString()}
                      </p>
                    </div>
                    <button
                      className="btn"
                      onClick={() => {
                        setBase(c.sha);
                        setHead(repo.ref || "HEAD");
                        show("GitHub");
                      }}
                    >
                      Use as base
                    </button>
                  </>
                )}
              />
            </section>
          </>
        )}
        {repo && tab === "Timeline" && (
          <section className="panel stack">
            <h2>Architecture timeline</h2>
            <p>
              Downloads a snapshot per commit, then plays the module diagrams from oldest to newest.
              Only diagrams stay in this view.
            </p>
            <div className="row">
              <select
                aria-label="Timeline length"
                value={count}
                onChange={(e) => limit(+e.target.value)}
              >
                {[2, 3, 5, 8].map((n) => (
                  <option key={n} value={n}>
                    {n} recent commits
                  </option>
                ))}
              </select>
              <button
                className="btn primary"
                onClick={() =>
                  run(async (signal) => {
                    const list = commits.length ? commits : await load(signal);
                    const next: Frame[] = [];
                    for (const commit of list.slice(0, count).reverse()) {
                      const { analysis: a } = await loadRevision(
                        { slug: repo.slug, ref: commit.sha },
                        signal,
                        report,
                      );
                      next.push({
                        commit,
                        diagram: architecture(a, "module"),
                        files: a.files.length,
                        cycles: a.circularGroups.length,
                      });
                    }
                    if (!next.length) throw Error("No commits found.");
                    setFrames(next);
                  })
                }
              >
                Build timeline
              </button>
            </div>
            {!!frames.length && (
              <Playback key={frames.map((f) => f.commit.sha).join()} frames={frames} />
            )}
          </section>
        )}
      </fieldset>
      {result && <Difference result={result} />}
    </div>
  );
}
