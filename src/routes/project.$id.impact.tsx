import { createFileRoute } from "@tanstack/react-router";
import { Impact } from "@/components/impact/Impact";
export const Route = createFileRoute("/project/$id/impact")({
  component: Impact,
  head: () => ({ meta: [{ title: "Impact analysis · RepoLens" }] }),
});
