/** The whole Worker, with a GitHub that lives in memory (fake-github.ts). */

import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { FakeGitHub, PRIVATE_KEY } from "./fake-github";
import worker, { type Env } from "./index";
import { isEditable, parseSettings } from "./settings";

const page = (path: string, title: string, body: string, extra = "") =>
  `---\npath: ${path}\ntitle: ${title}\n${extra}---\n\n${body}\n`;

const FILES = {
  "webpress.editor.json": JSON.stringify({
    editable: [
      "content/{pages}/x",
      "content/pages/**/*.md",
      "content/events/**/*.md",
      "content/config/*.json",
    ],
    routes: ["/calendar"],
  }),
  "content/config/site.json": JSON.stringify({
    name: "Our Club",
    url: "https://club.example",
    timezone: "Europe/Paris",
  }),
  "content/config/navigation.json": JSON.stringify([
    { label: "About", to: "/about" },
  ]),
  "content/pages/about.md": page("/about", "About", "Hello."),
  "content/pages/hidden.md": page("/hidden", "Hidden", "Shh.", "draft: true\n"),
  "content/pages/odd-name.md": page("/launch", "Launch", "Up."),
  "content/events/call.md": page("/event/call", "Call", "Ring."),
  "package.json": "{}",
};

let github: FakeGitHub;
let repos = 0;
let env: Env;
let fetches: ReturnType<typeof spyOn>;
let logs: ReturnType<typeof spyOn>[];

beforeEach(() => {
  github = new FakeGitHub(FILES);
  env = {
    // A new name each time, since the Worker remembers each site's token.
    GH_REPO: `club/site-${++repos}`,
    GH_INSTALLATION_ID: "1",
    GH_APP_ID: "2",
    GH_PRIVATE_KEY: PRIVATE_KEY,
    PRODUCTION_BRANCH: "master",
    SITE_WORKER: "club",
    REQUIRE_ACCESS: "false",
  };
  fetches = spyOn(globalThis, "fetch").mockImplementation(
    github.fetch as typeof fetch,
  );
  logs = [spyOn(console, "error"), spyOn(console, "warn")].map((s) =>
    s.mockImplementation(() => {}),
  );
});
afterEach(() => {
  fetches.mockRestore();
  logs.forEach((s) => s.mockRestore());
});

const HOST = "https://edit.account.workers.dev";

async function call(
  path: string,
  init?: RequestInit,
  who = "jane@club.example",
) {
  const headers = new Headers(init?.headers);
  headers.set("Cf-Access-Authenticated-User-Email", who);
  const res = await worker.fetch(
    new Request(HOST + path, { ...init, headers }),
    env,
  );
  return { status: res.status, body: (await res.json()) as any };
}
const site = (action: string) => `/api/sites/site-${repos}/${action}`;
const get = async (action: string, query: Record<string, string> = {}) =>
  (
    await call(
      `${site(action)}?${new URLSearchParams({ base: "master", ...query })}`,
    )
  ).body;
const post = (action: string, body: unknown, who?: string) =>
  call(
    site(action),
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ base: "master", ...(body as object) }),
    },
    who,
  );

const ABOUT = "content/pages/about.md";
const DRAFT = "draft/jane-d15ef5/master";
async function edit(path: string, body: string, who?: string) {
  const item = await get("item", { path });
  return post(
    "save",
    { path, sha: item.sha, frontmatter: item.frontmatter, body },
    who,
  );
}

describe("settings", () => {
  const settings = parseSettings(
    '{"editable": ["content/pages/**/*.md", "content/config/*.json", "**", "*.json"]}',
  );

  test("`editable` decides, and never past these limits", () => {
    for (const path of [
      "content/pages/a.md",
      "content/pages/a/b/c.md",
      "content/config/site.json",
    ])
      expect(isEditable(path, settings)).toBe(true);
    for (const path of [
      "webpress.editor.json",
      ".github/workflows/ci.md",
      "content/pages/../../x.md",
      "/etc/x.md",
      "content//x.md",
      "content/pages/a b.md",
      "scripts/build.ts",
    ])
      expect(isEditable(path, settings)).toBe(false);
  });

  test("a single * stays in its folder, and dots are only dots", () => {
    const { editable } = parseSettings('{"editable": ["a/*.json"]}');
    const only = { editable, routes: [] };
    expect(isEditable("a/b.json", only)).toBe(true);
    expect(isEditable("a/b/c.json", only)).toBe(false);
    expect(isEditable("a/bxjson", only)).toBe(false);
  });

  test.each([
    ["not JSON", "{"],
    ["not an object", "[]"],
    ["no patterns", "{}"],
    ["a pattern that isn't text", '{"editable": [1]}'],
    ["a misspelled setting", '{"editable": [], "route": []}'],
  ])("refuses %s", (_, text) => {
    expect(() => parseSettings(text)).toThrow("webpress.editor.json");
  });
});

