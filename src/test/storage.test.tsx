import "fake-indexeddb/auto";
import { it, expect, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { Theme } from "@/components/common/Common";
import {
  db,
  readProject,
  writeProject,
  clearStorage,
  preferences,
} from "@/services/storageService";
import { defaults } from "@/types/settings";
import { analyzeRepository } from "@/engine/analyze";
import { removeProject, useWorkspace } from "@/stores/workspace";
afterEach(async () => {
  await clearStorage();
});
it("persists metadata only by default and deletes by id", async () => {
  const files = [{ path: "a.ts", content: "export const x=42" }];
  const a = await analyzeRepository(files, "repo", "id");
  const p = {
    id: a.id,
    name: a.name,
    analyzedAt: a.analyzedAt,
    analysis: a,
    sourceFiles: files,
    bookmarks: ["a.ts"],
    positions: { "a.ts": { x: 12, y: 3 } },
  };
  await writeProject(p, { ...defaults, save: false });
  expect(await readProject("id")).toBeUndefined();
  await writeProject(p, defaults);
  expect((await readProject("id"))?.sourceFiles).toBeUndefined();
  expect((await readProject("id"))?.bookmarks).toEqual(["a.ts"]);
  await writeProject(p, { ...defaults, remember: true });
  expect((await readProject("id"))?.sourceFiles).toEqual(files);
  await removeProject("id");
  expect(await db.projects.count()).toBe(0);
});
it("changes the theme through an accessible control", async () => {
  render(<Theme />);
  fireEvent.click(screen.getByRole("button", { name: "Toggle theme" }));
  expect(useWorkspace.getState().settings.theme).toBe("light");
  expect((await preferences()).theme).toBe("light");
});
it("recovers from invalid settings and rejects damaged records", async () => {
  await db.preferences.put({ ...defaults, font: -20 }, "settings");
  expect(await preferences()).toEqual(defaults);
  await db.table("projects").put({ id: "missing" });
  await expect(readProject("missing")).rejects.toThrow(/Invalid/);
});
