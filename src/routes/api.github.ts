import { createFileRoute } from "@tanstack/react-router";
import { githubArchive } from "@/services/githubArchive.server";

export const Route = createFileRoute("/api/github")({
  server: {
    handlers: {
      POST: ({ request }) => githubArchive(request),
    },
  },
});
