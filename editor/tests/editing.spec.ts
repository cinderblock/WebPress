/** Opening, changing, and saving things. */

import {
  DRAFT,
  expect,
  openFile,
  pageFile,
  save,
  SITE,
  test,
  type,
} from "./harness";

const ABOUT = "content/pages/about.md";
const SETTINGS = "content/config/site.json";

test("a saved page is in your draft, with a preview", async ({
  page,
  github,
}) => {
  await openFile(page, "About us");
  await type(page, "Welcome. ");
  await save(page);

  expect(github.files(DRAFT)[ABOUT]).toBe(
    pageFile("/about", "About us", "Welcome. Hello."),
  );
  expect(github.files("master")).toEqual(SITE);
  const bar = page.locator(".draftbar");
  await expect(bar).toContainText("Your draft changes 1 file.");
  await expect(bar.getByRole("link", { name: "Preview" })).toHaveAttribute(
    "href",
    "https://draft-jane-d15ef5-master-club.account.workers.dev/",
  );
  await expect(
    page.locator("#list").getByRole("button", { name: "In your draft: About" }),
  ).toBeVisible();

  // And again, from the version it just saved.
  await type(page, "Again. ");
  await save(page);
  expect(github.files(DRAFT)[ABOUT]).toContain("Again. Welcome. Hello.");
});

test.describe("text that rich text would write differently", () => {
  const body =
    "* one\n* two\n\nSee https://club.example/a_b and __this__.\n\n***";
  test.use({
    files: { ...SITE, [ABOUT]: pageFile("/about", "About us", body) },
  });

  test("is left alone when only the title changes", async ({
    page,
    github,
  }) => {
    await openFile(page, "About us");
    await page.getByLabel("Title", { exact: true }).fill("Who we are");
    await save(page);
    expect(github.files(DRAFT)[ABOUT]).toBe(
      pageFile("/about", "Who we are", body),
    );
  });

  test("keeps its links when it's edited", async ({ page, github }) => {
    await openFile(page, "About us");
    await page.locator(".ProseMirror p", { hasText: "See" }).click();
    await page.keyboard.press("End");
    await page.keyboard.type(" Yes.");
    await save(page);
    expect(github.files(DRAFT)[ABOUT]).toContain(
      "See https://club.example/a_b and",
    );
  });
});

test("switching between rich text and Markdown keeps your edits", async ({
  page,
  github,
}) => {
  await openFile(page, "About us");
  await type(page, "Rich. ");
  await page.getByRole("button", { name: "Markdown" }).click();
  const text = page.locator(".raw .view-lines");
  await expect(text).toContainText("Rich.", { timeout: 30_000 });
  await text.click();
  await page.keyboard.press("ControlOrMeta+Home");
  await page.keyboard.type("Plain. ");
  await page.getByRole("button", { name: "Rich text" }).click();
  await expect(page.locator(".ProseMirror")).toContainText("Plain. Rich.");
  await save(page);
  expect(github.files(DRAFT)[ABOUT]).toContain("Plain. Rich. Hello.");
});

test("settings are only ever text, and are saved as typed", async ({
  page,
  github,
}) => {
  await page.goto(`/?path=${SETTINGS}`);
  await expect(page.locator(".confignote")).toBeVisible();
  await expect(page.getByRole("button", { name: "Rich text" })).toHaveCount(0);
  await expect(page.locator("input.title")).toHaveCount(0);

  const text = page.locator(".raw .view-lines");
  await expect(text).toContainText("Our Club", { timeout: 30_000 });
  await text.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("oops");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.locator(".msg.err")).toContainText("JSON");
  expect(github.branches.has(DRAFT)).toBe(false);

  await text.click();
  await page.keyboard.press("ControlOrMeta+End");
  for (let i = 0; i < 4; i++) await page.keyboard.press("Backspace");
  await save(page);
  expect(github.files(DRAFT)[SETTINGS]).toBe(SITE[SETTINGS]);
});

test("details: only what changes is rewritten", async ({ page, github }) => {
  await openFile(page, "Tour");
  await page.getByLabel("Ends", { exact: true }).fill("2026-08-09T12:30");
  await save(page);
  const path = "content/events/2026/2026-08-09-tour.md";
  expect(github.files(DRAFT)[path]).toBe(
    SITE[path].replace(
      "end: '2026-08-09 11:00:00'",
      "end: '2026-08-09 12:30:00'",
    ),
  );
});

