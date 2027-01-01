import { picker, watching, readFolder, type Folder } from "../../services/watch";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  FolderOpen,
  FileArchive,
  ArrowRight,
  Play,
  Trash2,
  UploadCloud,
  FolderGit2,
  Github,
  ShieldCheck,
} from "lucide-react";
import { SimpleBar, Title, Loading } from "../common/Common";
import { useWorkspace, removeProject, saveProject } from "@/stores/workspace";
import { folderSelection, dropped, type Selection } from "@/services/importService";
import { runAnalysis } from "@/services/analysisService";
import { hasAccess, setAccess, canAuthenticate } from "@/services/githubAccess";
import { parseGitHubRepo, type GitHubRepo } from "@/services/github";
import { downloadGitHub, type DownloadProgress } from "@/services/githubDownload";
import { getDemoRepository } from "@/fixtures/demoRepository";
import type { AnalysisProgress } from "@/types/repository";

type Source = Selection | DataTransferItem[] | { kind: "github"; repo: GitHubRepo };
type ImportProgress =
  AnalysisProgress | (DownloadProgress & { stage: "Downloading from GitHub"; detail: string });
const mb = (bytes: number) => (bytes / 1e6).toFixed(2) + " MB";

function ImportStatus({
  progress,
  elapsed,
  cancel,
}: {
  progress: ImportProgress;
  elapsed: number;
  cancel: () => void;
}) {
  const downloading = "received" in progress;
  const percentage = downloading
    ? progress.total
      ? Math.floor((progress.received * 100) / progress.total)
      : undefined
    : progress.progress;
  const summary = downloading
    ? progress.total
      ? mb(progress.received) + " / " + mb(progress.total)
      : "Receiving archive"
    : progress.processed +
      " / " +
      progress.total +
      " files · " +
      (progress.warnings ?? 0) +
      " warnings";
  return (
    <section className="panel stack" aria-live="polite">
      <div className="row">
        <h2 className="grow">{progress.stage}</h2>
        {downloading && percentage === undefined ? mb(progress.received) : percentage + "%"}
      </div>
      <progress aria-label={progress.stage} max={100} value={percentage} />
      <code>{progress.detail}</code>
      <div className="row">
        <small className="grow">
          {summary} · {elapsed}s
        </small>
        <button className="btn" onClick={cancel}>
          Cancel
        </button>
      </div>
    </section>
  );
}

