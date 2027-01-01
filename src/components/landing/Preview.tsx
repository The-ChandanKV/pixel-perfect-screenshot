import { useMemo, useState } from "react";
import { GitBranch, Workflow } from "lucide-react";
import type { RepositoryAnalysis } from "@/types/repository";
import { fileGraph, subset } from "@/services/graphService";
import { Canvas } from "../graph/Canvas";
import { useIsMobile } from "@/hooks/use-mobile";

// Use a curated layout for a small, connected slice of the actual storefront.
const layout: Record<string, [number, number, string]> = {
  "App.tsx": [0, 156, "#a882ff"],
  "CatalogPage.tsx": [282, 42, "#21cdf6"],
  "Navbar.tsx": [282, 163, "#a882ff"],
  "CartPage.tsx": [282, 287, "#f09253"],
  "useProducts.ts": [570, 0, "#599fff"],
  "ProductGrid.tsx": [570, 83, "#28d6c1"],
  "useCart.ts": [570, 166, "#599fff"],
  "CartSummary.tsx": [570, 249, "#efa348"],
  "CheckoutForm.tsx": [570, 332, "#ef7399"],
  "productService.ts": [854, 0, "#559cff"],
  "ProductCard.tsx": [854, 83, "#27d6bb"],
  "cartService.ts": [854, 166, "#2dd4bf"],
  "currency.ts": [854, 249, "#efa348"],
  "orderService.ts": [854, 332, "#ef7399"],
};
export default function Preview({ a, launch }: { a: RepositoryAnalysis; launch: () => void }) {
  const [active, select] = useState("src/App.tsx");
  const narrow = useIsMobile();
  const diagram = useMemo(() => {
    const g = fileGraph(a);
    return subset(
      g,
      g.items.flatMap((item) => {
        const pos = layout[item.label];
        if (narrow && pos && pos[0] > 282) return [];
        if (narrow && pos) return [{ ...item, x: pos[0] * 0.88, y: pos[1] - 42, color: pos[2] }];
        return pos ? [{ ...item, x: pos[0], y: pos[1], color: pos[2] }] : [];
      }),
    );
  }, [a, narrow]);
  return (
    <>
      <div className="previewbar">
        <GitBranch />
        <span>{a.name}</span>
        <span className="slash">/</span>
        <Workflow />
        <span>Dependency Graph</span>
        <small>
          <i />
          Live
        </small>
      </div>
      <Canvas diagram={diagram} compact preview active={active} select={select} open={launch} />
    </>
  );
}
