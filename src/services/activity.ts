import { githubHeader, parseGitHubRepo, type GitHubRepo } from "./github";
import { authHeaders } from "./githubAccess";
import { downloadGitHub } from "./githubDownload";
import { runAnalysis } from "./analysisService";
import { useWorkspace } from "../stores/workspace";
export type Commit = { sha: string; title: string; date: string; author: string };
export type Pull = { base: string; head: string; title: string; fork?: string };
export type Owner = { author: string; count: number };
export async function activity<T>(
  repo: GitHubRepo,
  action: string,
  signal: AbortSignal,
): Promise<T> {
  const id = repo.slug + (repo.ref ? "/tree/" + repo.ref : "");
  if (!parseGitHubRepo(id)) throw Error("Invalid branch name.");
  const r = await fetch("/api/history", {
    method: "POST",
    signal,
    headers: { [githubHeader]: id, "X-RepoLens-Action": action, ...authHeaders(repo) },
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
  });
  if (!r.ok)
    throw Error(
      r.status === 403 || r.status === 429
        ? "GitHub rate limit or insufficient read access. Try later."
        : r.status === 404
          ? "GitHub could not find that repository, branch or pull request. Check read access."
          : "GitHub history is unavailable. Check your connection and access.",
    );
  return r.json();
}
export async function loadRevision(
  repo: GitHubRepo,
  signal: AbortSignal,
  report: (v: string) => void,
) {
  const id = repo.slug + (repo.ref ? "/tree/" + repo.ref : "");
  if (!parseGitHubRepo(id)) throw Error("Invalid repository or branch name.");
  const { settings } = useWorkspace.getState();
  const label = repo.ref || repo.slug;
  report("Downloading " + label);
  const selection = await downloadGitHub(repo, settings.archiveMB, signal, (d) =>
    report(label + " · " + (d.received / 1e6).toFixed(1) + " MB"),
  );
  return runAnalysis({ selection, settings, id: crypto.randomUUID() }, signal, (d) =>
    report(label + " · " + d.stage + " " + d.progress + "%"),
  );
}
