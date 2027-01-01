import { authHeaders } from "./githubAccess";
import { archiveLimitHeader, githubHeader, limitMessage, type GitHubRepo } from "./github";

export type DownloadProgress = { received: number; total: number };

const errors: Record<number, string> = {
  401: "GitHub rejected the token. Check repository read access.",
  404: "Repository or branch not found. Check the link and make sure it’s public. For private projects, use a local folder or ZIP.",
  413: limitMessage,
  429: "GitHub is limiting downloads. Try again later or open a local ZIP.",
  504: "The GitHub download timed out. Retry or use a local ZIP.",
};
const unavailable = "Couldn’t download from GitHub. Check your connection or open a local ZIP.";

export async function downloadGitHub(
  repo: GitHubRepo,
  archiveMB: number,
  signal: AbortSignal,
  progress: (value: DownloadProgress) => void,
) {
  const identifier = repo.slug + (repo.ref ? "/tree/" + repo.ref : "");
  const response = await fetch("/api/github", {
    method: "POST",
    headers: {
      ...authHeaders(repo),
      [githubHeader]: identifier,
      [archiveLimitHeader]: String(archiveMB),
    },
    signal,
    cache: "no-store",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    redirect: "error",
  }).catch(() => {
    signal.throwIfAborted();
    throw new Error(unavailable);
  });
  if (
    !response.ok ||
    !response.body ||
    !response.headers.get("content-type")?.startsWith("application/zip")
  ) {
    throw new Error(errors[response.status] ?? unavailable);
  }
  const reader = response.body.getReader();
  const total = Number(response.headers.get("content-length")) || 0;
  const max = archiveMB * 1e6;
  const chunks: BlobPart[] = [];
  let received = 0,
    lastUpdate = 0;
  try {
    if (total > max) throw new Error(limitMessage);
    while (true) {
      signal.throwIfAborted();
      const { value, done } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > max) throw new Error(limitMessage);
      chunks.push(value as Uint8Array<ArrayBuffer>);
      if (performance.now() - lastUpdate >= 100) {
        progress({ received, total });
        lastUpdate = performance.now();
      }
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    signal.throwIfAborted();
    throw error instanceof TypeError ? new Error(unavailable) : error;
  } finally {
    reader.releaseLock();
  }
  if (!received || (total && total !== received)) throw new Error(unavailable);
  const name = repo.slug + (repo.ref ? " @ " + repo.ref : "");
  return {
    kind: "zip" as const,
    name,
    file: new File(chunks, "github.zip", { type: "application/zip" }),
  };
}
