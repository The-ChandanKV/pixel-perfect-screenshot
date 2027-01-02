import { z } from "zod";
import { parseGitHubRepo } from "./github";
import { apiHeaders } from "./githubApi.server";

const writePayloadSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("comment"),
    repo: z.string().min(3),
    pullNumber: z.number().int().positive(),
    body: z.string().min(1).max(60000),
    confirmed: z.literal(true),
  }),
  z.object({
    action: z.literal("check"),
    repo: z.string().min(3),
    headSha: z.string().regex(/^[0-9a-f]{40}$/),
    name: z.string().min(1).max(100),
    conclusion: z.enum(["success", "neutral", "failure", "action_required"]),
    summary: z.string().min(1).max(60000),
    annotations: z
      .array(
        z.object({
          path: z.string().min(1).max(500),
          start_line: z.number().int().positive(),
          end_line: z.number().int().positive(),
          annotation_level: z.enum(["notice", "warning", "failure"]),
          message: z.string().min(1).max(2000),
          title: z.string().max(255).optional(),
        }),
      )
      .max(50)
      .default([]),
    confirmed: z.literal(true),
  }),
]);

const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Strictly opt-in GitHub PR comment & check-run annotation relay.
 * Requires loopback host, matching Origin, explicit `confirmed: true`, and valid Bearer token.
 * Tokens are never persisted or logged.
 */
export async function githubWrite(request: Request) {
  const url = new URL(request.url);
  if (
    !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
    request.headers.get("origin") !== url.origin
  ) {
    return json(
      { error: "Write operations are restricted to same-origin loopback requests." },
      403,
    );
  }
  const auth = request.headers.get("authorization");
  if (!auth) {
    return json({ error: "GitHub write token required in Authorization header." }, 401);
  }
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return json({ error: "Invalid JSON body." }, 400);
  }
  const parsed = writePayloadSchema.safeParse(raw);
  if (!parsed.success) {
    return json({ error: "Invalid write payload or missing explicit confirmation." }, 400);
  }
  const payload = parsed.data;
  const repo = parseGitHubRepo(payload.repo);
  if (!repo) {
    return json({ error: "Invalid repository slug." }, 400);
  }

  let headers: Record<string, string>;
  try {
    headers = { ...apiHeaders(request), "Content-Type": "application/json" };
  } catch {
    return json({ error: "Authorization rejected." }, 403);
  }

  const endpoint =
    payload.action === "comment"
      ? `https://api.github.com/repos/${repo.slug}/issues/${payload.pullNumber}/comments`
      : `https://api.github.com/repos/${repo.slug}/check-runs`;

  const body =
    payload.action === "comment"
      ? { body: payload.body }
      : {
          name: payload.name,
          head_sha: payload.headSha,
          status: "completed",
          conclusion: payload.conclusion,
          output: {
            title: payload.name,
            summary: payload.summary,
            annotations: payload.annotations,
          },
        };

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(30000)]),
    });
    if (!res.ok) {
      await res.body?.cancel();
      return json({ error: `GitHub API returned HTTP ${res.status}.` }, res.status);
    }
    const result = (await res.json()) as { html_url?: string; id?: number };
    return json({ ok: true, id: result.id, url: result.html_url });
  } catch {
    return json({ error: "Failed to contact GitHub API." }, 502);
  }
}
