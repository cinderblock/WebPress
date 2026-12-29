/** Adding pages, posts, and events. */

import type { Page } from "@playwright/test";
import { DRAFT, expect, openFile, save, test } from "./harness";

async function start(page: Page, kind: string) {
  await page.getByRole("button", { name: "+ New" }).click();
  await page.getByRole("button", { name: new RegExp(`^${kind}`) }).click();
}
const address = (page: Page) => page.locator(".wiz__url code");

test("an event, from its address to its file", async ({ page, github }) => {
  await page.goto("/");
  await start(page, "One-time event");
  await page.getByLabel("Title").fill("Summit hike");
  await page.getByLabel("Date").fill("2027-05-01");
  await page.getByLabel("Starts").fill("11:00");
  await page.getByLabel("Ends").fill("14:00");
  await page.getByLabel("Place (optional)").fill("The trailhead");
  await expect(address(page)).toHaveText("/event/2027-05-01-summit-hike");

  await expect(page.getByRole("button", { name: "Fax" })).toHaveCount(0);
  await page.getByRole("button", { name: "Social" }).click();
  await expect(page.locator(".wiz__note")).toContainText("with food");
  // Its words work too, not only the switch.
  await page.getByText("Keep off the site", { exact: true }).click();
  await expect(
    page.getByRole("switch", { name: "Keep off the site" }),
  ).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: "Create one-time event" }).click();

  const path = "content/events/2027/2027-05-01-summit-hike.md";
  await expect(page.locator(".path")).toContainText(path);
  const file = github.files(DRAFT)[path];
  expect(file).toContain("path: /event/2027-05-01-summit-hike\n");
  expect(file).toContain("The trailhead");
  expect(file).toMatch(/categories:\n\s+- Social\n/);
  expect(file).toContain("draft: true\n");
  await expect(
    page.locator("#list").getByRole("button", { name: /Summit hike/ }),
  ).toContainText("off the site");
  await expect(page.getByLabel("Place")).toHaveValue("The trailhead");
});

test("a page, under another one", async ({ page }) => {
  await page.goto("/");
  await start(page, "Page");
  await page.getByLabel("Title").fill("Boots");
  await expect(address(page)).toHaveText("/boots");

  const under = page.getByRole("button", { name: "Under" });
  await under.click();
  await page.getByRole("combobox", { name: "Filter pages" }).fill("trails");
  await expect(page.getByRole("option")).toHaveText(["/hiking/trails"]);
  await page.keyboard.press("Enter");
  await expect(under).toBeFocused();
  await expect(address(page)).toHaveText("/hiking/trails/boots");

  await under.click();
  await page.getByRole("option", { name: "Top level" }).click();
  await expect(address(page)).toHaveText("/boots");
});

test("on another branch, nothing needs keeping off the site", async ({
  page,
  github,
}) => {
  github.branches.set("spring", github.branches.get("master")!);
  await page.goto("/");
  await page.getByRole("button", { name: /^Branch/ }).click();
  await page.getByRole("option", { name: "spring" }).click();
  await start(page, "Post");
  await page.getByLabel("Title").fill("Spring plans");
  await page.getByLabel("Date").fill("2027-03-01");
  await expect(page.getByRole("switch")).toHaveCount(0);
  await page.getByRole("button", { name: "Create post" }).click();
  await expect(page.locator(".path")).toContainText("spring-plans.md");
  const files = github.files("draft/jane-d15ef5/spring");
  const path = Object.keys(files).find((p) => p.includes("spring-plans"))!;
  expect(files[path]).not.toContain("draft:");
});

test("something already there isn't replaced", async ({ page, github }) => {
  await page.goto("/");
  await start(page, "Page");
  await page.getByLabel("Title").fill("Chess");
  await page.getByRole("button", { name: "Create page" }).click();
  await expect(page.locator(".wiz").getByRole("alert")).toBeVisible();
  await expect(page.getByLabel("Title")).toHaveValue("Chess");
  expect(github.branches.has(DRAFT)).toBe(false);
});

test.describe("on a site with only pages", () => {
  test.use({
    files: {
      "webpress.editor.json": JSON.stringify({
        editable: ["content/pages/**/*.md"],
      }),
      "content/config/site.json": JSON.stringify({ name: "Jane" }),
      "content/pages/index.md":
        "---\nid: 1\nslug: index\npath: /\ntitle: Jane\ntagline: Hello.\n---\n\nHi.\n",
      "content/pages/about.md":
        "---\nid: 2\nslug: about\npath: /about\ntitle: About\n---\n\nMe.\n",
    },
  });

  test("offers only pages, and not under the home page", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "+ New" }).click();
    await expect(page.locator(".wiz__kinds b")).toHaveText(["Page"]);
    await page.getByRole("button", { name: /^Page/ }).click();
    await page.getByRole("button", { name: "Under" }).click();
    await expect(page.getByRole("option")).toHaveText(["Top level", "/about"]);
  });

  test("the home page can be edited, and keeps its address", async ({
    page,
    github,
  }) => {
    await openFile(page, "Jane");
    await expect(
      page.getByRole("button", { name: "Change address" }),
    ).toHaveCount(0);
    await page.getByLabel("Tagline").fill("Hello, you.");
    await save(page);
    const file = github.files(DRAFT)["content/pages/index.md"];
    expect(file).toContain("path: /\n");
    expect(file).toContain("tagline: 'Hello, you.'\n");
  });
});
