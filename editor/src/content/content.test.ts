import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { createRenderer } from "webpress/markdown";
import { checkLinks, extractLinks, type SiteAddresses } from "./links";
import { readMeta } from "./meta";
import {
  idForUrl,
  InvalidNewItem,
  planNewItem,
  planRename,
  type NewItemInput,
} from "./new-item";
import { moveRedirects, redirects } from "./redirects";
import { parseMarkdown, serializeMarkdown, unwrapAutolinks } from "./serialize";
import { fixStyle, inBody } from "./style";
import { isSeriesPath, pagePath, slugify, urlForContentPath } from "./urls";

describe("serialize", () => {
  test("a file survives being read and written", () => {
    const file =
      "---\nid: 1\ntitle: 'Hello, you'\ndate: '2026-07-24T09:00:00'\n---\n\nSome *text*.\n";
    const { frontmatter, body } = parseMarkdown(file);
    expect(serializeMarkdown(frontmatter, body)).toBe(file);
  });

  test("dates without quotes stay as they are", () => {
    const file = "---\nstart: 2026-08-15 14:00:00\nend: 2026-08-16\n---\n\nx\n";
    const { frontmatter, body } = parseMarkdown(file);
    expect(frontmatter).toEqual({
      start: "2026-08-15 14:00:00",
      end: "2026-08-16",
    });
    expect(serializeMarkdown(frontmatter, body)).toContain(
      "start: '2026-08-15 14:00:00'\nend: '2026-08-16'\n",
    );
  });

  test("changing one parse of a file doesn't change the next", () => {
    const file = "---\npath: /a\n---\n\nText\n";
    parseMarkdown(file).frontmatter.path = "/b";
    expect(parseMarkdown(file).frontmatter.path).toBe("/a");
  });

  test("takes the brackets off bare links, but not in code", () => {
    const md = [
      "See <https://a.example/x> now.",
      "",
      "Type `<https://a.example>`.",
      "",
      "```sh",
      "curl <https://a.example>",
      "```",
    ].join("\n");
    expect(unwrapAutolinks(md)).toBe(
      md.replace("<https://a.example/x>", "https://a.example/x"),
    );
  });

  test("the page looks the same without them", async () => {
    const md =
      "A <https://a.example/one> and <https://a.example/x.> and <https://a.example/y)>.";
    const render = createRenderer([]);
    expect(await render(unwrapAutolinks(md))).toBe(await render(md));
  });
});

describe("urls", () => {
  test("come from filenames", () => {
    expect(
      [
        "content/pages/docs/editing.md",
        "content/posts/2026/2026-07-24-hello.md",
        "content/events/2026/2026-05-01-picnic.md",
        "content/events/call.md",
        "content/config/site.json",
        "content/pages/index.md",
      ].map(urlForContentPath),
    ).toEqual([
      "/docs/editing",
      "/2026/07/24/hello",
      "/event/2026-05-01-picnic",
      "/event/call",
      null,
      "/",
    ]);
    expect(isSeriesPath("content/events/call.md")).toBe(true);
    expect(isSeriesPath("content/events/2026/x.md")).toBe(false);
  });

  test("slugs keep the letters of accented words", () => {
    expect(slugify("  Café in San José!  ")).toBe("cafe-in-san-jose");
    expect(slugify("../../etc/passwd")).toBe("etc-passwd");
    expect(slugify("x".repeat(59) + " yz")).toBe("x".repeat(59));
    expect(pagePath("/Docs//Set up/")).toBe("docs/set-up");
  });
});

