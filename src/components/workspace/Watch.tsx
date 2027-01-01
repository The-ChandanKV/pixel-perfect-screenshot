import { useEffect, useState } from "react";
import { toast } from "sonner";
import { watching, readFolder } from "../../services/watch";
import { useWorkspace, saveProject, selectFile } from "../../stores/workspace";
import { runAnalysis } from "../../services/analysisService";
export function Watch({ id }: { id: string }) {
  const [active, set] = useState(() => watching.has(id)),
    [label, show] = useState("Watching");
  useEffect(() => {
    const item = watching.get(id);
    if (!item || !active) return;
    const c = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      if (c.signal.aborted || !item) return;
      try {
        const { settings } = useWorkspace.getState();
        const { stamp, ...selection } = await readFolder(item.folder, settings, c.signal);
        if (stamp !== item.stamp) {
          show("Updating");
          const next = await runAnalysis({ id, settings, selection }, c.signal);
          const { project, path, line } = useWorkspace.getState();
          if (c.signal.aborted || project?.id !== id) return;
          item.stamp = stamp;
          const saved = saveProject({
            ...project,
            ...next,
            positions: project.positions,
            bookmarks: project.bookmarks,
          });
          if (next.analysis.files.some((f) => f.path === path)) selectFile(path, line);
          await saved;
          show("Watching");
          toast.success("Folder analysis updated.");
        }
      } catch (e) {
        if (!c.signal.aborted) {
          show("Paused");
          toast.error((e as Error).message);
        }
        return;
      }
      if (!c.signal.aborted) timer = setTimeout(poll, 5000);
    }
    timer = setTimeout(poll, 5000);
    return () => {
      c.abort();
      clearTimeout(timer);
    };
  }, [id, active]);
  if (!active) return null;
  return (
    <button
      className="violet"
      onClick={() => {
        watching.delete(id);
        set(false);
      }}
      title="Stop monitoring this folder"
    >
      {label} · Stop
    </button>
  );
}
