import type { GitHubRepo } from "./github";
const access = new Map<string, string>();
export const canAuthenticate = () =>
  typeof location !== "undefined" &&
  ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
export function setAccess(slug: string, token: string) {
  if (!token.trim()) {
    access.delete(slug);
    return;
  }
  if (!canAuthenticate() || !/^[\w-]{16,255}$/.test(token.trim()))
    throw new Error("Use a read-only GitHub token on the local server.");
  access.set(slug, token.trim());
}
export function forgetAccess() {
  access.clear();
}
export function hasAccess(slug: string) {
  return access.has(slug);
}
export function authHeaders(repo: GitHubRepo): Record<string, string> {
  const token = access.get(repo.slug);
  if (token && canAuthenticate()) return { Authorization: "Bearer " + token };
  return {};
}
