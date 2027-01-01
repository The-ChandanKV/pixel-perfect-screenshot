export type GitHubRepo = { slug: string; ref: string };

// Only the validated repository identifier crosses the browser boundary.
// Never use a pasted URL as a fetch destination or forward query parameters.
export function parseGitHubRepo(value: string): GitHubRepo | undefined {
  const path = value
    .trim()
    .split(/[?#]/, 1)[0]!
    .replace(/^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/|git@github\.com:)/i, "")
    .replace(/\/$/, "");
  const parts = path.split("/");
  const owner = parts[0] ?? "";
  const repo = (parts[1] ?? "").replace(/\.git$/i, "");
  if (
    !/^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i.test(owner) ||
    !/^[a-z\d_.-]{1,100}$/i.test(repo) ||
    repo === "." ||
    repo === ".."
  )
    return;
  const ref = parts.slice(3).join("/");
  if (
    parts.length > 2 &&
    (parts[2] !== "tree" ||
      !ref ||
      ref.length > 255 ||
      ref.includes("..") ||
      parts.slice(3).some((part) => !/^[a-z\d_+-][a-z\d_.+-]*$/i.test(part) || part.endsWith(".")))
  )
    return;
  return { slug: owner + "/" + repo, ref };
}

export const githubHeader = "X-RepoLens-GitHub";
export const archiveLimitHeader = "X-RepoLens-Archive-MB";
export const limitMessage =
  "The GitHub ZIP exceeds your archive limit. Adjust it in Settings or open a smaller folder.";
