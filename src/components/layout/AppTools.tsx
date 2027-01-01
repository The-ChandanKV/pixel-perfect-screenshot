import { useEffect, lazy, Suspense } from "react";
import { Toaster } from "sonner";
import { initialize, update, useWorkspace } from "@/stores/workspace";
const Palette = lazy(() => import("../search/Palette"));
export function AppTools() {
  const { theme, reduced } = useWorkspace((s) => s.settings);
  const palette = useWorkspace((s) => s.palette);
  useEffect(() => {
    void initialize();
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        update((s) => ({ palette: !s.palette }));
      }
      if (e.key === "Escape") update({ mobile: false });
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: light)");
    function apply() {
      document.documentElement.className =
        (theme === "system" ? (media.matches ? "light" : "dark") : theme) +
        (reduced ? " reduced" : "");
    }
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme, reduced]);
  return (
    <>
      <Toaster theme={theme} closeButton />
      {palette && (
        <Suspense fallback={null}>
          <Palette />
        </Suspense>
      )}
    </>
  );
}