export function Workspace() {
  const { recent, ready, settings } = useWorkspace();
  const navigate = useNavigate();
  const folder = useRef<HTMLInputElement>(null),
    zip = useRef<HTMLInputElement>(null),
    job = useRef<AbortController | null>(null);
  const [over, drag] = useState(false),
    [github, setGithub] = useState(""),
    [token, setToken] = useState(""),
    [error, fail] = useState(""),
    [progress, set] = useState<ImportProgress>(),
    [elapsed, tick] = useState(0);
  const busy = !!progress;
  useEffect(() => {
    folder.current?.setAttribute("webkitdirectory", "");
    return () => job.current?.abort();
  }, []);
  useEffect(() => {
    if (!busy) return;
    const start = Date.now(),
      timer = setInterval(() => tick(Math.floor((Date.now() - start) / 1000)), 500);
    return () => clearInterval(timer);
  }, [busy]);
  const open = (id: string) => navigate({ to: "/project/$id", params: { id } });
  async function begin(selection: Source | { kind: "watch"; folder: Folder }) {
    job.current?.abort();
    const controller = (job.current = new AbortController()),
      signal = controller.signal;
    tick(0);
    fail("");
    set({
      stage: "Validating selection",
      progress: 0,
      detail: "Checking paths and limits",
      processed: 0,
      total: 0,
    });
    try {
      let source: Selection;
      let stamp = "";
      if (Array.isArray(selection)) source = await dropped(selection, settings, signal);
      else if (selection.kind === "watch") {
        const read = await readFolder(selection.folder, settings, signal);
        stamp = read.stamp;
        source = { kind: read.kind, entries: read.entries };
      } else if (selection.kind === "github") {
        const report = (value: DownloadProgress) => {
          if (!signal.aborted)
            set({ ...value, stage: "Downloading from GitHub", detail: selection.repo.slug });
        };
        report({ received: 0, total: 0 });
        source = await downloadGitHub(selection.repo, settings.archiveMB, signal, report);
        signal.throwIfAborted();
        set({
          stage: "Checking ZIP archive",
          progress: 0,
          detail: selection.repo.slug,
          processed: 0,
          total: 0,
        });
      } else source = selection;
      const id = source.kind === "demo" ? "demo" : crypto.randomUUID();
      const project = await runAnalysis({ selection: source, settings, id }, signal, set);
      signal.throwIfAborted();
      if (!Array.isArray(selection) && selection.kind === "github")
        project.github = { ...selection.repo, private: hasAccess(selection.repo.slug) };
      if (!Array.isArray(selection) && selection.kind === "watch")
        watching.set(id, { folder: selection.folder, stamp });
      await saveProject(project);
      if (!signal.aborted) await open(id);
    } catch (e) {
      if (!Array.isArray(selection) && selection.kind === "github" && job.current === controller)
        setAccess(selection.repo.slug, "");
      if (!signal.aborted)
        fail(e instanceof Error ? e.message : "Could not read files. Try a folder or ZIP.");
    } finally {
      if (job.current === controller) set(undefined);
    }
  }
  return (
    <>
      <SimpleBar />
      <main className="standalone">
        <Title
          title="Workspace"
          description="Open a local project, import a GitHub repository or explore the demo."
        />
        <input
          type="file"
          multiple
          hidden
          ref={folder}
          aria-label="Repository folder"
          onChange={(e) => {
            if (e.target.files?.length) void begin(folderSelection([...e.target.files]));
            e.target.value = "";
          }}
        />
        <input
          type="file"
          hidden
          ref={zip}
          aria-label="ZIP archive"
          accept=".zip"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void begin({ kind: "zip", file });
            e.target.value = "";
          }}
        />
        {!ready ? (
          <Loading />
        ) : progress ? (
          <ImportStatus
            progress={progress}
            elapsed={elapsed}
            cancel={() => {
              job.current?.abort();
              set(undefined);
            }}
          />
        ) : (
          <>
            <section
              className={"drop stack " + (over ? "over" : "")}
              onDragOver={(e) => {
                e.preventDefault();
                drag(true);
              }}
              onDragLeave={() => drag(false)}
              onDrop={(e) => {
                e.preventDefault();
                drag(false);
                void begin([...e.dataTransfer.items]);
              }}
            >
              <UploadCloud size={36} />
              <h2>Drop a folder or ZIP here</h2>
              <div className="row justify-center">
                <button className="btn primary" onClick={() => folder.current?.click()}>
                  <FolderOpen />
                  Select Project Folder
                </button>
                <button className="btn" onClick={() => zip.current?.click()}>
                  <FileArchive />
                  Upload ZIP
                </button>
                {picker() && (
                  <button
                    className="btn"
                    title="Check for changes every 5 seconds while the project is open"
                    onClick={async () => {
                      try {
                        const folder = await picker()!.call(window);
                        void begin({ kind: "watch", folder });
                      } catch (e) {
                        if ((e as Error).name !== "AbortError") fail((e as Error).message);
                      }
                    }}
                  >
                    Watch folder
                  </button>
                )}
              </div>
              <small className="row justify-center">
                <ShieldCheck />
                Local analysis ·{" "}
                {settings.remember ? "Sources saved in this browser" : "Sources kept in memory"}
              </small>
            </section>
            <form
              className="panel github-import"
              aria-label="Import from GitHub"
              onSubmit={(event) => {
                event.preventDefault();
                const repo = parseGitHubRepo(github);
                if (!repo) {
                  fail("Enter a public GitHub repository or branch URL, or use owner/repository.");
                  return;
                }
                try {
                  setAccess(repo.slug, token);
                  setToken("");
                  void begin({ kind: "github", repo });
                } catch (e) {
                  fail((e as Error).message);
                }
              }}
            >
              <label className="row" htmlFor="github-repository">
                <Github aria-hidden="true" />
                Import from GitHub
              </label>
              <div className="github-fields">
                <input
                  id="github-repository"
                  value={github}
                  placeholder="https://github.com/owner/repository"
                  spellCheck={false}
                  autoComplete="off"
                  autoCapitalize="none"
                  required
                  maxLength={600}
                  aria-describedby="github-help"
                  onChange={(e) => {
                    setGithub(e.target.value);
                    fail("");
                  }}
                />
                <button className="btn primary" type="submit">
                  Import repository <ArrowRight />
                </button>
              </div>
              {canAuthenticate() && (
                <details>
                  <summary>Private repository access</summary>
                  <p>
                    Use a fine-grained read-only GitHub token. Sent through this loopback server to
                    GitHub, held in this tab until cleared or reloaded.
                  </p>
                  <input
                    aria-label="GitHub read token"
                    type="password"
                    autoComplete="off"
                    placeholder="Optional read-only token"
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                  />
                </details>
              )}
              <small id="github-help">
                Paste a repository or branch link. RepoLens downloads the ZIP from GitHub and
                analyzes it locally.
              </small>
            </form>
            {error && (
              <div role="alert" className="notice">
                {error}
              </div>
            )}
            <button
              className="panel row w-full my-5"
              onClick={() => begin({ kind: "demo", files: getDemoRepository() })}
            >
              <Play className="violet" />
              <strong>Explore Demo Repository</strong>
              <ArrowRight className="ml-auto" />
            </button>
            <h2 className="mt-10 mb-3">Recent projects</h2>
            {!recent.length && <p>Projects you open here will appear in this browser.</p>}
            {recent.map((p) => (
              <div className="listrow" key={p.id}>
                <button className="row grow" onClick={() => open(p.id)}>
                  <FolderGit2 />
                  {p.name}
                  <small>{new Date(p.analyzedAt).toLocaleString()}</small>
                </button>
                <button
                  className="icon"
                  title="Delete project"
                  onClick={() => {
                    if (confirm("Delete this analysis and any saved source?"))
                      void removeProject(p.id);
                  }}
                >
                  <Trash2 />
                </button>
              </div>
            ))}
          </>
        )}
      </main>
    </>
  );
}
