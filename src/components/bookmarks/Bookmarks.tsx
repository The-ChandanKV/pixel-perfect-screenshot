import { useProject } from "@/stores/workspace";
import { FileLink, Star, Title } from "../common/Common";
export function Bookmarks() {
  const p = useProject();
  return (
    <div className="page">
      <Title title="Bookmarks" description="Files saved for quick access." />
      {p.bookmarks.length ? (
        p.bookmarks.map((path) => (
          <div className="listrow" key={path}>
            <FileLink path={path} />
            <Star path={path} />
          </div>
        ))
      ) : (
        <p>Bookmark a file in the graph or code explorer to see it here.</p>
      )}
    </div>
  );
}
