/** Changing when an event repeats, without reading a repeat rule. */

import type { Page } from "@playwright/test";
import { DRAFT, expect, openFile, save, SITE, test } from "./harness";

const POTLUCK = "content/events/potluck.md";
const RULE = "recurrence:\n  rrule: FREQ=MONTHLY;BYDAY=3SA\n";
const repeats = (page: Page) =>
  page.getByRole("switch", { name: "This event repeats" });

// The dates it lists are the ones still to come, so say what today is.
test.beforeEach(({ page }) =>
  page.clock.setFixedTime(new Date("2026-12-01T20:00:00Z")),
);

test("a rule shows in plain words, with its next dates", async ({ page }) => {
  await openFile(page, "Potluck");
  await expect(page.locator(".rec__enable")).toContainText(
    "3rd Saturday monthly",
  );
  await expect(page.getByText("FREQ=")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Monthly", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Sat" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator(".rec__preview li").first()).toHaveText(
    "Sat, Dec 19, 2026",
  );
});

test("saving something else leaves the rule alone", async ({
  page,
  github,
}) => {
  await openFile(page, "Potluck");
  await page.getByLabel("Title", { exact: true }).fill("Big potluck");
  await save(page);
  expect(github.files(DRAFT)[POTLUCK]).toBe(
    SITE[POTLUCK].replace("title: Potluck", "title: Big potluck"),
  );
});

test("moving one date: skip it and add another", async ({ page, github }) => {
  await openFile(page, "Potluck");
  await page.getByLabel("Skip a date").fill("2026-12-19");
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  await page.getByLabel("Add an extra date").fill("2026-12-12");
  await page.getByRole("button", { name: "Add", exact: true }).click();

  await expect(page.locator(".rec__chip--skip")).toContainText("Dec 19, 2026");
  const dates = page.locator(".rec__preview");
  await expect(dates).not.toContainText("Dec 19, 2026");
  await expect(dates).toContainText("Dec 12, 2026");
  await save(page);
  const saved = github.files(DRAFT)[POTLUCK];
  expect(saved).toMatch(/exdate:\n\s+- ["']?2026-12-19/);
  expect(saved).toMatch(/rdate:\n\s+- ["']?2026-12-12/);
});

test("a new pattern", async ({ page, github }) => {
  await openFile(page, "Potluck");
  await page.getByRole("button", { name: "Weekly", exact: true }).click();
  await page.getByRole("button", { name: "Every other week" }).click();
  await expect(page.locator(".rec__enable")).toContainText(
    "Every other Saturday",
  );
  await page.getByRole("button", { name: "Sun" }).click();
  await page.getByRole("button", { name: "Sat" }).click();
  await save(page);
  expect(github.files(DRAFT)[POTLUCK]).toContain(
    "rrule: FREQ=WEEKLY;INTERVAL=2;BYDAY=SU\n",
  );
});

test("repeating can be turned off", async ({ page, github }) => {
  await openFile(page, "Potluck");
  await repeats(page).click();
  await expect(page.locator(".rec__preview")).toHaveCount(0);
  await save(page);
  expect(github.files(DRAFT)[POTLUCK]).toBe(SITE[POTLUCK].replace(RULE, ""));
});

test("a one-time event can start repeating, on its own weekday", async ({
  page,
  github,
}) => {
  await openFile(page, "Tour");
  await expect(repeats(page)).toHaveAttribute("aria-checked", "false");
  await repeats(page).click();
  await expect(page.locator(".rec__enable")).toContainText("Every Sunday");
  await save(page);
  expect(
    github.files(DRAFT)["content/events/2026/2026-08-09-tour.md"],
  ).toContain("rrule: FREQ=WEEKLY;BYDAY=SU\n");
});
