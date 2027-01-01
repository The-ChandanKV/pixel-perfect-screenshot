import { test, expect, type Page } from "@playwright/test";
import { zipSync, strToU8 } from "fflate";
import { mkdir, writeFile, readFile } from "node:fs/promises";

const button = (p: Page, name: string) => p.getByRole("button", { name, exact: true });
const nav = (p: Page, name: string) =>
  p.locator(".side").getByRole("button", { name, exact: true }).click();
const errors: string[] = [];
test.beforeEach(async ({ page, baseURL }) => {
  page.setDefaultTimeout(15000);
  errors.length = 0;
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (msg) => {
    if (msg.type() === "error" || msg.type() === "warning") errors.push(msg.text());
  });
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (
      (/^https?:$/.test(url.protocol) && url.origin !== baseURL) ||
      /private-source-marker|private-query|secretPath/i.test(
        decodeURIComponent(url.href) + (request.postData() ?? ""),
      )
    )
      errors.push("Unexpected network request: " + url.origin);
  });
});
test.afterEach(() => expect(errors).toEqual([]));

test("GitHub import validates links, cancels downloads and analyzes a branch", async ({ page }) => {
  const zip = zipSync({
    "demo-feature-test/a.ts": strToU8("import './b'"),
    "demo-feature-test/b.ts": strToU8("export const b = 1"),
  });
  const identifiers: string[] = [];
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/github", async (route) => {
    const request = route.request();
    identifiers.push(request.headers()["x-repolens-github"] ?? "");
    expect(request.method()).toBe("POST");
    expect(request.postData()).toBeNull();
    if (identifiers.length === 1) await pending;
    await route.fulfill({ contentType: "application/zip", body: Buffer.from(zip) });
  });
  await page.goto("/workspace");
  const input = page.getByRole("textbox", { name: "Import from GitHub" });
  await input.fill("https://example.com/octocat/demo");
  await input.press("Enter");
  await expect(page.getByRole("alert")).toContainText("owner/repository");
  expect(identifiers).toEqual([]);

  await input.fill("octocat/demo");
  await button(page, "Import repository").click();
  await expect.poll(() => identifiers).toEqual(["octocat/demo"]);
  await expect(page.getByText("Downloading from GitHub")).toBeVisible();
  await button(page, "Cancel").click();
  release();
  await expect(input).toHaveValue("octocat/demo");
  await expect(page.locator(".listrow")).toHaveCount(0);

  await input.fill("https://github.com/octocat/demo/tree/feature/test?ref=private-query#readme");
  await input.press("Enter");
  await expect(page.locator(".stats")).toContainText("Total files2");
  await expect(page.locator(".stats")).toContainText("Internal dependencies1");
  await expect(page.locator("main")).toContainText("octocat/demo @ feature/test");
  expect(identifiers).toEqual(["octocat/demo", "octocat/demo/tree/feature/test"]);
  await nav(page, "Code Explorer");
  await expect(page.locator(".cm-content")).toContainText("import './b'");
});

