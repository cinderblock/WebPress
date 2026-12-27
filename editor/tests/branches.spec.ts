/** Switching branches, and finding each one's preview. */

import type { Page } from "@playwright/test";
import { expect, pageFile, test } from "./harness";

const picker = (page: Page) => page.getByRole("button", { name: /^Branch/ });
const row = (page: Page, name: string) =>
  page.locator(`.br__row[data-branch="${name}"]`);

test.beforeEach(({ github }) => {
  const master = github.branches.get("master")!;
  for (const name of [
    "theme/dark",
    "theme/light",
    "draft/jane-d15ef5/master",
    "draft/sam-f0ebc6/master",
  ])
    github.branches.set(name, master);
  github.push("theme/dark", {
    "content/pages/night.md": pageFile("/night", "Night"),
  });
});

test.describe("the picker", () => {
  test("switches what's being edited", async ({ page }) => {
    await page.goto("/");
    await expect(picker(page)).toContainText("master");
    await picker(page).click();
    await expect(page.getByRole("option")).toHaveText([
      "master",
      "dark",
      "light",
    ]);
    await page.getByRole("option", { name: "dark" }).click();
    await expect(picker(page)).toContainText("dark");
    await page.getByLabel("Search the site").fill("night");
    await expect(page.locator("#list .entry")).toHaveText(["Night/night"]);
  });

  test("works from the keyboard", async ({ page }) => {
    await page.goto("/");
    await picker(page).click();
    const filter = page.getByRole("combobox", { name: "Filter branches" });
    await filter.press("Escape");
    await expect(filter).toHaveCount(0);
    await expect(picker(page)).toBeFocused();

    await picker(page).click();
    await filter.fill("theme");
    await filter.press("ArrowDown");
    await filter.press("Enter");
    await expect(picker(page)).toContainText("light");
  });
});

test.describe("all branches", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await picker(page).click();
    await page
      .getByRole("button", { name: "All branches and previews" })
      .click();
    await expect(page.locator(".br__row")).toHaveCount(5);
  });

  test("each has a link to its own copy of the site", async ({ page }) => {
    for (const [name, link, url] of [
      ["master", "Open the live site", "club"],
      ["theme/dark", "Open preview", "theme-dark-club"],
      [
        "draft/sam-f0ebc6/master",
        "Open preview",
        "draft-sam-f0ebc6-master-club",
      ],
    ])
      await expect(
        row(page, name).getByRole("link", { name: link }),
      ).toHaveAttribute("href", `https://${url}.account.workers.dev/`);
  });

  test("each says what sets it apart", async ({ page }) => {
    await expect(row(page, "master")).toContainText("Live site");
    await expect(row(page, "theme/dark")).toContainText(
      "1 change ahead of master.",
    );
    await expect(row(page, "theme/light")).toContainText("The same as master.");
    await expect(row(page, "draft/sam-f0ebc6/master")).toContainText(
      "Draft by sam",
    );
    await expect(row(page, "draft/jane-d15ef5/master")).toContainText(
      "Your draft",
    );
    await expect(
      row(page, "draft/jane-d15ef5/master").getByRole("button"),
    ).toHaveText("Editing this draft");
  });

  test("can be searched, and edited", async ({ page }) => {
    await page.getByRole("searchbox", { name: "Filter branches" }).fill("dark");
    await expect(page.locator(".br__row")).toHaveCount(1);
    await page.getByRole("button", { name: "Edit this branch" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(picker(page)).toContainText("dark");
  });

  test("can be added to", async ({ page, github }) => {
    await page.getByLabel(/^New branch from/).fill("theme/dark");
    await page.getByRole("button", { name: "Create" }).click();
    await expect(page.locator(".br__error")).toBeVisible();

    await page.getByLabel(/^New branch from/).fill("autumn");
    await page.getByRole("button", { name: "Create" }).click();
    await expect(picker(page)).toContainText("autumn");
    expect(github.branches.get("autumn")).toBe(github.branches.get("master"));
  });
});

test("?branches opens them", async ({ page }) => {
  await page.goto("/?branches");
  await expect(page.getByRole("dialog", { name: "Branches" })).toBeVisible();
});
