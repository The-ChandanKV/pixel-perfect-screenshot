import { test, expect, type Page } from "@playwright/test";
import { zipSync, strToU8 } from "fflate";
import { readFile } from "node:fs/promises";
const errors: string[] = [];
test.beforeEach(({ page, baseURL }) => {
  errors.length = 0;
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "warning" || msg.type() === "error") errors.push(msg.text());
  });
  page.on("request", (req) => {
    if (req.url().startsWith("http") && new URL(req.url()).origin !== baseURL)
      errors.push("Outside request");
  });
});
test.afterEach(() => expect(errors).toEqual([]));
function controls(page: Page) {
  return {
    nav: (name: string) => page.locator(".side").getByRole("button", { name, exact: true }).click(),
    press: (name: string) => page.getByRole("button", { name, exact: true }).click(),
  };
}
test("assistant, rules, LCOV, visualizations and HTML export", async ({ page }) => {
  const { nav, press } = controls(page);
  await page.goto("/workspace");
  await press("Explore Demo Repository");
  await nav("Assistant");
  await press("What breaks if I change it?");
  await expect(page.locator(".lab article")).toContainText("static imports");
  await press("Onboarding");
  await expect(page.locator(".lab")).toContainText("Start here");
  await nav("Quality");
  await press("Rules");
  await page.getByPlaceholder("services/ -> components/").fill("App.tsx -> pages/");
  await press("Apply rules");
  await page.getByLabel("Finding type").selectOption("Boundary");
  await expect(page.locator(".lab")).toContainText("Forbidden dependency");
  await press("Coverage");
  await page.getByLabel("Open LCOV").setInputFiles({
    name: "lcov.info",
    mimeType: "text/plain",
    buffer: Buffer.from("SF:src/App.tsx\nDA:1,1\nDA:2,0\nend_of_record"),
  });
  await expect(page.locator(".lab")).toContainText("50.0%");
  await nav("Visualizations");
  await expect(page.locator(".lab-city svg g[role=button]")).toHaveCount(37);
  await press("Heatmap");
  await expect(page.locator(".lab-tile")).toHaveCount(37);
  for (const name of ["Function calls", "Execution paths", "Workspaces"]) {
    await press(name);
    await expect(page.locator(".lab .module").first()).toBeVisible();
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await press("Code city");
  expect(
    await page.evaluate(
      () =>
        document.querySelector(".view")!.scrollWidth <=
        document.querySelector(".view")!.clientWidth + 1,
    ),
  ).toBeTruthy();
  await page.setViewportSize({ width: 1366, height: 768 });
  await nav("Reports");
  const event = page.waitForEvent("download");
  await press("Standalone HTML");
  const output = await readFile(await (await event).path(), "utf8");
  expect(output).toContain("Forbidden dependency");
  expect(output).not.toContain("Studio headphones");
});
test("private session, revision comparison, PR, contributors, timeline, refresh and saved snapshots", async ({
  page,
}) => {
  const { nav, press } = controls(page);
  const token = "test_only_example_value_321";
  const sha1 = "a".repeat(40),
    sha2 = "b".repeat(40);
  const archive = (updated: boolean) =>
    Buffer.from(
      zipSync({
        "r/main.ts": strToU8('import { pay } from "./pay";pay()'),
        "r/pay.ts": strToU8("export function pay(){return " + (updated ? 2 : 1) + "}"),
        "r/schema.sql": strToU8(
          "CREATE TABLE users(id int);CREATE TABLE orders(id int REFERENCES users(id));",
        ),
        "r/client.ts": strToU8('fetch("/list")'),
        "r/handler.ts": strToU8('app.get("/list", handler)'),
      }),
    );
  let refreshed = false;
  await page.route("**/api/github", async (route) => {
    const h = route.request().headers();
    expect(h["authorization"]).toBe("Bearer " + token);
    const repo = h["x-repolens-github"]!;
    await route.fulfill({
      contentType: "application/zip",
      body: archive(refreshed || repo.endsWith("/feature") || repo.endsWith(sha2)),
    });
  });
  await page.route("**/api/history", async (route) => {
    const key = route.request().headers()["x-repolens-action"]!;
    await route.fulfill({
      json:
        key === "commits"
          ? [sha2, sha1].map((sha) => ({
              sha,
              title: sha.slice(0, 6),
              author: "Alex",
              date: "2026-01-01",
            }))
          : key === "contributors"
            ? [{ author: "Alex", count: 2 }]
            : key === "pull/7"
              ? { title: "Improve", base: sha1, head: sha2 }
              : key === "branches"
                ? ["main", "feature"]
                : { files: ["pay.ts"] },
    });
  });
  await page.goto("/workspace");
  await press("Explore Demo Repository");
  await nav("Recent Projects");
  await page.getByRole("textbox", { name: "Import from GitHub" }).fill("org/example");
  await page.getByText("Private repository access").click();
  await page.getByLabel("GitHub read token").fill(token);
  await press("Import repository");
  await nav("Visualizations");
  for (const name of ["Database", "API flow"]) {
    await press(name);
    await expect(page.locator(".lab .module")).toHaveCount(2);
  }
  await nav("Changes");
  await press("Load branches");
  await expect(page.locator("#refs option")).toHaveCount(2);
  await page.getByLabel("Head ref").fill("feature");
  await press("Compare revisions");
  await expect(page.locator(".lab-canvas .module")).toHaveCount(2);
  await expect(page.locator(".lab")).toContainText("Affected");
  await page.getByLabel("Pull request number").fill("7");
  await press("Analyze pull request");
  await expect(page.locator(".lab")).toContainText("#7");
  await press("Activity");
  await press("Load activity");
  await expect(page.locator(".lab")).toContainText("Alex");
  await press("Map recent ownership");
  await expect(page.locator(".lab-tile")).toContainText("2 commits");
  await press("Timeline");
  await press("Build timeline");
  await press("Play timeline");
  await expect(page.getByLabel("Commit frame")).toHaveValue("1");
  await press("Pause");
  refreshed = true;
  await press("Refresh repository");
  await expect(page.locator(".lab")).toContainText("Since last refresh");
  await page.locator(".lab-switch").getByText("Compare projects").click();
  await page.locator("fieldset").getByText("Compare projects").click();
  await expect(page.locator(".lab")).toContainText("Project comparison");
  expect(
    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve) => {
        const r = indexedDB.open("RepoLens");
        r.onsuccess = () => resolve(r.result);
      });
      const entries = await new Promise<unknown>((resolve) => {
        const r = db.transaction("projects").objectStore("projects").getAll();
        r.onsuccess = () => resolve(r.result);
      });
      db.close();
      return JSON.stringify(entries);
    }),
  ).not.toContain(token);
  await page.reload();
  await expect(page.locator(".lab")).not.toContainText("Token active");
});