describe("who gets in", () => {
  test("nobody, until sign-in is set up", async () => {
    delete env.REQUIRE_ACCESS;
    expect((await call("/api/me")).status).toBe(503);
    expect((await call(site("list?base=master"))).status).toBe(503);
    expect(fetches).not.toHaveBeenCalled();
  });

  test("/health says what's missing, and nothing about the site", async () => {
    expect(await call("/health")).toEqual({
      status: 200,
      body: { ok: true, missing: [] },
    });
    delete env.GH_APP_ID;
    delete env.REQUIRE_ACCESS;
    expect(await call("/health")).toEqual({
      status: 503,
      body: {
        ok: false,
        missing: ["CF_ACCESS_TEAM_DOMAIN", "CF_ACCESS_AUD", "GH_APP_ID"],
      },
    });
  });

  test("/api/me lists the sites", async () => {
    expect((await call("/api/me")).body.sites).toEqual([
      {
        id: `site-${repos}`,
        origin: "https://club.account.workers.dev",
        productionBranch: "master",
        publish: "review",
      },
    ]);
  });

  test("a site that isn't theirs doesn't exist", async () => {
    expect((await call("/api/sites/other/list?base=master")).status).toBe(404);
  });

  test("another site's form can't change anything", async () => {
    const res = await call(site("discard"), {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: '{"base": "master"}',
    });
    expect(res.status).toBe(415);
    expect((await call(site("discard?base=master"))).status).toBe(404);
  });

  test("the token is for this repository only", async () => {
    await get("branches");
    await get("branches");
    expect(github.tokenRequests).toEqual([
      {
        repositories: [`site-${repos}`],
        permissions: { contents: "write", pull_requests: "write" },
      },
    ]);
  });
});

describe("reading", () => {
  test("lists what can be edited", async () => {
    const { items, name, timezone } = await get("list");
    expect(items).toContain(ABOUT);
    expect(items).not.toContain("package.json");
    expect(items).not.toContain("webpress.editor.json");
    expect([name, timezone]).toEqual(["Our Club", "Europe/Paris"]);
  });

  test("refuses files outside it, and odd branch names", async () => {
    const item = (query: string) => call(site(`item?${query}`));
    expect((await item("base=master&path=package.json")).status).toBe(403);
    expect((await item(`base=a..b&path=${ABOUT}`)).status).toBe(400);
    expect((await item("base=master&path=content/pages/no.md")).status).toBe(
      404,
    );
  });

  test("a settings file comes as it is", async () => {
    const item = await get("item", { path: "content/config/site.json" });
    expect(item.kind).toBe("json");
    expect(item.text).toBe(FILES["content/config/site.json"]);
  });

  test("a failure at GitHub isn't shown, or taken for a missing file", async () => {
    fetches.mockImplementation((async (url: string, init: RequestInit) =>
      url.includes("/contents/")
        ? new Response("secret detail", { status: 500 })
        : github.fetch(url, init)) as typeof fetch);
    const res = await call(site(`item?base=master&path=${ABOUT}`));
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain("secret");
  });
});

