import { inviteSql, siteSql } from "../src/db/people";
import { FakeGitHub, PRIVATE_KEY } from "../src/fake-github";
import worker, { type SharedEnv } from "../src/shared";
import { hashToken } from "../src/signin/invite";
import type { Site } from "../src/sites";
import { openTestDb } from "../src/test-db";
import { test as base, type CDPSession, type Page } from "@playwright/test";
import { expect, save, serve, SITE, type } from "./harness";

/**
 * An editor with passkeys and more than one site: src/shared.ts with a real
 * database, and a device whose passkeys are Chromium's own simulation.
 */

type Db = Awaited<ReturnType<typeof openTestDb>>;

interface Shared {
  github: FakeGitHub;
  device: { cdp: CDPSession; authenticatorId: string };
  /** Make a sign-in link, for someone who may be new. */
  invite: (email: string, sites?: string[]) => Promise<string>;
}

let repos = 0;
const test = base.extend<Shared, { db: Db }>({
  db: [
    async ({}, use) => {
      const db = await openTestDb();
      await use(db);
      await db.dispose();
    },
    { scope: "worker" },
  ],
  github: [
    async ({ page, db, baseURL }, use) => {
      const github = new FakeGitHub(SITE);
      const site = (id: string): Site => ({
        id,
        repo: `family/${id}-${++repos}`,
        installationId: "1",
        productionBranch: "master",
        origin: `https://${id}.example`,
        worker: id,
        workersHost: "account.workers.dev",
        publish: "live",
      });
      await db.clear();
      await db.run([...siteSql(site("jane")), ...siteSql(site("sam"))]);
      const env: SharedEnv = {
        DB: db.db,
        EDITOR_URL: baseURL,
        AUTH_SECRET: "a secret that is only for tests, and long enough",
        GH_APP_ID: "2",
        GH_PRIVATE_KEY: PRIVATE_KEY,
      };
      const stop = await serve(page, github, (r) => worker.fetch(r, env));
      await use(github);
      await stop();
    },
    { auto: true },
  ],
  device: [
    async ({ page }, use) => {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("WebAuthn.enable");
      const { authenticatorId } = await cdp.send(
        "WebAuthn.addVirtualAuthenticator",
        {
          options: {
            protocol: "ctap2",
            transport: "internal",
            hasResidentKey: true,
            hasUserVerification: true,
            isUserVerified: true,
            automaticPresenceSimulation: true,
          },
        },
      );
      await use({ cdp, authenticatorId });
    },
    { auto: true },
  ],
  invite: async ({ db }, use) => {
    await use(async (email, sites = []) => {
      const token = crypto.randomUUID();
      await db.run(
        inviteSql({
          email,
          name: email[0].toUpperCase() + email.slice(1).split("@")[0],
          sites,
          forgetDevices: false,
          tokenHash: await hashToken(token),
        }),
      );
      return `/#invite=${token}`;
    });
  },
});

const JANE = "jane@family.example";
const SAM = "sam@family.example";
const who = (page: Page) => page.locator("header .who");
const sitePicker = (page: Page) =>
  page.locator("header").getByRole("button", { name: /^Site/ });
const button = (page: Page, name: string) => page.getByRole("button", { name });

async function join(page: Page, link: string) {
  // A link that differs only after the # wouldn't load the page again.
  await page.goto("about:blank");
  await page.goto(link);
  await button(page, "Create your passkey").click();
  await expect(who(page)).toBeVisible();
}

const openAbout = async (page: Page) => {
  await page
    .locator("#list")
    .getByRole("button", { name: /^About us/ })
    .click();
  await expect(page.locator(".ProseMirror")).toBeVisible();
};

/** Make a passkey without the editor's own page, as an attacker would. */
const forcePasskey = (page: Page, context?: string) =>
  page.evaluate(async (token) => {
    const root = "/api/auth/passkey";
    const query = token ? `?context=${token}` : "";
    const start = await fetch(`${root}/generate-register-options${query}`);
    if (!start.ok) return start.status;
    // The device would otherwise stop at the passkey it already has.
    const options = { ...(await start.json()), excludeCredentials: [] };
    const made = (await navigator.credentials.create({
      publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(options),
    })) as PublicKeyCredential;
    const finish = await fetch(`${root}/verify-registration`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ response: made.toJSON(), createSession: true }),
    });
    return finish.status;
  }, context);

const passkeysOf = async (db: Db, email: string) =>
  (
    await db.db
      .prepare(
        "SELECT passkey.id FROM passkey JOIN user ON user.id = user_id WHERE email = ?",
      )
      .bind(email)
      .all()
  ).results.length;

test("a link makes a passkey, which signs in from then on", async ({
  page,
  invite,
}) => {
  const link = await invite(JANE, ["jane"]);
  await page.goto(link);
  await expect(page.getByRole("heading")).toHaveText("Hi, Jane");
  await button(page, "Create your passkey").click();
  await expect(who(page)).toHaveText(JANE);
  expect(page.url()).not.toContain("invite");

  await button(page, "Sign out").click();
  await expect(who(page)).toHaveCount(0);
  await page.reload();
  await button(page, "Sign in with your passkey").click();
  await expect(who(page)).toHaveText(JANE);
  await page.reload();
  await expect(who(page)).toHaveText(JANE);
});

test("a used link says so, and leads to signing in", async ({
  page,
  invite,
}) => {
  const link = await invite(JANE, ["jane"]);
  await join(page, link);
  await button(page, "Sign out").click();
  await page.goto("about:blank");
  await page.goto(link);
  await expect(page.getByRole("alert")).toContainText("already used");
  await button(page, "Sign in with your passkey").click();
  await expect(who(page)).toHaveText(JANE);
});

