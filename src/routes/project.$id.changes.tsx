import { createFileRoute } from "@tanstack/react-router";
import { Changes } from "../components/lab/Changes";
export const Route = createFileRoute("/project/$id/changes")({
  component: Changes,
  head: () => ({ meta: [{ title: "Changes · RepoLens" }] }),
});
