/**
 * The shared editor's Worker, with a real database and a GitHub that lives in
 * memory. Making and using passkeys takes a browser: see tests/passkeys.spec.ts.
 */

import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  spyOn,
  test,
} from "bun:test";
import { makeSignature } from "better-auth/crypto";
import { getAuthTables } from "better-auth/db";
import { getTableColumns } from "drizzle-orm";
import { inviteSql, removeSql, siteSql } from "./db/people";
import * as schema from "./db/schema";
import { FakeGitHub, PRIVATE_KEY } from "./fake-github";
import worker, { type SharedEnv } from "./shared";
import { hashToken } from "./signin/invite";
import { passkeyAuth } from "./signin/passkey";
import type { Site } from "./sites";
import { openTestDb } from "./test-db";

const URL_ = "https://edit.example.com";
const SECRET = "a secret that is only for tests, and long enough";
const ABOUT = "content/pages/about.md";
const FILES = {
  "webpress.editor.json": '{"editable": ["content/pages/**/*.md"]}',
  "content/config/site.json":
    '{"name": "Jane", "url": "https://jane.example", "timezone": "UTC"}',
  [ABOUT]: "---\npath: /about\ntitle: About\n---\n\nHello.\n",
  "content/pages/other.md": "---\npath: /other\ntitle: Other\n---\n\nHi.\n",
};

let test_: Awaited<ReturnType<typeof openTestDb>>;
let env: SharedEnv;
let github: FakeGitHub;
let spies: { mockRestore(): void }[];
let repos = 0;

const siteOf = (id: string, more: Partial<Site> = {}): Site => ({
  id,
  repo: `family/${id}-${repos}`,
  installationId: "1",
  productionBranch: "master",
  origin: `https://${id}.example`,
  worker: id,
  workersHost: "account.workers.dev",
  publish: "live",
  ...more,
});

const invite = async (
  email: string,
  sites: string[] = [],
  more: { name?: string; forgetDevices?: boolean; now?: number } = {},
) => {
  const token = crypto.randomUUID();
  const name = "name" in more ? more.name : email.split("@")[0];
  await test_.run(
    inviteSql(
      {
        email,
        name,
        sites,
        forgetDevices: more.forgetDevices ?? false,
        tokenHash: await hashToken(token),
      },
      more.now,
    ),
  );
  return token;
};

/** Sign someone in, and return their cookie. */
async function signIn(email: string, lasts = 60_000) {
  const token = crypto.randomUUID();
  await test_.db
    .prepare(
      `INSERT INTO session (id, token, user_id, expires_at, created_at, updated_at)
       SELECT ?1, ?1, id, ?2, 0, 0 FROM user WHERE email = ?3`,
    )
    .bind(token, Date.now() + lasts, email)
    .run();
  const value = `${token}.${await makeSignature(token, SECRET)}`;
  return `__Secure-better-auth.session_token=${encodeURIComponent(value)}`;
}

