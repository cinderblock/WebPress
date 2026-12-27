/**
 * Runs the editor as it runs for people, except that GitHub lives in memory.
 * The browser's requests go to the real Worker, so a test that saves something
 * can look at what was committed.
 */

import { test as base, expect, type Page } from "@playwright/test";
import { FakeGitHub, PRIVATE_KEY } from "../src/fake-github";
import worker, { type Env } from "../src/index";

export { expect };

export const markdown = (frontmatter: Record<string, string>, body = "") =>
  `---\n${Object.entries(frontmatter)
    .map(([key, value]) => `${key}: ${value}\n`)
    .join("")}---\n\n${body}\n`;

export const pageFile = (path: string, title: string, body = "Hello.") =>
  markdown({ path, title }, body);

export const SITE = {
  "webpress.editor.json": JSON.stringify({
    editable: ["content/**/*.md", "content/config/*.json"],
    routes: ["/blog", "/calendar"],
  }),
  "content/config/site.json": `{
  "name": "Our Club",
  "url": "https://club.example",
  "timezone": "America/Los_Angeles"
}
`,
  "content/config/navigation.json": JSON.stringify([
    { label: "About", to: "/about" },
    {
      label: "Groups",
      children: [
        { label: "Hiking", to: "/hiking" },
        { label: "Chess", to: "/chess" },
      ],
    },
  ]),
  "content/config/event-categories.json": JSON.stringify([
    { label: "Outdoors" },
    { label: "Social", note: "For anything with food." },
    { label: "Fax", retired: true },
  ]),
  "content/pages/about.md": pageFile("/about", "About us"),
  "content/pages/chess.md": pageFile("/chess", "Chess"),
  "content/pages/hiking.md": pageFile("/hiking", "Hiking"),
  "content/pages/hiking/trails.md": pageFile("/hiking/trails", "Trails"),
  "content/events/potluck.md": markdown(
    {
      id: "'7'",
      path: "/event/potluck",
      title: "Potluck",
      start: "'2026-08-15 14:00:00'",
      end: "'2026-08-15 18:00:00'",
      recurrence: "{RULE}",
    },
    "Bring a dish.",
  ).replace(" {RULE}", "\n  rrule: FREQ=MONTHLY;BYDAY=3SA"),
  "content/events/2026/2026-08-09-tour.md": markdown({
    path: "/event/2026-08-09-tour",
    title: "Tour",
    start: "'2026-08-09 10:00:00'",
    end: "'2026-08-09 11:00:00'",
  }),
};

export const DRAFT = "draft/jane-d15ef5/master";
let repos = 0;

/**
 * Answer the page's requests with a Worker, and the Worker's with a GitHub.
 * @returns What puts things back.
 */
export async function serve(
  page: Page,
  github: FakeGitHub,
  answer: (request: Request) => Promise<Response>,
): Promise<() => Promise<void>> {
  const realFetch = globalThis.fetch;
  globalThis.fetch = github.fetch as typeof fetch;
  await page.route(/^[^?]*:\d+\/api\//, async (route) => {
    const request = route.request();
    const response = await answer(
      new Request(request.url(), {
        method: request.method(),
        // With the cookies, which `headers()` leaves out.
        headers: await request.allHeaders(),
        body: request.postData() ?? undefined,
      }),
    );
    const cookies = response.headers.getSetCookie();
    // The page may have closed by now.
    await route
      .fulfill({
        status: response.status,
        headers: {
          "content-type": "application/json",
          ...(cookies.length ? { "set-cookie": cookies.join("\n") } : {}),
        },
        body: await response.text(),
      })
      .catch(() => {});
  });
  return async () => {
    // A late request would otherwise go to the real GitHub.
    await page.unrouteAll({ behavior: "wait" });
    globalThis.fetch = realFetch;
  };
}

export const test = base.extend<{
  /** The site's files, for a test that needs other ones. */
  files: Record<string, string>;
  github: FakeGitHub;
}>({
  files: [SITE, { option: true }],
  github: [
    async ({ page, files }, use) => {
      const github = new FakeGitHub(files);
      const env: Env = {
        // A new name each time, since the Worker remembers each site's token.
        GH_REPO: `club/site-${++repos}`,
        GH_INSTALLATION_ID: "1",
        GH_APP_ID: "2",
        GH_PRIVATE_KEY: PRIVATE_KEY,
        PRODUCTION_BRANCH: "master",
        SITE_WORKER: "club",
        WORKERS_SUBDOMAIN: "account",
        REQUIRE_ACCESS: "false",
      };
      const stop = await serve(page, github, (request) => {
        const who = "Cf-Access-Authenticated-User-Email";
        request.headers.set(who, "jane@club.example");
        return worker.fetch(request, env);
      });
      await use(github);
      await stop();
    },
    { auto: true },
  ],
});

/** Open a file from the list, by its title. */
export async function openFile(page: Page, title: string) {
  await page.goto("/");
  await page
    .locator("#list")
    .getByRole("button", { name: new RegExp(`^${title}`) })
    .click();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue(title);
  await expect(page.locator(".ProseMirror")).toBeVisible();
}

export async function save(page: Page) {
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.locator(".msg.ok")).toContainText("Saved to your draft");
}

/** Type at the start of the page's text. */
export async function type(page: Page, text: string) {
  const start = { x: 1, y: 8 };
  await page.locator(".ProseMirror p").first().click({ position: start });
  await page.keyboard.type(text);
}
