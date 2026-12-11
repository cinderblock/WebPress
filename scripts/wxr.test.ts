/**
 * WXR parser + converter tests, against a synthetic export that exercises the
 * shapes real WordPress exports actually contain: CDATA bodies, namespaced
 * tags, categories and tags sharing one element, postmeta, drafts, a
 * Events Calendar event with a separate venue post, and single-item
 * collections (which XML parsers hand back unwrapped, not as arrays).
 */

import { describe, expect, test } from "bun:test";
import {
  collectAssets,
  collectReferencedAssets,
  parseSiteUrl,
  mediaPathFor,
  parseWxr,
  rewriteMedia,
  summarize,
  wxrToFiles,
} from "./wxr";
import { parseArgs } from "./import-wxr";
import { parseMediaArgs } from "./fetch-media";

const ch = (code: number) => String.fromCodePoint(code);
const RIGHT_SINGLE = ch(0x2019);

const WXR = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"
  xmlns:content="http://purl.org/rss/1.0/modules/content/"
  xmlns:excerpt="http://wordpress.org/export/1.2/excerpt/"
  xmlns:wp="http://wordpress.org/export/1.2/">
<channel>
  <title>Example Site</title>
  <item>
    <title>Hello World</title>
    <link>https://example.com/2026/07/24/hello-world/</link>
    <content:encoded><![CDATA[<p>It's a "test" post -- with punctuation.</p>]]></content:encoded>
    <excerpt:encoded><![CDATA[A short excerpt.]]></excerpt:encoded>
    <wp:post_id>12</wp:post_id>
    <wp:post_date>2026-07-24 10:30:00</wp:post_date>
    <wp:post_modified>2026-07-25 08:00:00</wp:post_modified>
    <wp:post_name>hello-world</wp:post_name>
    <wp:status>publish</wp:status>
    <wp:post_parent>0</wp:post_parent>
    <wp:menu_order>0</wp:menu_order>
    <wp:post_type>post</wp:post_type>
    <category domain="category" nicename="news"><![CDATA[News]]></category>
    <category domain="post_tag" nicename="housing"><![CDATA[Housing]]></category>
  </item>
  <item>
    <title>About Us</title>
    <link>https://example.com/about/</link>
    <content:encoded><![CDATA[<p>Who we are.</p>]]></content:encoded>
    <excerpt:encoded></excerpt:encoded>
    <wp:post_id>3</wp:post_id>
    <wp:post_date>2025-01-02 09:00:00</wp:post_date>
    <wp:post_modified>2025-02-02 09:00:00</wp:post_modified>
    <wp:post_name>about</wp:post_name>
    <wp:status>publish</wp:status>
    <wp:post_parent>0</wp:post_parent>
    <wp:menu_order>2</wp:menu_order>
    <wp:post_type>page</wp:post_type>
  </item>
  <item>
    <title>Secret Draft</title>
    <link>https://example.com/?p=99</link>
    <content:encoded><![CDATA[<p>Not ready.</p>]]></content:encoded>
    <wp:post_id>99</wp:post_id>
    <wp:post_date>2026-07-01 00:00:00</wp:post_date>
    <wp:post_modified>2026-07-01 00:00:00</wp:post_modified>
    <wp:post_name>secret-draft</wp:post_name>
    <wp:status>draft</wp:status>
    <wp:post_type>post</wp:post_type>
  </item>
  <item>
    <title>The Hall</title>
    <link>https://example.com/venue/the-hall/</link>
    <content:encoded><![CDATA[]]></content:encoded>
    <wp:post_id>50</wp:post_id>
    <wp:post_date>2026-01-01 00:00:00</wp:post_date>
    <wp:post_modified>2026-01-01 00:00:00</wp:post_modified>
    <wp:post_name>the-hall</wp:post_name>
    <wp:status>publish</wp:status>
    <wp:post_type>tribe_venue</wp:post_type>
    <wp:postmeta>
      <wp:meta_key>_VenueAddress</wp:meta_key>
      <wp:meta_value><![CDATA[123 Main St]]></wp:meta_value>
    </wp:postmeta>
    <wp:postmeta>
      <wp:meta_key>_VenueCity</wp:meta_key>
      <wp:meta_value><![CDATA[San Jose]]></wp:meta_value>
    </wp:postmeta>
    <wp:postmeta>
      <wp:meta_key>_VenueStateProvince</wp:meta_key>
      <wp:meta_value><![CDATA[CA]]></wp:meta_value>
    </wp:postmeta>
  </item>
  <item>
    <title>Monthly Meeting</title>
    <link>https://example.com/event/monthly-meeting/</link>
    <content:encoded><![CDATA[<p>Come along.</p>]]></content:encoded>
    <wp:post_id>77</wp:post_id>
    <wp:post_date>2026-08-01 00:00:00</wp:post_date>
    <wp:post_modified>2026-08-01 00:00:00</wp:post_modified>
    <wp:post_name>monthly-meeting</wp:post_name>
    <wp:status>publish</wp:status>
    <wp:post_type>tribe_events</wp:post_type>
    <category domain="post_tag" nicename="meeting"><![CDATA[Meeting]]></category>
    <wp:postmeta>
      <wp:meta_key>_EventStartDate</wp:meta_key>
      <wp:meta_value><![CDATA[2026-08-15 18:00:00]]></wp:meta_value>
    </wp:postmeta>
    <wp:postmeta>
      <wp:meta_key>_EventEndDate</wp:meta_key>
      <wp:meta_value><![CDATA[2026-08-15 20:00:00]]></wp:meta_value>
    </wp:postmeta>
    <wp:postmeta>
      <wp:meta_key>_EventVenueID</wp:meta_key>
      <wp:meta_value><![CDATA[50]]></wp:meta_value>
    </wp:postmeta>
    <wp:postmeta>
      <wp:meta_key>_EventCost</wp:meta_key>
      <wp:meta_value><![CDATA[Free]]></wp:meta_value>
    </wp:postmeta>
    <wp:postmeta>
      <wp:meta_key>_EventOrganizerID</wp:meta_key>
      <wp:meta_value><![CDATA[60]]></wp:meta_value>
    </wp:postmeta>
  </item>
  <item>
    <title>Membership Committee</title>
    <link>https://example.com/organizer/membership/</link>
    <content:encoded><![CDATA[]]></content:encoded>
    <wp:post_id>60</wp:post_id>
    <wp:post_date>2026-01-01 00:00:00</wp:post_date>
    <wp:post_modified>2026-01-01 00:00:00</wp:post_modified>
    <wp:post_name>membership</wp:post_name>
    <wp:status>publish</wp:status>
    <wp:post_type>tribe_organizer</wp:post_type>
  </item>
</channel>
</rss>`;

const items = parseWxr(WXR);
const byId = (id: number) => items.find((i) => i.id === id)!;

describe("parseWxr", () => {
  test("reads every item", () => {
    expect(items).toHaveLength(6);
  });

  test("extracts core fields", () => {
    const post = byId(12);
    expect(post.type).toBe("post");
    expect(post.title).toBe("Hello World");
    expect(post.slug).toBe("hello-world");
    expect(post.date).toBe("2026-07-24 10:30:00");
    expect(post.link).toBe("https://example.com/2026/07/24/hello-world/");
    expect(post.excerpt).toBe("A short excerpt.");
  });

  test("keeps content RAW — this is the whole point of WXR", () => {
    // Straight quotes and -- survive: wptexturize never ran.
    expect(byId(12).content).toContain(
      `It's a "test" post -- with punctuation.`,
    );
    expect(byId(12).content).not.toContain(RIGHT_SINGLE);
  });

  test("splits categories from tags by @domain", () => {
    expect(byId(12).categories).toEqual(["News"]);
    expect(byId(12).tags).toEqual(["Housing"]);
  });

  test("collects postmeta, including single-entry items", () => {
    expect(byId(77).meta._EventStartDate).toBe("2026-08-15 18:00:00");
    expect(byId(77).meta._EventVenueID).toBe("50");
    expect(byId(50).meta._VenueCity).toBe("San Jose");
  });

  test("does not coerce numeric-looking strings", () => {
    // A slug like "2026" or meta "50" must stay a string.
    expect(byId(77).meta._EventVenueID).toBe("50");
    expect(typeof byId(77).meta._EventVenueID).toBe("string");
  });

  test("returns nothing for junk input rather than throwing", () => {
    expect(parseWxr("<html><body>not wxr</body></html>")).toEqual([]);
  });
});

