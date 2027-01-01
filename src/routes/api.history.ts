import { createFileRoute } from "@tanstack/react-router";
import { githubActivity } from "@/services/githubApi.server";
export const Route = createFileRoute("/api/history")({
  server: { handlers: { POST: ({ request }) => githubActivity(request) } },
});
