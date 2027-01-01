import { createFileRoute } from "@tanstack/react-router";
import { Shell } from "@/components/layout/Shell";
export const Route = createFileRoute("/project/$id")({ component: Project });
function Project() {
  const { id } = Route.useParams();
  return <Shell key={id} id={id} />;
}