describe("wxrToFiles", () => {
  const files = wxrToFiles(items);
  const at = (path: string) => files.find((f) => f.path === path);

  test("skips drafts by default, and non-content post types always", () => {
    expect(files.some((f) => f.path.includes("secret-draft"))).toBe(false);
    expect(files.some((f) => f.path.includes("the-hall"))).toBe(false);
    expect(files).toHaveLength(3); // post, page, event
  });

  test("includes drafts when asked", () => {
    const withDrafts = wxrToFiles(items, { includeUnpublished: true });
    const draft = withDrafts.find((f) => f.path.includes("secret-draft"));
    expect(draft).toBeDefined();
    expect(draft!.content).toContain("status: draft");
  });

  test("routes posts to the dated path", () => {
    const post = at("content/posts/2026/2026-07-24-hello-world.md");
    expect(post).toBeDefined();
    expect(post!.content).toContain("title: Hello World");
    expect(post!.content).toContain("path: /2026/07/24/hello-world\n");
  });

  test("mirrors the page URL", () => {
    const page = at("content/pages/about.md");
    expect(page).toBeDefined();
    expect(page!.content).toContain("order: 2");
  });

  test("converts HTML bodies to Markdown", () => {
    const page = at("content/pages/about.md")!;
    expect(page.content).toContain("Who we are.");
    expect(page.content).not.toContain("<p>");
  });

  test("maps Events Calendar meta and resolves the venue by ID", () => {
    const event = at("content/events/2026/monthly-meeting-2026-08-15.md");
    expect(event).toBeDefined();
    // YAML quotes datetimes (they contain a colon) — same shape the build
    // and the events plugin already expect.
    expect(event!.content).toContain("start: '2026-08-15 18:00:00'");
    expect(event!.content).toContain("cost: Free");
    expect(event!.content).toContain("name: The Hall");
    expect(event!.content).toContain("city: San Jose");
    expect(event!.content).toContain("state: CA");
  });

  test("resolves the organizer from its own post type", () => {
    // _EventOrganizerID -> a tribe_organizer item elsewhere in the export.
    const event = at("content/events/2026/monthly-meeting-2026-08-15.md")!;
    expect(event.content).toContain("organizer: Membership Committee");
  });

  test("buckets events by their START year, not the post date", () => {
    // post_date is 2026-08-01 and start is 2026-08-15; same year here, but
    // the path must be derived from _EventStartDate.
    expect(
      at("content/events/2026/monthly-meeting-2026-08-15.md"),
    ).toBeDefined();
  });

  test("leaves raw punctuation alone by default", () => {
    const post = at("content/posts/2026/2026-07-24-hello-world.md")!;
    expect(post.content).toContain(`It's a "test" post`);
  });

  test("normalize only strips smart quotes the author typed", () => {
    const authored = parseWxr(
      WXR.replace(`It's a "test"`, `It${RIGHT_SINGLE}s a "test"`),
    );
    const [file] = wxrToFiles(authored, { normalize: true }).filter((f) =>
      f.path.includes("hello-world"),
    );
    expect(file!.content).toContain(`It's a "test"`);
  });
});

