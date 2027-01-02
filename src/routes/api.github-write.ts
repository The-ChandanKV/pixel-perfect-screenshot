import { createFileRoute } from "@tanstack/react-router";
import { githubWrite } from "@/services/githubWrite.server";
export const Route = createFileRoute("/api/github-write")({
  server: { handlers: { POST: ({ request }) => githubWrite(request) } },
});
