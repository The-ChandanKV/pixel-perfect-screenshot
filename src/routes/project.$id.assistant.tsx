import { createFileRoute } from "@tanstack/react-router";
import { Assistant } from "../components/lab/Assistant";
export const Route = createFileRoute("/project/$id/assistant")({
  component: Assistant,
  head: () => ({ meta: [{ title: "Assistant · RepoLens" }] }),
});