describe("summarize", () => {
  test("counts by type, separating unpublished", () => {
    expect(summarize(items)).toEqual({
      post: 1,
      "post (draft)": 1,
      page: 1,
      tribe_venue: 1,
      tribe_organizer: 1,
      tribe_events: 1,
    });
  });
});

describe("parseArgs", () => {
  test("finds the file when --out is absent (regression: off-by-one)", () => {
    const { file, outDir } = parseArgs(["export.xml", "--dry-run"]);
    expect(file).toBe("export.xml");
    expect(outDir).toBeUndefined();
  });

  test("finds the file when --out comes first", () => {
    const { file, outDir } = parseArgs(["--out", "build/x", "export.xml"]);
    expect(file).toBe("export.xml");
    expect(outDir).toBe("build/x");
  });

  test("finds the file when --out comes last", () => {
    const { file, outDir } = parseArgs(["export.xml", "--out", "build/x"]);
    expect(file).toBe("export.xml");
    expect(outDir).toBe("build/x");
  });

  test("never mistakes the --out value for the input file", () => {
    expect(parseArgs(["--out", "build/x"]).file).toBeUndefined();
  });

  test("collects flags", () => {
    const { flags } = parseArgs(["e.xml", "--drafts", "--normalize"]);
    expect(flags.has("--drafts")).toBe(true);
    expect(flags.has("--normalize")).toBe(true);
  });
});

describe("deleted content stays deleted", () => {
  const TRASHED = WXR.replace(
    "<wp:status>draft</wp:status>",
    "<wp:status>trash</wp:status>",
  );

  test("never imports trashed items, even with includeUnpublished", () => {
    const trashed = parseWxr(TRASHED);
    const files = wxrToFiles(trashed, { includeUnpublished: true });
    expect(files.some((f) => f.path.includes("secret-draft"))).toBe(false);
  });
});

