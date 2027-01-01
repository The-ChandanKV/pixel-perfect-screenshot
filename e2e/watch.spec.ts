import { test, expect } from "@playwright/test";
test("watch mode refreshes files and preserves graph views and annotations", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    // Simulate an authorized directory handle without granting filesystem access to the browser.
    Object.defineProperty(window, "showDirectoryPicker", {
      value: async () => ({
        name: "folder",
        async *values() {
          const files = document.documentElement.hasAttribute("data-edited")
            ? ["a.ts", "b.ts"]
            : ["a.ts"];
          for (const name of files)
            yield {
              kind: "file",
              name,
              getFile: async () => new File(["export const a = 1;"], name, { lastModified: 10 }),
            };
        },
      }),
    });
  });
  await page.goto("/workspace");
  const press = (name: string) => page.getByRole("button", { name, exact: true }).click();
  await press("Watch folder");
  await expect(page.locator(".stats")).toContainText("Total files1");
  await page.evaluate(() => document.documentElement.setAttribute("data-edited", ""));
  await expect(page.locator(".stats")).toContainText("Total files2", { timeout: 25000 });
  await page.getByTitle("Stop monitoring this folder").click();
  await press("Dependency Graph");
  await press("Filters");
  await page.getByLabel("Search nodes").fill("a.ts");
  page.once("dialog", (dialog) => dialog.accept("Focused"));
  await press("Save view");
  await page.getByLabel("Search nodes").fill("b.ts");
  await press("Focused");
  await expect(page.getByLabel("Search nodes")).toHaveValue("a.ts");
  await page.locator(".module").filter({ hasText: "a.ts" }).first().click();
  await page.getByText("Add annotation").click();
  await page.getByLabel("File annotation").fill("Check callers");
  await press("Save note");
  await page.reload();
  await page.locator(".module").filter({ hasText: "a.ts" }).first().click();
  await page.getByText("View annotation").click();
  await expect(page.getByLabel("File annotation")).toHaveValue("Check callers");
  expect(errors).toEqual([]);
});
