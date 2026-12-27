/** Finding things: the list of files, links into the editor, and the layout. */

import { expect, pageFile, SITE, test } from "./harness";

test("files are arranged the way the site's menu is", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("header .brand")).toHaveText("Our Club");
  await expect(page.locator("#list summary")).toHaveText([
    "Main pages1",
    "Groups2",
    "Other pages1",
    "Repeating events1",
    "Events, 20261",
    "Site settings3",
  ]);
  await expect(page.locator(".grp--nav .entry")).toHaveText([
    "Hiking/hiking",
    "Chess/chess",
  ]);
});

test("search looks at titles and addresses, in every group", async ({
  page,
}) => {
  await page.goto("/");
  const entries = page.locator("#list .entry");
  const search = page.getByLabel("Search the site");
  await search.fill("about us");
  await expect(entries).toHaveText(["About us/about"]);
  await search.fill("/hiking/");
  await expect(entries).toHaveText(["Trails/hiking/trails"]);
  await expect(entries).toBeVisible();
});

test("sorting", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".grp--nav .entry").first()).toContainText(
    "Hiking",
  );
  await page.getByRole("button", { name: "A–Z" }).click();
  await expect(page.locator(".grp--nav .entry").first()).toContainText("Chess");
});

test("a link can open a file by its path", async ({ page }) => {
  await page.goto("/?path=content/events/potluck.md");
  await expect(page.locator(".path")).toContainText(
    "content/events/potluck.md",
  );
});

test.describe("a link from a page on the site", () => {
  test.use({
    files: {
      ...SITE,
      "content/pages/odd-name.md": pageFile("/launch", "Launch"),
    },
  });

  test("opens that page's file, whatever it's called", async ({ page }) => {
    await page.goto("/?url=/hiking/trails/");
    await expect(page.locator(".path")).toContainText("hiking/trails.md");
    await page.goto("/?url=/launch");
    await expect(page.locator(".path")).toContainText("odd-name.md");
  });

  test("says so if there's nothing there", async ({ page }) => {
    await page.goto("/?url=/calendar");
    await expect(page.locator(".msg.err")).toContainText(
      "There is nothing to edit at /calendar.",
    );
  });
});

test.describe("with more than fits on the screen", () => {
  const files: Record<string, string> = {
    ...SITE,
    "content/pages/about.md": pageFile(
      "/about",
      "About us",
      "A paragraph of a very long page.\n\n".repeat(200),
    ),
  };
  const names = Array.from({ length: 120 }, (_, i) => `page-${i}`);
  for (const name of names)
    files[`content/pages/${name}.md`] = pageFile(`/${name}`, name);
  files["content/config/navigation.json"] = JSON.stringify([
    { label: "About", to: "/about" },
    ...names.map((name) => ({ label: name, to: `/${name}` })),
  ]);
  test.use({ files, viewport: { width: 1280, height: 700 } });

  test("the list and the page scroll separately", async ({ page }) => {
    await page.goto("/?path=content/pages/about.md");
    await expect(page.locator(".ProseMirror p")).toHaveCount(200);
    const list = page.locator("#list");
    await list.evaluate((el) => el.scrollBy(0, 400));
    expect(await list.evaluate((el) => el.scrollTop)).toBe(400);
    const document = await page.evaluate(() => {
      const { scrollHeight, clientHeight } = window.document.documentElement;
      return scrollHeight - clientHeight;
    });
    expect(document).toBeLessThanOrEqual(1);
  });
});

test("on a phone, the list and the open file both fit", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?path=content/events/potluck.md");
  await expect(page.locator(".rec")).toBeVisible();
  const width = await page.evaluate(
    () => window.document.documentElement.scrollWidth,
  );
  expect(width).toBe(390);
  expect(
    (await page.locator("#ed .title").boundingBox())!.width,
  ).toBeGreaterThan(300);
});

test("the editor links to its source", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Source code" })).toHaveAttribute(
    "href",
    /^https:\/\/github\.com\//,
  );
});