test("a second link on the same device leads to signing in", async ({
  page,
  invite,
}) => {
  await join(page, await invite(JANE, ["jane"]));
  await page.goto("about:blank");
  await page.goto(await invite(JANE));
  await button(page, "Create your passkey").click();
  await expect(page.getByRole("alert")).toContainText("already has your");
  expect(page.url()).not.toContain("invite");
  await button(page, "Sign in with your passkey").click();
  await expect(who(page)).toHaveText(JANE);
});

test("someone with no sites is told, and can sign out", async ({
  page,
  invite,
}) => {
  await page.goto(await invite(JANE));
  await button(page, "Create your passkey").click();
  await expect(page.locator(".door")).toContainText("no site to edit yet");
  await button(page, "Sign out").click();
  await expect(button(page, "Sign in with your passkey")).toBeVisible();
});

test("a link is for one person, whoever used the browser last", async ({
  page,
  invite,
  db,
}) => {
  await join(page, await invite(SAM, ["sam"]));
  await join(page, await invite(JANE, ["jane"]));
  await expect(who(page)).toHaveText(JANE);
  expect(await passkeysOf(db, SAM)).toBe(1);
  expect(await passkeysOf(db, JANE)).toBe(1);
});

test("being signed in isn't enough to make a passkey", async ({
  page,
  invite,
  db,
  device: { cdp, authenticatorId },
}) => {
  await join(page, await invite(SAM, ["sam"]));
  expect(await forcePasskey(page)).toBe(403);
  const forJane = (await invite(JANE, ["jane"])).split("=")[1];
  expect(await forcePasskey(page, forJane)).toBe(403);
  expect(await passkeysOf(db, SAM)).toBe(1);
  expect(await passkeysOf(db, JANE)).toBe(0);
  // The simulated device only has room for three.
  await cdp.send("WebAuthn.clearCredentials", { authenticatorId });
  // Sam trying it didn't use up Jane's link.
  await join(page, `/#invite=${forJane}`);
  await expect(who(page)).toHaveText(JANE);
});

test("someone who backs out can try again", async ({
  page,
  invite,
  device: { cdp, authenticatorId },
}) => {
  const allow = (isUserVerified: boolean) =>
    cdp.send("WebAuthn.setUserVerified", { authenticatorId, isUserVerified });
  await page.goto(await invite(JANE, ["jane"]));
  await allow(false);
  await button(page, "Create your passkey").click();
  await expect(page.getByRole("alert")).toContainText("No passkey was made");
  await allow(true);
  await button(page, "Create your passkey").click();
  await expect(who(page)).toHaveText(JANE);

  await button(page, "Sign out").click();
  await allow(false);
  await button(page, "Sign in with your passkey").click();
  await expect(page.getByRole("alert")).toContainText("You weren't signed in");
  await allow(true);
  await button(page, "Sign in with your passkey").click();
  await expect(who(page)).toHaveText(JANE);
});

test("nothing typed is lost when a session ends", async ({
  page,
  invite,
  db,
  github,
}) => {
  await join(page, await invite(JANE, ["jane"]));
  await openAbout(page);
  await type(page, "Precious. ");
  await db.run(["DELETE FROM session"]);
  await button(page, "Save draft").click();
  const again = page.locator(".again");
  await expect(again).toContainText("You\u2019ve been signed out.");
  await expect(page.locator(".ProseMirror")).toContainText("Precious.");
  await button(page, "Sign in").click();
  await expect(again).toHaveCount(0);
  await save(page);
  const draft = [...github.branches.keys()].find((b) => b.startsWith("draft/"));
  expect(github.files(draft!)["content/pages/about.md"]).toContain("Precious.");
});

test("publishing goes straight to the live site", async ({
  page,
  invite,
  github,
}) => {
  await join(page, await invite(JANE, ["jane"]));
  await openAbout(page);
  await type(page, "Better. ");
  await save(page);
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.locator(".msg.ok")).toContainText("Published.");
  await expect(
    page.getByRole("link", { name: "Open the site" }),
  ).toHaveAttribute("href", "https://jane.example");
  await expect(page.locator(".draftbar")).toHaveCount(0);
  await expect(page.locator(".ProseMirror")).toContainText("Better.");
  await expect(page.locator(".chip")).toHaveCount(0);
  expect(github.files("master")["content/pages/about.md"]).toContain("Better.");
  // It can be edited and published again.
  await type(page, "Best. ");
  await save(page);
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.locator(".draftbar")).toHaveCount(0);
  expect(github.files("master")["content/pages/about.md"]).toContain("Best.");
});

test("someone with two sites picks one, and keeps their edits", async ({
  page,
  invite,
}) => {
  await join(page, await invite(JANE, ["jane", "sam"]));
  const picker = sitePicker(page);
  await expect(picker).toContainText("jane.example");
  await openAbout(page);
  await type(page, "Unsaved. ");
  const pickSam = async () => {
    await picker.click();
    await page.getByRole("option", { name: "sam.example" }).click();
  };
  await pickSam();
  await button(page, "Keep editing").click();
  await expect(page.locator(".ProseMirror")).toContainText("Unsaved.");
  await pickSam();
  await button(page, "Discard changes").click();
  await expect(picker).toContainText("sam.example");
  await page.reload();
  await expect(picker).toContainText("sam.example");

  await page.goto("/?site=nowhere");
  await expect(page.locator(".door")).toContainText("nowhere");
  await page.getByRole("link", { name: "Go to your sites" }).click();
  await expect(picker).toContainText("jane.example");
});

test("someone with one site isn't asked which", async ({ page, invite }) => {
  await join(page, await invite(JANE, ["jane"]));
  await expect(page.locator("#list")).toContainText("About us");
  await expect(sitePicker(page)).toHaveCount(0);
});