describe("planNewItem", () => {
  const make = (input: Partial<NewItemInput>) =>
    planNewItem(
      {
        kind: "event",
        title: "Spring Picnic",
        date: "2027-05-01",
        startTime: "11:00",
        endTime: "14:00",
        ...input,
      },
      { timezone: "Europe/Paris" },
    );

  test("puts each kind where the site keeps it", () => {
    const places = (["page", "post", "event", "series"] as const).map(
      (kind) => {
        const { path, url, frontmatter } = make({ kind });
        expect(urlForContentPath(path)).toBe(url);
        expect(frontmatter.path).toBe(url);
        return path;
      },
    );
    expect(places).toEqual([
      "content/pages/spring-picnic.md",
      "content/posts/2027/2027-05-01-spring-picnic.md",
      "content/events/2027/2027-05-01-spring-picnic.md",
      "content/events/spring-picnic.md",
    ]);
  });

  test("an event has the site's timezone, and a series repeats weekly", () => {
    const { frontmatter } = make({ kind: "series", venue: " The park " });
    expect(frontmatter).toMatchObject({
      start: "2027-05-01 11:00:00",
      end: "2027-05-01 14:00:00",
      timezone: "Europe/Paris",
      venue: { name: "The park" },
      recurrence: { rrule: "FREQ=WEEKLY;BYDAY=SA" },
    });
    expect(make({}).frontmatter.recurrence).toBeUndefined();
  });

  test("an event can run past midnight", () => {
    const { frontmatter } = make({
      date: "2027-12-31",
      startTime: "22:00",
      endTime: "01:00",
    });
    expect(frontmatter.end).toBe("2028-01-01 01:00:00");
  });

  test("a page can go under another, and not outside the pages", () => {
    expect(make({ kind: "page", parent: "docs/guides" }).url).toBe(
      "/docs/guides/spring-picnic",
    );
    expect(make({ kind: "page", parent: "../../x", title: "../y" }).path).toBe(
      "content/pages/x/y.md",
    );
  });

  test("is a draft only when asked", () => {
    expect(make({ draft: true }).frontmatter.draft).toBe(true);
    expect("draft" in make({ draft: false }).frontmatter).toBe(false);
  });

  test.each<[Partial<NewItemInput>, string]>([
    [{ title: "  " }, "title"],
    [{ title: "!!!" }, "letters or numbers"],
    [{ date: undefined }, "date"],
    [{ date: "2027-02-30" }, "date"],
    [{ startTime: "" }, "start time"],
    [{ endTime: "25:00" }, "end time"],
    [{ kind: "nonsense" as never }, "Choose"],
  ])("refuses %p", (input, why) => {
    expect(() => make(input)).toThrow(InvalidNewItem);
    expect(() => make(input)).toThrow(why);
  });

  test("ids are repeatable, and clear of WordPress's", () => {
    expect(idForUrl("/a")).toBe(idForUrl("/a"));
    expect(idForUrl("/a")).toBeGreaterThan(900_000_000);
  });
});

describe("planRename", () => {
  test.each([
    ["content/pages/docs/a.md", "content/pages/docs/new-name.md"],
    [
      "content/posts/2026/2026-01-04-a.md",
      "content/posts/2026/2026-01-04-new-name.md",
    ],
    ["content/events/2026/2026-05-01-a.md", "content/events/2026/new-name.md"],
    ["content/events/a.md", "content/events/new-name.md"],
  ])("%s", (from, to) => {
    const plan = planRename(from, "New name");
    expect(plan.path).toBe(to);
    expect(plan.url).toBe(urlForContentPath(to)!);
  });

  test("refuses the same address, none, and files that have none", () => {
    expect(() => planRename("content/pages/a.md", "A")).toThrow("already");
    expect(() => planRename("content/pages/a.md", " ")).toThrow("new address");
    expect(() => planRename("content/config/site.json", "x")).toThrow(
      "can't be changed",
    );
    expect(() => planRename("content/pages/index.md", "x")).toThrow(
      "home page's address",
    );
  });
});

describe("moveRedirects", () => {
  const live = { published: true };

  test("starts a file, for both spellings of the old address", () => {
    expect(moveRedirects("", "/old", "/new", live)).toBe(
      "/old /new 301\n/old/ /new 301\n",
    );
  });

  test("goes above the first dynamic rule, and leaves the rest alone", () => {
    const text = "# Notes\n/x   /y   301\n/feed/*   /blog   301\n";
    expect(moveRedirects(text, "/old", "/new", live)).toBe(
      "# Notes\n/x   /y   301\n/old /new 301\n/old/ /new 301\n/feed/*   /blog   301\n",
    );
  });

  test("a second rename doesn't make a chain", () => {
    const once = moveRedirects("", "/a", "/b", live);
    expect(moveRedirects(once, "/b", "/c", live)).toBe(
      "/a /c 301\n/a/ /c 301\n/b /c 301\n/b/ /c 301\n",
    );
    // Nobody saw /b, so it needs no rule. /a still has to be right.
    expect(moveRedirects(once, "/b", "/c", { published: false })).toBe(
      "/a /c 301\n/a/ /c 301\n",
    );
  });

  test("renaming back doesn't hide the page behind its own redirect", () => {
    const once = moveRedirects("", "/a", "/b", live);
    expect(moveRedirects(once, "/b", "/a", { published: false })).toBe("");
  });

  test("a repeating event takes its dates along, and can come back", () => {
    const series = { published: true, below: true };
    const once = moveRedirects("", "/event/a", "/event/b", series);
    expect(once).toBe(
      "/event/a /event/b 301\n/event/a/* /event/b/:splat 301\n",
    );
    expect(
      moveRedirects(once, "/event/b", "/event/a", {
        ...series,
        published: false,
      }),
    ).toBe("");
  });

  test("a page's rename leaves rules for what's below it", () => {
    const text = "/old/* /archive 301\n";
    expect(moveRedirects(text, "/old", "/new", live)).toContain(text);
  });

  test("redirects() knows what a rule answers", () => {
    const text = "# /no /x\n/a /b 301\n/feed/* /blog 301";
    expect(redirects(text, "/a")).toBe(true);
    expect(redirects(text, "/feed/atom")).toBe(true);
    expect(redirects(text, "/no")).toBe(false);
  });
});

