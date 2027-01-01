import { createFileRoute } from "@tanstack/react-router";
import { Insights } from "@/components/insights/Insights";
export const Route = createFileRoute("/project/$id/insights")({
  component: Insights,
  head: () => ({ meta: [{ title: "Code insights · RepoLens" }] }),
});