test.describe("unsaved changes", () => {
  test.beforeEach(async ({ page }) => {
    await openFile(page, "About us");
    await type(page, "Unsaved. ");
    await page
      .locator("#list")
      .getByRole("button", { name: /^Chess/ })
      .click();
    await expect(page.locator(".ask")).toContainText("unsaved changes");
  });
  const title = "Title";

  test("can be saved on the way", async ({ page, github }) => {
    await page.getByRole("button", { name: "Save and continue" }).click();
    await expect(page.getByLabel(title, { exact: true })).toHaveValue("Chess");
    expect(github.files(DRAFT)[ABOUT]).toContain("Unsaved.");
  });

  test("can be dropped", async ({ page, github }) => {
    await page.getByRole("button", { name: "Discard changes" }).click();
    await expect(page.getByLabel(title, { exact: true })).toHaveValue("Chess");
    expect(github.branches.has(DRAFT)).toBe(false);
  });

  test("can be gone back to", async ({ page }) => {
    await page.getByRole("button", { name: "Keep editing" }).click();
    await expect(page.locator(".ProseMirror")).toContainText("Unsaved.");
  });
});

test("nothing asks about a file that wasn't changed", async ({ page }) => {
  await openFile(page, "About us");
  await page
    .locator("#list")
    .getByRole("button", { name: /^Chess/ })
    .click();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Chess");
});

test.describe("when someone else saved first", () => {
  test.beforeEach(async ({ page, github }) => {
    await openFile(page, "About us");
    await type(page, "Mine. ");
    github.push("master", {
      [ABOUT]: pageFile("/about", "About us", "Theirs."),
    });
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.locator(".ask")).toContainText("newer version");
    await expect(page.locator(".ProseMirror")).toContainText("Mine. Hello.");
  });

  test("you can take theirs", async ({ page }) => {
    await page
      .getByRole("button", { name: "Discard mine and use the newer one" })
      .click();
    await expect(page.locator(".ProseMirror")).toContainText("Theirs.");
    await expect(page.locator(".ask")).toHaveCount(0);
  });

  test("you can keep yours on a new branch", async ({ page, github }) => {
    await page
      .getByRole("button", { name: "Save mine to a new branch" })
      .click();
    await page.getByLabel("Call the new branch").fill("my-version");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.locator(".msg.ok")).toContainText("my-version");
    expect(github.files("draft/jane-d15ef5/my-version")[ABOUT]).toContain(
      "Mine.",
    );
    expect(github.files("master")[ABOUT]).toContain("Theirs.");
    await expect(page.locator(".ProseMirror")).toContainText("Mine. Hello.");
  });
});

test("changing an address moves the page and says so", async ({
  page,
  github,
}) => {
  await openFile(page, "Chess");
  await page.getByRole("button", { name: "Change address" }).click();
  await page.getByLabel("Change the end of /chess to").fill("chess-club");
  await page.getByRole("button", { name: "Move" }).click();
  await expect(page.locator(".msg.ok")).toContainText(
    "Moved to /chess-club. /chess will redirect there.",
  );
  await expect(page.locator(".path")).toContainText(
    "content/pages/chess-club.md",
  );
  expect(github.files(DRAFT)["public/_redirects"]).toContain(
    "/chess /chess-club 301",
  );
});

test("sending for review, then discarding", async ({ page, github }) => {
  await openFile(page, "About us");
  await type(page, "New. ");
  await save(page);
  await page.getByRole("button", { name: "Send for review" }).click();
  await expect(page.locator(".draftbar")).toContainText("pull request #1");
  expect(github.pulls).toHaveLength(1);

  await page.getByRole("button", { name: "Discard draft" }).click();
  expect(github.branches.has(DRAFT)).toBe(true);
  await page.getByRole("button", { name: "Discard it" }).click();
  await expect(page.locator(".msg.ok")).toContainText("Draft discarded.");
  expect(github.branches.has(DRAFT)).toBe(false);
  await expect(page.locator(".draftbar")).toHaveCount(0);
});

test("unsaved edits aren't left out of a review unnoticed", async ({
  page,
  github,
}) => {
  await openFile(page, "About us");
  await type(page, "First. ");
  await save(page);
  await type(page, "Second. ");
  await page.getByRole("button", { name: "Send for review" }).click();
  expect(github.pulls).toHaveLength(0);
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page.locator(".draftbar")).toContainText("pull request #1");
  expect(github.files(DRAFT)[ABOUT]).toContain("Second. First. Hello.");
  await expect(page.locator(".ProseMirror")).toContainText("Second. First.");
});

test("an editor that anyone could use says so", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText(
    "anyone who finds this editor can change the site",
  );
});