describe("links", () => {
  const site: SiteAddresses = {
    files: [
      "content/pages/about.md",
      "content/events/call.md",
      "content/events/2026/2026-05-01-picnic.md",
      "public/logo.svg",
    ],
    routes: ["/blog"],
    redirects: "/feed/* /blog 301",
    hosts: ["site.example", "www.site.example"],
  };
  const dead = (md: string, known?: string[]) =>
    checkLinks(md, site, known).map((f) => f.match);

  test("finds Markdown and HTML links, but not in code", () => {
    const md = [
      "A [page](/about \"Title\"), <a href='/b'>b</a>, and ![c](/c.png).",
      "```",
      "[no](/fenced)",
      "```",
      "Not `[this](/inline)`.",
    ].join("\n");
    expect(extractLinks(md).map((l) => [l.url, l.line])).toEqual([
      ["/about", 1],
      ["/b", 1],
      ["/c.png", 1],
    ]);
  });

  test("accepts everything the site answers", () => {
    expect(
      dead(
        "[a](/) [b](/about/) [c](/about?x#y) [d](/blog) [e](/logo.svg) " +
          "[f](/feed/atom) [g](/event/call) [h](/event/call/2027-01-06) " +
          "[i](https://www.site.example/about) [j](https://site.example)",
      ),
    ).toEqual([]);
  });

  test("ignores other sites, sections, and email", () => {
    expect(
      dead(
        "[a](https://other.example/x) [b](//cdn.example/x) [c](#top) [d](mailto:a@b.example)",
      ),
    ).toEqual([]);
  });

  test("reports each dead link once", () => {
    expect(
      dead(
        "[a](/gone) [b](/gone/) [c](https://site.example/lost) [d](/event/picnic/2027-01-06)",
      ),
    ).toEqual([
      "/gone",
      "https://site.example/lost".slice(20),
      "/event/picnic/2027-01-06",
    ]);
  });

  test("accepts addresses that files give themselves", () => {
    expect(dead("[a](/launch)", ["/launch/"])).toEqual([]);
  });

  test("an upload left behind on WordPress is an error", () => {
    const [found] = checkLinks("![x](/wp-content/uploads/x.png)", site);
    expect(found.level).toBe("error");
  });
});

describe("style", () => {
  const rules = [
    {
      id: "brand",
      level: "error" as const,
      pattern: "\\bWebpress\\b",
      message: "It's WebPress",
      suggest: "WebPress",
    },
  ];

  test("fixes the title and the text", () => {
    const { text, fixed } = fixStyle(
      "---\ntitle: About Webpress\n---\n\nWebpress is.\n",
      rules,
    );
    expect(text).toBe("---\ntitle: About WebPress\n---\n\nWebPress is.\n");
    expect(fixed).toBe(2);
  });

  test("never changes an address", () => {
    const file = "---\npath: /Webpress\n---\n\nWebpress is.\n";
    expect(fixStyle(file, rules).text).toBe(
      "---\npath: /Webpress\n---\n\nWebPress is.\n",
    );
  });

  test("never breaks the frontmatter", () => {
    const quote = [{ ...rules[0], pattern: "\\bits\\b", suggest: "it's" }];
    const file = "---\ntitle: 'Now: its name'\n---\n\nSee its name.\n";
    const { text } = fixStyle(file, quote);
    expect(parseMarkdown(text)).toEqual({
      frontmatter: { title: "Now: its name" },
      body: "See it's name.",
    });
  });

  test("counts lines the way the editor shows them", () => {
    const file = "---\ntitle: x\n---\n\nFirst\nSecond\n";
    const at = (line: number) =>
      inBody(file, [
        { ruleId: "r", level: "warn", line, column: 1, match: "", message: "" },
      ])[0].line;
    expect([at(2), at(5), at(6)]).toEqual([null, 1, 2]);
  });
});

describe("readMeta", () => {
  test("reads what the list shows, however the YAML is written", () => {
    expect(
      readMeta(
        "---\ntitle: 'It''s here'\npath: /event/x\nstart: \"2026-08-15 14:00:00\"\nrecurrence:\n  rrule: FREQ=WEEKLY\ndraft: true\n---\n\ntitle: no\n",
      ),
    ).toEqual({
      title: "It's here",
      url: "/event/x",
      date: "2026-08-15 14:00:00",
      recurs: true,
      draft: true,
    });
    expect(
      readMeta("---\ntitle: >-\n  A long\n  title\npath: /x\n---\n").title,
    ).toBe("A long title");
  });

  test("agrees with a real parser about this site", async () => {
    const root = join(import.meta.dir, "../../..");
    const files = [
      ...new Bun.Glob("content/{pages,posts,events}/**/*.md").scanSync(root),
    ];
    expect(files.length).toBeGreaterThan(4);
    for (const file of files) {
      const text = await Bun.file(join(root, file)).text();
      const { frontmatter } = parseMarkdown(text);
      const meta = readMeta(text);
      expect(meta.title).toBe(frontmatter.title as string);
      expect(meta.url).toBe(frontmatter.path as string);
    }
  });
});
