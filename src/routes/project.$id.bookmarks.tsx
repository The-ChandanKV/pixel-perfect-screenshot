import { createFileRoute } from "@tanstack/react-router";
import { Bookmarks } from "@/components/bookmarks/Bookmarks";
export const Route = createFileRoute("/project/$id/bookmarks")({
  component: Bookmarks,
  head: () => ({ meta: [{ title: "Bookmarks · RepoLens" }] }),
});