test("interactive graph, code, impact, palette, architecture and downloads", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".module").first()).toBeVisible();
  await button(page, "Explore Live Demo").click();
  await expect(page.locator(".stats")).toContainText("40");
  await nav(page, "Dependency Graph");
  const node = page.locator(".module").filter({ hasText: "App.tsx" }).first();
  await expect(node).toBeVisible();
  const main = page.locator(".module").filter({ hasText: "main.tsx" }).first();
  const position = async () => {
    const a = await node.boundingBox(),
      b = await main.boundingBox();
    return { x: (a?.x ?? 0) - (b?.x ?? 0), y: (a?.y ?? 0) - (b?.y ?? 0) };
  };
  await expect.poll(async () => (await position()).x).toBeGreaterThan(0);
  await page.getByTitle("Switch layout").click();
  await expect.poll(async () => (await position()).y).toBeGreaterThan(80);
  await page.getByTitle("Switch layout").click();
  await expect.poll(async () => (await position()).x).toBeGreaterThan(140);
  await page.getByTitle("Fit to screen").click();
  await page.waitForTimeout(300);
  await node.click();
  await expect(page.locator(".inspect")).toContainText("src/App.tsx");
  await expect(page.locator(".inspect")).toContainText("CatalogPage");
  await page.getByTitle("Bookmark", { exact: true }).click();
  await page.getByTitle("Save layout").click();
  const png = page.waitForEvent("download", { timeout: 45000 });
  await page.getByTitle("Download PNG").click();
  const file = await png;
  expect(file.suggestedFilename()).toBe("dependencies.png");
  const image = await readFile(await file.path());
  expect(image.length).toBeGreaterThan(5000);
  expect(image.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  await node.dblclick();
  await expect(page.locator(".cm-content")).toContainText("export default function App");
  await page
    .locator(".inspect section")
    .getByRole("button", { name: /function App/ })
    .click();
  await expect(page.locator(".toolbar")).toContainText("L5");
  await nav(page, "Impact Analysis");
  await page.getByLabel("Change file").selectOption("src/components/Navbar.tsx");
  await expect(page.locator(".stats")).toContainText("Affected2");
  await page.getByText("Distance 2", { exact: false }).click();
  await expect(page.locator(".notice")).toContainText("src/main.tsx");
  await page.keyboard.press("Control+k");
  await page.getByPlaceholder("Search files, symbols, source or commands…").fill("placeOrder");
  await page.getByRole("option").filter({ hasText: "function" }).first().click();
  await expect(page.locator(".toolbar")).toContainText("orderService.ts");
  await expect(page.locator(".toolbar")).toContainText("L4");
  await nav(page, "Architecture");
  await page.getByLabel("Architecture grouping").selectOption("layer");
  await page.locator(".module").filter({ hasText: "Services" }).click();
  await button(page, "Expand module").click();
  await expect(page.getByText("Collapse Services", { exact: false })).toBeVisible();
  await nav(page, "Code Insights");
  await page.getByLabel("Category").selectOption("circular");
  await expect(page.locator("article")).toHaveCount(2);
  await nav(page, "Bookmarks");
  await expect(page.locator(".view")).toContainText("src/App.tsx");
  await nav(page, "Reports");
  for (const [name, extension] of [
    ["Markdown", ".md"],
    ["Analysis JSON", ".json"],
    ["Dependency CSV", ".csv"],
    ["Architecture SVG", ".svg"],
    ["Mermaid", ".mmd"],
  ] as const) {
    const event = page.waitForEvent("download");
    await button(page, name).click();
    const download = await event;
    expect(download.suggestedFilename()).toContain(extension);
    const contents = await readFile(await download.path(), "utf8");
    expect(contents.length).toBeGreaterThan(100);
    expect(contents).not.toContain("Studio headphones");
  }
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".report")).toBeVisible();
});

