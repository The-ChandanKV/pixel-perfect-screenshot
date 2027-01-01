import { createFileRoute } from "@tanstack/react-router";
import { Explorer } from "@/components/code/Explorer";
export const Route = createFileRoute("/project/$id/code")({
  component: Explorer,
  head: () => ({ meta: [{ title: "Code explorer · RepoLens" }] }),
});