describe("saving", () => {
  test("commits to the person's draft, as them", async () => {
    const { status, body } = await edit(ABOUT, "Hello, all.");
    expect(status).toBe(200);
    expect(github.files(DRAFT)[ABOUT]).toBe(
      page("/about", "About", "Hello, all."),
    );
    expect(github.files("master")[ABOUT]).toBe(FILES[ABOUT]);
    expect(github.last(DRAFT).author?.email).toBe("jane@club.example");
    expect(body.previewUrl).toBe(
      "https://draft-jane-d15ef5-master-club.account.workers.dev/",
    );
    expect(await get("item", { path: ABOUT })).toMatchObject({
      body: "Hello, all.",
      fromDraft: true,
      sha: body.sha,
    });
  });

  test("won't write outside what the site allows, even if the draft does", async () => {
    await edit(ABOUT, "x");
    github.push(DRAFT, {
      "webpress.editor.json": '{"editable": ["**/*.json"]}',
    });
    const res = await post("save", {
      path: "package.json",
      sha: "x",
      text: "{}",
    });
    expect(res.status).toBe(403);
  });

  test("won't replace a newer version", async () => {
    const old = await get("item", { path: ABOUT });
    await edit(ABOUT, "From another tab.");
    const res = await post("save", { ...old, body: "From this one." });
    expect(res.status).toBe(409);
    expect(res.body.conflict).toBe(true);
    expect(github.files(DRAFT)[ABOUT]).toContain("another tab");
  });

  test("an old draft takes in what was published since", async () => {
    await edit(ABOUT, "Mine.");
    const hidden = "content/pages/hidden.md";
    github.push("master", { [hidden]: page("/hidden", "Hidden", "Newer.") });
    expect((await edit(hidden, "Newest.")).status).toBe(200);
    expect(github.files(DRAFT)[hidden]).toContain("Newest.");
    expect((await get("status")).changed).toHaveLength(2);
  });

  test("settings are saved byte for byte, if they're valid", async () => {
    const path = "content/config/site.json";
    const { sha } = await get("item", { path });
    const text = '{\n\t"name":  "See https://x.example/." }\n\n';
    expect((await post("save", { path, sha, text: "{" })).status).toBe(400);
    expect(github.branches.has(DRAFT)).toBe(false);
    expect((await post("save", { path, sha, text })).status).toBe(200);
    expect(github.files(DRAFT)[path]).toBe(text);
  });

  test("fixes style, and reports links to nowhere", async () => {
    github.push("master", {
      "content/config/style-rules.json": JSON.stringify([
        {
          id: "a",
          level: "warn",
          pattern: "\\bteh\\b",
          message: "Typo",
          suggest: "the",
        },
      ]),
    });
    const { body } = await edit(
      ABOUT,
      "In teh [end](/gone), [launch](/launch), [call](https://club.example/event/call), and [dates](/calendar).",
    );
    expect(github.files(DRAFT)[ABOUT]).toContain("In the [end]");
    expect(body).toMatchObject({ fixed: 1, warnings: [] });
    expect(body.findings).toMatchObject([
      { ruleId: "dead-link", match: "/gone", line: 1 },
    ]);
  });

  test("broken style rules don't stop a save, but do get mentioned", async () => {
    github.push("master", { "content/config/style-rules.json": "[" });
    const { status, body } = await edit(ABOUT, "Fine.");
    expect(status).toBe(200);
    expect(body.warnings).toHaveLength(1);
  });
});

describe("adding", () => {
  const picnic = {
    kind: "event",
    title: "Picnic",
    date: "2027-05-01",
    startTime: "11:00",
    endTime: "14:00",
  };

  test("a new file is in the draft, and in the list", async () => {
    const { body } = await post("create", { ...picnic, draft: true });
    expect(body).toEqual({
      path: "content/events/2027/2027-05-01-picnic.md",
      url: "/event/2027-05-01-picnic",
    });
    expect(github.files(DRAFT)[body.path]).toContain("timezone: Europe/Paris");
    expect((await get("list")).items).toContain(body.path);
    const { meta } = await get("meta", { dir: "content/events/2027" });
    expect(meta[body.path]).toMatchObject({ title: "Picnic", draft: true });
  });

  test("not over something else, nor where the site doesn't allow", async () => {
    expect(
      (await post("create", { kind: "page", title: "About" })).status,
    ).toBe(409);
    expect((await post("create", { ...picnic, kind: "post" })).status).toBe(
      403,
    );
    const untitled = await post("create", { ...picnic, title: "!" });
    expect(untitled.status).toBe(400);
    expect(untitled.body.error).toContain("title");
  });

  test("only in the site's own categories", async () => {
    github.push("master", {
      "content/config/event-categories.json": '[{"label": "Social"}]',
    });
    const add = (categories: string[]) =>
      post("create", { ...picnic, categories });
    expect((await add(["Sociel"])).status).toBe(400);
    expect((await add(["Social"])).status).toBe(200);
  });
});

