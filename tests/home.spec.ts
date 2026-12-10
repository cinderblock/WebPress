import { test, expect } from "@playwright/test";

test.describe("Home Page", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  test("has site title", async ({ page }) => {
    await expect(page).toHaveTitle(/WebPress/);
  });

  test("displays hero heading", async ({ page }) => {
    const heading = page.getByRole("heading", { level: 1 });
    await expect(heading).toContainText("Everything WordPress does");
  });

  test("shows upcoming events section", async ({ page }) => {
    await expect(
      page.getByRole("heading", { name: "Upcoming events" }),
    ).toBeVisible();
  });

  test("has primary nav to the calendar", async ({ page }) => {
    await expect(
      page.getByRole("link", { name: "Calendar" }).first(),
    ).toBeVisible();
  });

  test("has a canonical link and social cards", async ({ page }) => {
    // url in content/config/site.json.
    const origin = "https://webpress.example.com";
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      `${origin}/`,
    );
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      "content",
      `${origin}/og.png`,
    );
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
      "content",
      "summary_large_image",
    );
  });

  test("serves its icons and social card", async ({ page, request }) => {
    const hrefs = await page
      .locator('link[rel="icon"], link[rel="apple-touch-icon"]')
      .evaluateAll((links) => links.map((l) => l.getAttribute("href")!));
    expect(hrefs).toHaveLength(3);
    // og:image is absolute (production URL), so check its path here.
    for (const href of [...hrefs, "/og.png"]) {
      const response = await request.get(href);
      expect(response.status(), href).toBe(200);
      expect(response.headers()["content-type"], href).toMatch(/^image\//);
    }
  });
});

test.describe("Content routes", () => {
  test("renders a content page", async ({ page }) => {
    await page.goto("/about/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator(".prose")).toContainText("WebPress");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      "https://webpress.example.com/about/",
    );
  });

  test("calendar lists events and can filter", async ({ page }) => {
    await page.goto("/calendar");
    await expect(page.getByRole("button", { name: "All" })).toBeVisible();
    await expect(page.locator(".event-row").first()).toBeVisible();
  });

  test("calendar row links to an event detail page", async ({ page }) => {
    await page.goto("/calendar");
    await page.locator("a.event-row").first().click();
    await expect(page).toHaveURL(/\/event\//);
    await expect(page.getByRole("heading", { name: "When" })).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Back to calendar" }),
    ).toBeVisible();
  });

  test("calendar filters by the client's clock (past events drop)", async ({
    page,
  }) => {
    // Fake only Date (not timers, so React still flushes) to far in the
    // future: every shipped event is now in the past, so after hydration the
    // calendar shows none.
    await page.clock.setFixedTime(new Date("2099-01-01T12:00:00"));
    await page.goto("/calendar");
    await expect(page.getByText("0 upcoming events")).toBeVisible();
    await expect(page.getByText("No events match that filter.")).toBeVisible();
  });

  test("blog lists the starter post", async ({ page }) => {
    await page.goto("/blog");
    await expect(page.locator(".card").first()).toBeVisible();
  });

  test("unknown path shows 404", async ({ page }) => {
    await page.goto("/this-page-does-not-exist");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Page not found",
    );
  });
});
