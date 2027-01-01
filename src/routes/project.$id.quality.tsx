import { createFileRoute } from "@tanstack/react-router";
import { Quality } from "../components/lab/Quality";
export const Route = createFileRoute("/project/$id/quality")({
  component: Quality,
  head: () => ({ meta: [{ title: "Quality · RepoLens" }] }),
});