test("real folder and ZIP, worker, metadata refresh, privacy, opt-in and deletion", async ({
  page,
}, info) => {
  const folder = info.outputPath("folder-project");
  await mkdir(folder, { recursive: true });
  await writeFile(
    folder + "/secretPath.ts",
    "export const privateString = 'private-source-marker'; fetch('https://invalid.invalid/')",
  );
  await writeFile(folder + "/.env", "PRIVATE=1");
  await page.goto("/workspace");
  await expect(button(page, "Select Project Folder")).toBeVisible();
  const chooser = page.waitForEvent("filechooser");
  await button(page, "Select Project Folder").click();
  await (await chooser).setFiles(folder);
  await expect(page.locator(".stats").first()).toContainText("Total files1");
  await nav(page, "Search");
  await page.getByPlaceholder("Search repository…").fill("private-query");
  await expect(page.locator(".page")).toContainText("0 results");
  await page.getByPlaceholder("Search repository…").fill("private-source-marker");
  await page.locator(".result").first().click();
  await expect(page.locator(".cm-content")).toContainText("private-source-marker");
  await page.reload();
  await expect(page.getByText("Re-import repository")).toBeVisible();
  await nav(page, "Settings");
  await page.getByLabel("Remember source files").check();
  await page.getByLabel("Large file threshold").fill("1");
  await page.getByRole("combobox", { name: "Theme", exact: true }).selectOption("light");
  await expect(page.locator("html")).toHaveClass("light");
  await page.getByText("Workspace", { exact: true }).click();
  const zip = zipSync({
    "test/a.ts": strToU8("import './b'"),
    "test/b.ts": strToU8("export const b='private-source-marker'"),
    "test/node_modules/c.ts": strToU8("ignored"),
  });
  await page
    .getByLabel("ZIP archive")
    .setInputFiles({ name: "archive.zip", mimeType: "application/zip", buffer: Buffer.from(zip) });
  await expect(page.locator(".stats")).toContainText("Total files2");
  await expect(page.locator(".stats")).toContainText("Internal dependencies1");
  await nav(page, "Code Insights");
  await expect(page.getByText("Large file", { exact: true })).toHaveCount(2);
  await nav(page, "Code Explorer");
  await page.reload();
  await expect(page.locator(".cm-content")).toContainText("import './b'");
  await nav(page, "Recent Projects");
  page.on("dialog", (d) => d.accept());
  await page.getByTitle("Delete project").first().click();
  await expect(page.getByTitle("Delete project")).toHaveCount(1);
  await page.reload();
  await expect(page.getByTitle("Delete project")).toHaveCount(1);
});
test("bad ZIP recovers and a running job can be cancelled", async ({ page }) => {
  await page.goto("/workspace");
  await expect(button(page, "Upload ZIP")).toBeVisible();
  const zip = page.getByLabel("ZIP archive");
  await zip.setInputFiles({
    name: "bad.zip",
    mimeType: "application/zip",
    buffer: Buffer.from(zipSync({ "../bad.ts": strToU8("bad") })),
  });
  await expect(page.locator(".notice")).toContainText("Unsafe");
  await zip.setInputFiles({
    name: "many.zip",
    mimeType: "application/zip",
    buffer: Buffer.from(
      zipSync(
        Object.fromEntries(
          Array.from({ length: 5000 }, (_, i) => [i + ".ts", strToU8("export function a(){}")]),
        ),
      ),
    ),
  });
  await button(page, "Cancel").click();
  await expect(button(page, "Upload ZIP")).toBeVisible();
  await expect(page.getByText("Recent projects", { exact: true })).toBeVisible();
});
for (const [width, height] of [
  [1920, 1080],
  [1440, 900],
  [1366, 768],
  [768, 1024],
  [390, 844],
] as const) {
  test("responsive demo " + width, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    const capture = async (name: string) => {
      await page.waitForTimeout(400);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
      await page.screenshot({ path: info.outputPath(name + ".png") });
    };
    await page.goto("/");
    await expect(page.locator(".module").first()).toBeVisible();
    await capture("home");
    await page.getByLabel("Toggle theme").click();
    await expect(page.locator("html")).toHaveClass("light");
    await capture("light");
    await button(page, "Explore Live Demo").click();
    await expect(page.locator(".stats")).toBeVisible();
    await expect(page.locator(".module").first()).toBeVisible();
    await capture("dashboard");
    if (width < 821) await page.getByTitle("Open navigation").click();
    await page.locator(".side:visible").first().getByText("Dependency Graph").click();
    await expect(page.locator(".module").first()).toBeVisible();
    await capture("graph");
    await page.getByTitle("Inspector", { exact: true }).click();
    await expect(page.locator(".inspect")).toBeVisible();
    await capture("inspector");
    await page.locator(".inspect").getByText("View source").click();
    await expect(page.locator(".cm-content")).toBeVisible();
    await capture("source");
  });
}
