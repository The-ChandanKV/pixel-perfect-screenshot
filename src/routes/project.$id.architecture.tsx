import { createFileRoute } from "@tanstack/react-router";
import { Architecture } from "@/components/architecture/Architecture";
export const Route = createFileRoute("/project/$id/architecture")({
  component: Architecture,
  head: () => ({ meta: [{ title: "Architecture · RepoLens" }] }),
});