describe("path derivation never loses items", () => {
  const noSlug = WXR.replace(
    "<wp:post_name>secret-draft</wp:post_name>",
    "<wp:post_name></wp:post_name>",
  );

  test("derives a slug from the title when post_name is empty", () => {
    // Real drafts have no post_name; these all became ".md" and clobbered
    // each other.
    const files = wxrToFiles(parseWxr(noSlug), { includeUnpublished: true });
    expect(files.some((f) => f.path.endsWith("/.md"))).toBe(false);
    expect(files.some((f) => f.path.includes("secret-draft"))).toBe(true);
  });

  test("does not collapse permalink-less items onto index.md", () => {
    // WP emits ?p=123 or the site root for unpublished items.
    const queryLink = WXR.replace(
      "<link>https://example.com/about/</link>",
      "<link>https://example.com/?page_id=3</link>",
    );
    const files = wxrToFiles(parseWxr(queryLink));
    expect(files.some((f) => f.path === "content/pages/index.md")).toBe(false);
    expect(files.some((f) => f.path === "content/pages/about.md")).toBe(true);
  });

  test("produces unique paths for the whole fixture", () => {
    const files = wxrToFiles(parseWxr(WXR), { includeUnpublished: true });
    expect(new Set(files.map((f) => f.path)).size).toBe(files.length);
  });
});

describe("media", () => {
  test("maps an uploads URL into our own /media tree", () => {
    expect(mediaPathFor("https://x.com/wp-content/uploads/2024/03/a.jpg")).toBe(
      "/media/2024/03/a.jpg",
    );
    // Query strings (cache busters) must not end up in the filename.
    expect(mediaPathFor("https://x.com/wp-content/uploads/a.png?v=2")).toBe(
      "/media/a.png",
    );
    // Keeps the year/month dirs: WP only guarantees uniqueness within them.
    expect(
      mediaPathFor("https://x.com/wp-content/uploads/2024/03/logo.png"),
    ).not.toBe("/media/logo.png");
  });

  test("falls back to the basename for non-uploads URLs", () => {
    expect(mediaPathFor("https://x.com/files/report.pdf")).toBe(
      "/media/report.pdf",
    );
  });

  test("rewrites every upload reference, whatever the host or protocol", () => {
    const body = [
      '<img src="https://old.com/wp-content/uploads/2024/03/a.jpg">',
      '<img src="//old.com/wp-content/uploads/b.png">',
      "[link](http://old.com/wp-content/uploads/2023/01/c.pdf)",
    ].join("\n");
    const out = rewriteMedia(body, "https://old.com");
    expect(out).not.toContain("wp-content/uploads");
    expect(out).toContain("/media/2024/03/a.jpg");
    expect(out).toContain("/media/b.png");
    expect(out).toContain("/media/2023/01/c.pdf");
  });

  test("leaves unrelated URLs alone", () => {
    const body = "See https://example.com/about/ and /media/x.png";
    expect(rewriteMedia(body, "https://old.com")).toBe(body);
  });

  test("collects each attachment once, with its destination", () => {
    const withMedia = WXR.replace(
      "</channel>",
      `<item>
        <title>Photo</title>
        <link>https://example.com/photo/</link>
        <wp:post_id>900</wp:post_id>
        <wp:post_date>2026-01-01 00:00:00</wp:post_date>
        <wp:post_name>photo</wp:post_name>
        <wp:status>inherit</wp:status>
        <wp:post_type>attachment</wp:post_type>
        <wp:attachment_url>https://example.com/wp-content/uploads/2026/01/photo.jpg</wp:attachment_url>
      </item></channel>`,
    );
    const assets = collectAssets(parseWxr(withMedia));
    expect(assets).toEqual([
      {
        url: "https://example.com/wp-content/uploads/2026/01/photo.jpg",
        path: "public/media/2026/01/photo.jpg",
      },
    ]);
  });
});