describe("changing an address", () => {
  const RULES = "public/_redirects";
  const rename = (from: string, slug: string) => post("rename", { from, slug });

  test("moves the file and redirects, in one commit", async () => {
    const { body } = await rename(ABOUT, "Who we are");
    expect(body).toEqual({
      path: "content/pages/who-we-are.md",
      url: "/who-we-are",
      fromUrl: "/about",
      redirected: true,
    });
    const files = github.files(DRAFT);
    expect(files[ABOUT]).toBeUndefined();
    expect(files[body.path]).toContain("path: /who-we-are\n");
    expect(files[RULES]).toBe(
      "/about /who-we-are 301\n/about/ /who-we-are 301\n",
    );
    expect(github.last(DRAFT).parents).toEqual([
      github.branches.get("master")!,
    ]);
    const { items } = await get("list");
    expect(items).not.toContain(ABOUT);
    expect(items).toContain(body.path);
  });

  test("again, before publishing: one redirect, straight to the end", async () => {
    await rename(ABOUT, "one");
    expect((await rename("content/pages/one.md", "two")).body.redirected).toBe(
      false,
    );
    expect(github.files(DRAFT)[RULES]).toBe(
      "/about /two 301\n/about/ /two 301\n",
    );
  });

  test("a repeating event's dates move with it", async () => {
    await rename("content/events/call.md", "phone");
    expect(github.files(DRAFT)[RULES]).toBe(
      "/event/call /event/phone 301\n/event/call/* /event/phone/:splat 301\n",
    );
  });

  test("no redirect for a page that was never on the site", async () => {
    const { body } = await rename("content/pages/hidden.md", "found");
    expect(body.redirected).toBe(false);
    expect(github.files(DRAFT)[RULES]).toBeUndefined();
  });

  test("not onto another page", async () => {
    expect((await rename(ABOUT, "hidden")).status).toBe(409);
  });
});

describe("publishing", () => {
  test("opens one pull request, however often it's asked", async () => {
    expect((await post("publish", {})).status).toBe(400);
    await edit(ABOUT, "Better.");
    const first = await post("publish", {});
    const second = await post("publish", {});
    expect(second.body).toEqual(first.body);
    expect(github.pulls).toHaveLength(1);
    expect(github.pulls[0]).toMatchObject({ head: DRAFT, base: "master" });
    expect((await get("status")).review.number).toBe(1);
  });

  test("discarding takes only your own draft", async () => {
    await edit(ABOUT, "Mine.");
    await edit("content/pages/odd-name.md", "Theirs.", "sam@club.example");
    await post("discard", {});
    expect([...github.branches.keys()]).toEqual([
      "master",
      "draft/sam-f0ebc6/master",
    ]);
    expect((await post("discard", {})).status).toBe(200);
  });
});

describe("branches", () => {
  test("have previews, and drafts say whose they are", async () => {
    await post("branch", { name: "theme/dark", from: "master" });
    await edit(ABOUT, "x");
    await post("create", { base: "theme/dark", kind: "page", title: "New" });
    const { branches } = await get("branch-info");
    const by = (name: string) => branches.find((b: any) => b.name === name);
    expect(by("master")).toMatchObject({
      isProduction: true,
      draft: null,
      previewUrl: "https://club.account.workers.dev/",
    });
    expect(by("theme/dark").previewUrl).toBe(
      "https://theme-dark-club.account.workers.dev/",
    );
    expect(by(DRAFT)).toMatchObject({
      ahead: 1,
      behind: 0,
      draft: { who: "jane", base: "master", mine: true },
    });
    expect(by("draft/jane-d15ef5/theme-dark").draft.base).toBe("theme/dark");
  });

  test("need a usable name that isn't taken", async () => {
    const make = async (name: string) =>
      (await post("branch", { name, from: "master" })).status;
    expect(await make("master")).toBe(409);
    for (const name of [
      "draft/sam-f0ebc6/master",
      "a..b",
      "-x",
      "a b",
      "x.lock",
      "a//b",
    ])
      expect(await make(name)).toBe(400);
  });
});

test("an editor on its own domain needs to know the workers.dev one", async () => {
  const at = async () => {
    const res = await worker.fetch(
      new Request("https://edit.club.example/api/me"),
      env,
    );
    return { status: res.status, body: (await res.json()) as any };
  };
  expect((await at()).status).toBe(503);
  env.WORKERS_SUBDOMAIN = "account";
  expect((await at()).body.sites[0].origin).toBe(
    "https://club.account.workers.dev",
  );
});
