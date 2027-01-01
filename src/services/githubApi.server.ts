import { parseGitHubRepo, githubHeader } from "./github";
export function authorized(request: Request) {
  const auth = request.headers.get("authorization");
  if (!auth) return {};
  const url = new URL(request.url);
  if (
    !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
    request.headers.get("origin") !== url.origin ||
    !/^Bearer [\w-]{16,255}$/.test(auth)
  )
    throw new Error("Local requests only");
  return { Authorization: auth };
}
export function apiHeaders(request: Request) {
  return {
    Accept: "application/vnd.github+json",
    "User-Agent": "RepoLens-local",
    ...authorized(request),
  };
}
export async function privateArchive(
  request: Request,
  slug: string,
  ref: string,
  signal: AbortSignal,
) {
  const response = await fetch(
    "https://api.github.com/repos/" + slug + "/zipball/" + encodeURIComponent(ref || "HEAD"),
    { signal, headers: apiHeaders(request), redirect: "manual", cache: "no-store" },
  );
  const target = response.headers.get("location");
  if (response.status !== 302 || !target) return response;
  const url = new URL(target);
  if (url.origin !== "https://codeload.github.com" || url.username || url.password)
    throw Error("Unexpected archive host");
  return fetch(url, { signal, redirect: "error", credentials: "omit", cache: "no-store" });
}
const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
export async function githubActivity(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return json(null, 403);
  const repo = parseGitHubRepo(request.headers.get(githubHeader) ?? "");
  const cmd = request.headers.get("X-RepoLens-Action") ?? "";
  if (!repo) return json(null, 400);
  const path =
    cmd === "branches"
      ? "branches?per_page=100"
      : cmd === "commits"
        ? "commits?per_page=30" + (repo.ref ? "&sha=" + encodeURIComponent(repo.ref) : "")
        : cmd === "contributors"
          ? "contributors?per_page=50"
          : /^pull\/[1-9]\d{0,8}$/.test(cmd)
            ? cmd.replace("pull/", "pulls/")
            : /^commits\/[0-9a-f]{40}$/.test(cmd)
              ? cmd
              : "";
  if (!path) return json(null, 400);
  try {
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(30000)]);
    const res = await fetch("https://api.github.com/repos/" + repo.slug + "/" + path, {
      signal,
      headers: apiHeaders(request),
      redirect: "error",
      cache: "no-store",
    });
    if (!res.ok) {
      await res.body?.cancel();
      return json(null, res.status);
    }
    const data = await res.json();
    if (cmd === "commits")
      return json(
        data.map(
          (item: {
            sha: string;
            commit: { message: string; author: { name: string; date: string } };
          }) => ({
            sha: item.sha,
            title: item.commit.message.split("\n")[0]!.slice(0, 200),
            author: item.commit.author.name,
            date: item.commit.author.date,
          }),
        ),
      );
    if (cmd === "branches") return json(data.map((i: { name: string }) => i.name));
    if (cmd === "contributors")
      return json(
        data.map((i: { login: string; contributions: number }) => ({
          author: i.login,
          count: i.contributions,
        })),
      );
    if (cmd.startsWith("pull/")) {
      const left = data.base.sha,
        right = data.head.sha;
      if (![left, right].every((s) => /^[0-9a-f]{40}$/.test(s))) return json(null, 502);
      // Compare the PR to its common ancestor, excluding unrelated base-branch edits.
      const compare = await fetch(
        "https://api.github.com/repos/" +
          repo.slug +
          "/compare/" +
          left +
          "..." +
          right +
          "?per_page=1",
        { signal, headers: apiHeaders(request), redirect: "error", cache: "no-store" },
      );
      if (!compare.ok) {
        await compare.body?.cancel();
        return json(null, compare.status);
      }
      const ancestor = (await compare.json()).merge_base_commit?.sha;
      if (!/^[0-9a-f]{40}$/.test(ancestor)) return json(null, 502);
      return json({
        title: data.title,
        base: ancestor,
        head: data.head.sha,
        fork: data.head.repo?.full_name,
      });
    }
    return json({ files: data.files?.map((f: { filename: string }) => f.filename) ?? [] });
  } catch {
    return json(null, 502);
  }
}