async function call(path: string, cookie = "", body?: unknown) {
  const res = await worker.fetch(
    new Request(URL_ + path, {
      method: body ? "POST" : "GET",
      headers: {
        cookie,
        origin: URL_,
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    }),
    env,
  );
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

beforeAll(async () => {
  test_ = await openTestDb();
}, 30_000);
afterAll(() => test_.dispose());

beforeEach(async () => {
  repos++;
  await test_.clear();
  github = new FakeGitHub(FILES);
  env = {
    DB: test_.db,
    EDITOR_URL: URL_,
    AUTH_SECRET: SECRET,
    GH_APP_ID: "2",
    GH_PRIVATE_KEY: PRIVATE_KEY,
  };
  await test_.run([...siteSql(siteOf("jane")), ...siteSql(siteOf("sam"))]);
  await invite("jane@family.example", ["jane"]);
  await invite("sam@family.example", ["sam"]);
  // The database is reached through fetch too.
  const real = globalThis.fetch;
  const fake = (input: string | URL | Request, init?: RequestInit) =>
    String(input instanceof Request ? input.url : input).startsWith(
      "https://api.github.com",
    )
      ? github.fetch(input as string, init)
      : real(input, init);
  spies = [
    spyOn(globalThis, "fetch").mockImplementation(fake as typeof fetch),
    spyOn(console, "error").mockImplementation(() => {}),
  ];
});
afterEach(() => spies.forEach((s) => s.mockRestore()));

test("the database has every field better-auth uses", () => {
  const tables = getAuthTables(passkeyAuth(env).options);
  for (const [name, { fields }] of Object.entries(tables)) {
    const table = schema[name as "user"];
    expect(table, name).toBeDefined();
    const ours = getTableColumns(table) as Record<string, unknown>;
    expect(Object.keys(ours)).toEqual(
      expect.arrayContaining(["id", ...Object.keys(fields)]),
    );
  }
});

describe("who gets in", () => {
  test("nobody, until they sign in", async () => {
    for (const path of ["/api/me", "/api/sites/jane/list?base=master"])
      expect(await call(path)).toEqual({
        status: 401,
        body: { error: "You're not signed in.", signIn: "passkey" },
      });
  });

  test("nobody, until the editor is set up", async () => {
    env = { ...env, AUTH_SECRET: "short" };
    const cookie = await signIn("jane@family.example");
    expect(await call("/api/me", cookie)).toMatchObject({ status: 503 });
    expect(await call("/api/invite", "", { token: "x" })).toMatchObject({
      status: 503,
    });
    expect(await call("/health")).toEqual({
      status: 503,
      body: { ok: false, missing: ["AUTH_SECRET"] },
    });
    env = {};
    expect((await call("/health")).body.missing).toEqual([
      "DB",
      "EDITOR_URL",
      "AUTH_SECRET",
      "GH_APP_ID",
      "GH_PRIVATE_KEY",
    ]);
  });

  test("a session that ran out, or that the editor didn't sign, is no use", async () => {
    const old = await signIn("jane@family.example", -1);
    expect(await call("/api/me", old)).toMatchObject({ status: 401 });
    const good = await signIn("jane@family.example");
    expect(await call("/api/me", good)).toMatchObject({ status: 200 });
    const forged = good.replace(/\.[^.]+$/, `.${"A".repeat(43)}%3D`);
    expect(await call("/api/me", forged)).toMatchObject({ status: 401 });
  });

  test("a header that Cloudflare Access would set means nothing", async () => {
    const res = await worker.fetch(
      new Request(`${URL_}/api/me`, {
        headers: {
          "Cf-Access-Authenticated-User-Email": "jane@family.example",
        },
      }),
      env,
    );
    expect(res.status).toBe(401);
  });

  test("only the parts of better-auth that sign-in needs are there", async () => {
    const cookie = await signIn("jane@family.example");
    for (const path of [
      "/api/auth/sign-up/email",
      "/api/auth/sign-in/email",
      "/api/auth/update-user",
      "/api/auth/change-email",
      "/api/auth/delete-user",
      "/api/auth/list-sessions",
      "/api/auth/passkey/list-user-passkeys",
      "/api/auth/passkey/delete-passkey",
    ])
      expect(await call(path, cookie, {})).toMatchObject({ status: 404 });
  });
});

describe("sites", () => {
  test("people see their own, and not that others exist", async () => {
    const cookie = await signIn("jane@family.example");
    const { body } = await call("/api/me", cookie);
    expect(body).toMatchObject({
      name: "jane",
      email: "jane@family.example",
      signIn: "passkey",
      unprotected: null,
      sites: [{ id: "jane", origin: "https://jane.example", publish: "live" }],
    });
    expect(body.sites).toHaveLength(1);
    const theirs = await call("/api/sites/sam/list?base=master", cookie);
    const none = await call("/api/sites/nobody/list?base=master", cookie);
    expect(theirs.status).toBe(404);
    expect(theirs).toEqual(none);
  });

  test("taking someone off a site, or out of the editor, works at once", async () => {
    await invite("jane@family.example", ["sam"]);
    const cookie = await signIn("jane@family.example");
    const mine = async () =>
      (await call("/api/me", cookie)).body.sites?.map((s: Site) => s.id);
    expect(await mine()).toEqual(["jane", "sam"]);
    await test_.run(removeSql("jane@family.example", "sam"));
    expect(await mine()).toEqual(["jane"]);
    await test_.run(removeSql("Jane@Family.example"));
    expect(await call("/api/me", cookie)).toMatchObject({ status: 401 });
  });
});

describe("invites", () => {
  const lookUp = async (token: unknown) =>
    (await call("/api/invite", "", { token })).status;
  const options = async (query: string) =>
    (await call(`/api/auth/passkey/generate-register-options${query}`)).status;

  test("one says who it's for, and lets them start a passkey", async () => {
    const token = await invite("jane@family.example");
    expect(await call("/api/invite", "", { token })).toEqual({
      status: 200,
      body: { name: "jane" },
    });
    expect(await options(`?context=${token}`)).toBe(200);
  });

  test("without one, nobody can start a passkey", async () => {
    expect(await options("")).toBe(403);
    expect(await options("?context=made-up")).toBe(403);
    expect(await lookUp("made-up")).toBe(404);
    expect(await lookUp({ $ne: null })).toBe(404);
  });

  test("one runs out, and a new one replaces it", async () => {
    const week = 7 * 24 * 60 * 60 * 1000;
    const late = await invite("jane@family.example", [], {
      now: Date.now() - week - 1000,
    });
    expect(await lookUp(late)).toBe(404);
    expect(await options(`?context=${late}`)).toBe(403);
    const first = await invite("jane@family.example");
    expect(await lookUp(first)).toBe(200);
    const second = await invite("jane@family.example");
    expect(await lookUp(first)).toBe(404);
    expect(await lookUp(second)).toBe(200);
  });

  test("the database doesn't keep the link's token", async () => {
    const token = await invite("jane@family.example");
    const { results } = await test_.db.prepare("SELECT * FROM invite").all();
    expect(JSON.stringify(results)).not.toContain(token);
  });

  test("forgetting devices signs them out", async () => {
    const cookie = await signIn("jane@family.example");
    await invite("jane@family.example", [], { forgetDevices: true });
    expect(await call("/api/me", cookie)).toMatchObject({ status: 401 });
  });

  test("a wrong name for a site or a person changes nothing", async () => {
    const before = await invite("jane@family.example");
    expect(invite("jane@family.example", ["nowhere"])).rejects.toThrow();
    expect(
      invite("new@family.example", ["jane"], { name: undefined }),
    ).rejects.toThrow();
    expect(await lookUp(before)).toBe(200);
  });

  test("quotes in a name are only quotes", async () => {
    const name = "Pat O'Hara'); DROP TABLE user; --";
    const token = await invite("pat@family.example", [], { name });
    expect((await call("/api/invite", "", { token })).body).toEqual({ name });
  });
});

describe("publishing", () => {
  const edit = async (cookie: string, path: string, body: string) => {
    const item = (
      await call(`/api/sites/jane/item?base=master&path=${path}`, cookie)
    ).body;
    const { sha, frontmatter } = item;
    return call("/api/sites/jane/save", cookie, {
      base: "master",
      path,
      sha,
      frontmatter,
      body,
    });
  };
  const publish = (cookie: string) =>
    call("/api/sites/jane/publish", cookie, { base: "master" });
  const live = (path: string) => github.files("master")[path];

  test("puts the draft on the live branch, as its author's commits", async () => {
    const cookie = await signIn("jane@family.example");
    await edit(cookie, ABOUT, "Better.\n");
    expect(live(ABOUT)).toContain("Hello.");
    expect(await publish(cookie)).toEqual({
      status: 200,
      body: { review: null },
    });
    expect(live(ABOUT)).toContain("Better.");
    expect(github.last("master").author).toMatchObject({
      name: "jane",
      email: "jane@family.example",
    });
    expect([...github.branches.keys()]).toEqual(["master"]);
    expect(await publish(cookie)).toMatchObject({ status: 400 });
  });

  test("keeps what someone else published in the meantime", async () => {
    await invite("sam@family.example", ["jane"]);
    const [jane, sam] = [
      await signIn("jane@family.example"),
      await signIn("sam@family.example"),
    ];
    await edit(jane, ABOUT, "Better.\n");
    await edit(sam, "content/pages/other.md", "Sam's.\n");
    expect(await publish(sam)).toMatchObject({ status: 200 });
    expect(await publish(jane)).toMatchObject({ status: 200 });
    expect(live(ABOUT)).toContain("Better.");
    expect(live("content/pages/other.md")).toContain("Sam's.");
  });

  test("changes nothing when the two can't be put together", async () => {
    await invite("sam@family.example", ["jane"]);
    const [jane, sam] = [
      await signIn("jane@family.example"),
      await signIn("sam@family.example"),
    ];
    await edit(jane, ABOUT, "Jane's.\n");
    await edit(sam, ABOUT, "Sam's.\n");
    await publish(sam);
    const refused = await publish(jane);
    expect(refused.status).toBe(409);
    expect(refused.body.error).toContain("newer changes");
    expect(live(ABOUT)).toContain("Sam's.");
    expect(github.branches.size).toBe(2);
  });

  test("asks again if the site moves on at that very moment", async () => {
    const cookie = await signIn("jane@family.example");
    await edit(cookie, ABOUT, "Better.\n");
    const { fetch } = github;
    github.fetch = async (url, init) => {
      if (init?.method === "PATCH")
        github.push("master", { "content/pages/new.md": "Quick." });
      return fetch(url, init);
    };
    expect(await publish(cookie)).toMatchObject({ status: 409 });
    expect(live(ABOUT)).toContain("Hello.");
    github.fetch = fetch;
    expect(await publish(cookie)).toMatchObject({ status: 200 });
    expect(live(ABOUT)).toContain("Better.");
    expect(live("content/pages/new.md")).toBe("Quick.");
  });

  test("a site can ask for review instead", async () => {
    await test_.run(siteSql(siteOf("jane", { publish: "review" })));
    const cookie = await signIn("jane@family.example");
    await edit(cookie, ABOUT, "Better.\n");
    expect((await publish(cookie)).body.review.number).toBeGreaterThan(0);
    expect(live(ABOUT)).toContain("Hello.");
  });
});
