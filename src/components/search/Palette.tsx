import { useState, useMemo } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  Command,
  CommandItem,
  CommandInput,
  CommandList,
  CommandGroup,
  CommandEmpty,
} from "../ui/command";
import { Dialog, DialogContent, DialogTitle } from "../ui/dialog";
import { update, useWorkspace, toggleTheme } from "@/stores/workspace";
import { useDebounced, useProjectNav } from "@/hooks/useProjectNav";
import { search } from "@/services/searchService";
import { Result } from "./Result";
export default function Palette() {
  const navigate = useNavigate(),
    go = useProjectNav(),
    p = useWorkspace((s) => s.project);
  const [input, set] = useState(""),
    q = useDebounced(input);
  const hits = useMemo(() => (p ? search(p, q, 60) : []), [q, p]);
  const actions: Record<string, () => unknown> = {
    "Open project": () => navigate({ to: "/workspace" }),
    "Toggle theme": toggleTheme,
    Settings: () => navigate({ to: "/settings" }),
    ...(p && {
      "Compare branches and projects": () => go("changes"),
      "Quality and technical debt": () => go("quality"),
      "City, heatmap and call graphs": () => go("visuals"),
      "Repository assistant": () => go("assistant"),
      "Open graph": () => go("graph"),
      "Open architecture": () => go("architecture"),
      "Open code explorer": () => go("code"),
      "Analyse impact": () => go("impact"),
      "Toggle sidebar": () => update((s) => ({ collapsed: !s.collapsed })),
      "Export reports": () => go("reports"),
    }),
  };
  const close = () => update({ palette: false });
  return (
    <Dialog open onOpenChange={close}>
      <DialogContent className="p-0 gap-0" aria-describedby={undefined}>
        <DialogTitle className="sr-only">Command palette</DialogTitle>
        <Command shouldFilter={false} loop>
          <CommandInput
            autoFocus
            placeholder="Search files, symbols, source or commands…"
            value={input}
            onValueChange={set}
          />
          <CommandList>
            <CommandEmpty>No matches</CommandEmpty>
            <CommandGroup heading="Commands">
              {Object.entries(actions)
                .filter(([name]) => name.toLowerCase().includes(q.toLowerCase()))
                .map(([name, run]) => (
                  <CommandItem
                    key={name}
                    onSelect={() => {
                      close();
                      run();
                    }}
                  >
                    {name}
                  </CommandItem>
                ))}
            </CommandGroup>
            {!!hits.length && (
              <CommandGroup heading="Repository">
                {hits.map((m, i) => (
                  <CommandItem
                    key={i}
                    value={"hit-" + i}
                    onSelect={() => go("code", m.path, m.line)}
                  >
                    <Result match={m} q={q} />
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
