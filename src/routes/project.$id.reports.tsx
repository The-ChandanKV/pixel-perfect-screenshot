import { createFileRoute } from "@tanstack/react-router";
import { Reports } from "@/components/reports/Reports";
export const Route = createFileRoute("/project/$id/reports")({
  component: Reports,
  head: () => ({ meta: [{ title: "Reports · RepoLens" }] }),
});
