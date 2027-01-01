import { privateArchive } from "./githubApi.server";
import { schema } from "@/types/settings";
import { archiveLimitHeader, githubHeader, parseGitHubRepo } from "./github";

// GitHub's archive endpoint does not allow cross-origin browser reads.
// This endpoint streams a single public ZIP. It never accepts an upstream URL.
export async function githubArchive(request: Request): Promise<Response> {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return new Response(null, { status: 403 });
  const repo = parseGitHubRepo(request.headers.get(githubHeader) ?? "");
  const limit = schema.shape.archiveMB.safeParse(Number(request.headers.get(archiveLimitHeader)));
  if (!repo || !limit.success) return new Response(null, { status: 400 });

  const maxBytes = limit.data * 1e6;
  const timeout = AbortSignal.timeout(120_000);
  const signal = AbortSignal.any([request.signal, timeout]);
  try {
    const archive = request.headers.has("authorization")
      ? await privateArchive(request, repo.slug, repo.ref, signal)
      : await fetch("https://codeload.github.com/" + repo.slug + "/zip/" + (repo.ref || "HEAD"), {
          signal,
          redirect: "error",
          credentials: "omit",
          cache: "no-store",
        });
    if (
      !archive.ok ||
      !archive.body ||
      !archive.headers.get("content-type")?.startsWith("application/zip")
    ) {
      await archive.body?.cancel();
      const status =
        archive.status === 401
          ? 401
          : archive.status === 404
            ? 404
            : [403, 429].includes(archive.status)
              ? 429
              : 502;
      return new Response(null, { status });
    }
    const length = Number(archive.headers.get("content-length"));
    if (length > maxBytes) {
      await archive.body.cancel();
      return new Response(null, { status: 413 });
    }
    // Chunked responses often have no Content-Length. Send at most one byte
    // beyond the budget so the reader can distinguish oversize from EOF.
    let remaining = maxBytes + 1;
    const body = archive.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          controller.enqueue(chunk.subarray(0, remaining));
          remaining -= chunk.byteLength;
          if (remaining <= 0) controller.terminate();
        },
      }),
    );
    return new Response(body, {
      headers: {
        "Content-Type": "application/zip",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        ...(length > 0 ? { "Content-Length": String(length) } : {}),
      },
    });
  } catch {
    return new Response(null, { status: timeout.aborted ? 504 : 502 });
  }
}
