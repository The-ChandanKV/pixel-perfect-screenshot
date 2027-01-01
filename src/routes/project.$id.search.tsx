import { createFileRoute } from "@tanstack/react-router";
import { SearchPage } from "@/components/search/SearchPage";
export const Route = createFileRoute("/project/$id/search")({
  component: SearchPage,
  head: () => ({ meta: [{ title: "Search · RepoLens" }] }),
});
