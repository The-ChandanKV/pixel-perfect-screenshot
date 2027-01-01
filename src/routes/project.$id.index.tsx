import { createFileRoute } from "@tanstack/react-router";
import { Dashboard } from "@/components/dashboard/Dashboard";
export const Route = createFileRoute("/project/$id/")({
  component: Dashboard,
  head: () => ({ meta: [{ title: "Overview · RepoLens" }] }),
});
