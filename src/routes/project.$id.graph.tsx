import { createFileRoute } from "@tanstack/react-router";
import { Graph } from "@/components/graph/Graph";
export const Route = createFileRoute("/project/$id/graph")({
  component: Graph,
  head: () => ({ meta: [{ title: "Dependency graph · RepoLens" }] }),
});