describe("referenced media (not the whole library)", () => {
  test("reads the site URL from the export", () => {
    const withBase = WXR.replace(
      "<title>Example Site</title>",
      "<title>Example Site</title><wp:base_site_url>https://example.com/</wp:base_site_url>",
    );
    expect(parseSiteUrl(withBase)).toBe("https://example.com");
    expect(parseSiteUrl(WXR)).toBe("");
  });

  test("maps a /media/ reference back to its source URL", () => {
    const files = [
      { path: "content/pages/a.md", content: "![x](/media/2024/03/a.jpg)" },
    ];
    expect(collectReferencedAssets(files, "https://example.com")).toEqual([
      {
        url: "https://example.com/wp-content/uploads/2024/03/a.jpg",
        path: "public/media/2024/03/a.jpg",
        referencedBy: ["content/pages/a.md"],
      },
    ]);
  });

  test("picks up resized variants the attachment list never contains", () => {
    // The real gap: content points at photo-1024x768.jpg while
    // wp:attachment_url only ever lists photo.jpg.
    const files = [
      {
        path: "p.md",
        content: '<img src="/media/2020/06/header-1024x337.png">',
      },
    ];
    const [asset] = collectReferencedAssets(files, "https://example.com");
    expect(asset!.url).toContain("header-1024x337.png");
  });

  test("counts each asset once and strips trailing punctuation", () => {
    const files = [
      { path: "a.md", content: "See /media/x.png, and /media/x.png." },
    ];
    expect(collectReferencedAssets(files, "https://e.com")).toHaveLength(1);
  });
});

describe("fetch-media arguments", () => {
  test("parses the size cap and never eats the input file", () => {
    const a = parseMediaArgs(["export.xml", "--max-mib", "5", "--drafts"]);
    expect(a.file).toBe("export.xml");
    expect(a.maxMib).toBe(5);
    expect(a.flags.has("--drafts")).toBe(true);
  });

  test("handles every option together in any order", () => {
    const a = parseMediaArgs([
      "--out",
      "build/x",
      "--limit",
      "3",
      "e.xml",
      "--max-mib",
      "25",
    ]);
    expect(a.file).toBe("e.xml");
    expect(a.outDir).toBe("build/x");
    expect(a.limit).toBe(3);
    expect(a.maxMib).toBe(25);
  });

  test("records which content references an asset", () => {
    const files = [
      { path: "a.md", content: "/media/x.png" },
      { path: "b.md", content: "/media/x.png" },
    ];
    const [asset] = collectReferencedAssets(files, "https://e.com");
    expect(asset!.referencedBy).toEqual(["a.md", "b.md"]);
  });
});

describe("only the migrated site's uploads are localized", () => {
  const OWN = "https://mysite.org";

  test("rewrites this site's uploads", () => {
    const body = '<img src="https://mysite.org/wp-content/uploads/a.jpg">';
    expect(rewriteMedia(body, OWN)).toContain("/media/a.jpg");
  });

  test("ignores www vs bare host", () => {
    const body = '<img src="https://www.mysite.org/wp-content/uploads/a.jpg">';
    expect(rewriteMedia(body, OWN)).toContain("/media/a.jpg");
  });

  test("LEAVES OTHER SITES ALONE", () => {
    // Regression: rewriting every wp-content/uploads URL pointed two
    // documents hosted by other organisations at our own domain, where they
    // 404'd. Someone else's file is not ours to serve.
    const body =
      "[report](https://www.other.example/wp-content/uploads/2014/01/r.pdf)";
    expect(rewriteMedia(body, OWN)).toBe(body);
  });

  test("still localizes root-relative uploads, which are always ours", () => {
    const body = '<img src="/wp-content/uploads/2020/06/x.png">';
    expect(rewriteMedia(body, OWN)).toContain("/media/2020/06/x.png");
  });

  test("with no site URL, only root-relative uploads are touched", () => {
    const external = "https://other.org/wp-content/uploads/a.jpg";
    expect(rewriteMedia(external, "")).toBe(external);
    expect(rewriteMedia("/wp-content/uploads/a.jpg", "")).toBe("/media/a.jpg");
  });
});

describe("original archiving arguments", () => {
  test("parses --archive without swallowing the input file", () => {
    const a = parseMediaArgs(["e.xml", "--archive", "originals"]);
    expect(a.file).toBe("e.xml");
    expect(a.archive).toBe("originals");
  });

  test("archiving is opt-OUT, never opt-in", () => {
    // The originals cannot be re-fetched once WordPress is retired, so the
    // safe default has to be keeping them.
    expect(parseMediaArgs(["e.xml"]).flags.has("--no-archive")).toBe(false);
    expect(
      parseMediaArgs(["e.xml", "--no-archive"]).flags.has("--no-archive"),
    ).toBe(true);
  });
});
