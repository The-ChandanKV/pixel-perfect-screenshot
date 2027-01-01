import { afterEach, describe, expect, it, vi } from "vitest";
import { archiveLimitHeader, githubHeader, limitMessage, parseGitHubRepo } from "@/services/github";
import { githubArchive } from "@/services/githubArchive.server";
import { downloadGitHub } from "@/services/githubDownload";

afterEach(() => vi.unstubAllGlobals());

const request = (id: string, limit = "1", site = "same-origin") =>
  new Request("http://localhost/api/github", {
    method: "POST",
    headers: { [githubHeader]: id, [archiveLimitHeader]: limit, "sec-fetch-site": site },
  });
const zipHeaders = { "Content-Type": "application/zip" };
const download = () =>
  downloadGitHub({ slug: "owner/project", ref: "" }, 1, new AbortController().signal, vi.fn());

describe("GitHub repository input", () => {
  it("normalizes repository URLs, clone links and named branches", () => {
    for (const id of [
      "owner/project",
      "https://github.com/owner/project/?tab=readme#about",
      "git@github.com:owner/project.git",
    ]) {
      expect(parseGitHubRepo(id)).toEqual({ slug: "owner/project", ref: "" });
    }
    expect(parseGitHubRepo("github.com/owner/project/tree/feature/v2.0")).toEqual({
      slug: "owner/project",
      ref: "feature/v2.0",
    });
  });

  it("rejects other hosts, credentials, invalid paths and file links", () => {
    for (const id of [
      "https://github.com.example.org/org/repo",
      "https://user:token@github.com/org/repo",
      "owner",
      "owner/..",
      "org/repo/tree/../private",
      "org/repo/tree/%2f",
      "org/repo/blob/main/file.ts",
    ]) {
      expect(parseGitHubRepo(id)).toBeUndefined();
    }
  });
});

describe("public GitHub archive relay", () => {
  it("validates the origin, identifier and archive budget before contacting GitHub", async () => {
    const upstream = vi.fn();
    vi.stubGlobal("fetch", upstream);
    expect((await githubArchive(request("org/repo", "1", "cross-site"))).status).toBe(403);
    expect((await githubArchive(request("https://example.com/org/repo"))).status).toBe(400);
    expect((await githubArchive(request("org/repo", "1001"))).status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("only requests public ZIPs from the fixed host and strips query strings", async () => {
    const upstream = vi.fn(async () => new Response("test-zip", { headers: zipHeaders }));
    vi.stubGlobal("fetch", upstream);
    for (const [id, ref] of [
      ["org/repo", "HEAD"],
      ["org/repo/tree/feat/ui?token=ignore", "feat/ui"],
    ] as const) {
      const response = await githubArchive(request(id));
      expect(upstream).toHaveBeenLastCalledWith("https://codeload.github.com/org/repo/zip/" + ref, {
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
        signal: expect.anything(),
      });
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.text()).toBe("test-zip");
    }
  });

  it("rejects oversized ZIPs with or without a declared size", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response("test", { headers: { ...zipHeaders, "Content-Length": "1000001" } }),
        )
        .mockResolvedValueOnce(new Response(new Uint8Array(1_100_000), { headers: zipHeaders })),
    );
    expect((await githubArchive(request("org/repo"))).status).toBe(413);
    const streamed = await githubArchive(request("org/repo"));
    expect((await streamed.clone().arrayBuffer()).byteLength).toBe(1_000_001);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(streamed));
    await expect(download()).rejects.toThrow(limitMessage);
  });

  it.each([
    [404, 404, "private projects"],
    [403, 429, "limiting downloads"],
    [200, 502, "connection"],
  ] as const)(
    "handles upstream status %i without exposing upstream error pages",
    async (status, expected, message) => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(new Response("HTML error page", { status })),
      );
      const response = await githubArchive(request("org/repo"));
      expect(response.status).toBe(expected);
      expect(response.body).toBeNull();
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));
      await expect(download()).rejects.toThrow(message);
    },
  );
});
