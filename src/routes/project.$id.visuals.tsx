import { createFileRoute } from "@tanstack/react-router";
import { Visuals } from "../components/lab/Visuals";
export const Route = createFileRoute("/project/$id/visuals")({
  component: Visuals,
  head: () => ({ meta: [{ title: "Visuals · RepoLens" }] }),
});
