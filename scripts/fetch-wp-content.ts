/**
 * WordPress migration tool — NOT part of the build or runtime.
 *
 * Pulls all pages, posts, and events out of an existing WordPress site via its
 * public REST APIs and writes them into the repo as committed, per-item
 * Markdown files with YAML frontmatter:
 *
 *   content/posts/<year>/<date>-<slug>.md      (frontmatter + Markdown body)
 *   content/events/<year>/<path-key>.md        (bucketed by start-date year)
 *   content/pages/<url-path>.md                (mirrors the page URL path)
 *
 * Events require The Events Calendar plugin (tribe/events/v1 API); sites
 * without it simply migrate zero events.
 *
 * One file per item means new content is a new file (no shared-file merge
 * conflicts, no unbounded growth). This is the source of truth; the build
 * (scripts/build-content.ts) assembles these into the JSON the app imports.
 * The built site reads only local files — never WordPress — so WP can retire.
 *
 * Usage (re-runnable; clears + rewrites the three content dirs to re-sync):
 *   bun run migrate https://example.com
 *   WP_SITE=https://example.com bun run migrate
 *
 * AUTHENTICATED MODE (recommended). Unauthenticated, the REST API only exposes
 * `content.rendered` — the output of the_content filters, which means
 * `wptexturize` has already replaced straight quotes with curly ones, `--`
 * with dashes, and `...` with an ellipsis. Migrating that bakes WordPress's
 * RENDER-time typography into what becomes your SOURCE of truth.
 *
 * Supply an Application Password (WP 5.6+: Users -> Profile -> Application
 * Passwords) and this fetches `context=edit`, which adds `content.raw` — the
 * unfiltered post_content, i.e. what the author actually typed:
 *
 *   WP_USER=jane WP_APP_PASSWORD='xxxx xxxx xxxx xxxx xxxx xxxx' \
 *     bun run migrate https://example.com
 *
 * Use `bun run scripts/compare-wp-raw.ts` first to measure whether raw and
 * rendered actually differ on a given site before committing to a migration.
 *
 * Raw API responses are cached under content/.raw/ (gitignored) for debugging.
 */

import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import matter from "gray-matter";
import { fixText } from "./check-chars";
import { canonicalPath } from "../webpress/paths";
import { htmlToMarkdown, looksLikeHtml } from "./html-to-md";

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const siteArg = args.find((a) => !a.startsWith("--")) ?? process.env.WP_SITE;
if (!siteArg) {
  console.error(
    "fetch-wp-content: no WordPress site given.\n\n" +
      "Usage:\n" +
      "  bun run migrate <https://your-wordpress-site.example> [--normalize]\n" +
      "  WP_SITE=https://your-wordpress-site.example bun run migrate\n\n" +
      "The site must expose the public WordPress REST API (/wp-json/wp/v2/).\n" +
      "  --normalize  undo WordPress's render-time typography (see header)",
  );
  process.exit(1);
}
const SITE = siteArg.replace(/\/+$/, "");
const CONTENT = join(import.meta.dirname, "..", "content");
const RAW = join(CONTENT, ".raw");
const UA = "webpress-migration/1.0 (WordPress content export)";

/**
 * `--normalize`: undo WordPress's render-time typography on the way in, so
 * the migrated Markdown holds plain ASCII quotes and the typography plugin
 * re-applies the pretty forms at build time. Without an Application Password
 * this is the only way to avoid inheriting wptexturize's output as source.
 *
 * Not perfectly lossless, and the losses are measured rather than guessed
 * (see scripts/normalize-import.test.ts): word-leading apostrophes like
 * 'til and rock 'n' roll come back as OPENING quotes, and feet/inches
 * (5'10") render as quotes rather than true primes. Decades ('90s) are fine —
 * smartypants special-cases them. All rare in site copy; if a site leans on
 * them, migrate authenticated and keep the raw source instead.
 */
const NORMALIZE = flags.has("--normalize") || process.env.WP_NORMALIZE === "1";

/** Applied to every body, title, and excerpt when --normalize is on. */
const normalize = (s: string) => (NORMALIZE ? fixText(s) : s);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Application Password auth. Both vars must be set; the password is the
 * space-separated string WordPress shows once at creation (spaces optional).
 * Credentials come from the environment only — never a file in the repo.
 */
const WP_USER = process.env.WP_USER;
const WP_APP_PASSWORD = process.env.WP_APP_PASSWORD;
export const AUTHENTICATED = Boolean(WP_USER && WP_APP_PASSWORD);

const authHeaders: Record<string, string> = AUTHENTICATED
  ? {
      authorization:
        "Basic " +
        Buffer.from(
          `${WP_USER}:${WP_APP_PASSWORD!.replace(/\s+/g, "")}`,
        ).toString("base64"),
    }
  : {};

async function getJson<T>(url: string): Promise<{ data: T; res: Response }> {
  const res = await fetch(url, {
    headers: { "user-agent": UA, ...authHeaders },
  });
  if (!res.ok) {
    const hint =
      res.status === 401 || res.status === 403
        ? " (check WP_USER / WP_APP_PASSWORD, and that the account can edit)"
        : "";
    throw new Error(`${res.status} ${res.statusText} for ${url}${hint}`);
  }
  const data = (await res.json()) as T;
  await sleep(150);
  return { data, res };
}

function stripHtml(s: string): string {
  return s
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) =>
      String.fromCodePoint(parseInt(n, 16)),
    )
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&nbsp;/g, " ");
}

/** Live URL -> site-relative path, e.g. "/about" (see webpress/paths.ts). */
function pathOf(link: string): string {
  try {
    return canonicalPath(new URL(link).pathname);
  } catch {
    return canonicalPath(link);
  }
}

/** Drop null/undefined/"" so frontmatter stays clean. */
function clean<T extends Record<string, unknown>>(obj: T): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === null || v === undefined || v === "") continue;
    out[k] = v;
  }
  return out as Partial<T>;
}

/** Write a Markdown file (frontmatter + body), creating parent dirs. WP hands
 * us rendered HTML; store real Markdown (see html-to-md.ts). */
/** Deep-normalize every string in a frontmatter object (venue names, etc). */
function normalizeDeep(value: unknown): unknown {
  if (typeof value === "string") return normalize(value);
  if (Array.isArray(value)) return value.map(normalizeDeep);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, normalizeDeep(v)]),
    );
  }
  return value;
}

async function writeMd(
  relPath: string,
  data: Record<string, unknown>,
  body: string,
) {
  const md = looksLikeHtml(body) ? htmlToMarkdown(body) : body.trim();
  const full = join(CONTENT, relPath);
  await mkdir(dirname(full), { recursive: true });
  // Single choke point for --normalize: covers pages, posts, events, and
  // nested frontmatter like venue names.
  const frontmatter = normalizeDeep(clean(data)) as Record<string, unknown>;
  await writeFile(full, matter.stringify(`\n${normalize(md)}\n`, frontmatter));
}

async function writeRaw(name: string, value: unknown) {
  await mkdir(RAW, { recursive: true });
  await writeFile(join(RAW, name), JSON.stringify(value, null, 2) + "\n");
}

// ---- WordPress pages & posts (wp/v2) ----------------------------------------

interface WpItem {
  id: number;
  date: string;
  modified: string;
  slug: string;
  link: string;
  // `raw` is present only with context=edit (authenticated). It is the
  // unfiltered post_content/title/excerpt straight out of the database.
  title: { rendered: string; raw?: string };
  content: { rendered: string; raw?: string };
  excerpt: { rendered: string; raw?: string };
  parent?: number;
  menu_order?: number;
  featured_media: number;
  _embedded?: {
    "wp:featuredmedia"?: { source_url?: string }[];
    "wp:term"?: { name: string; taxonomy: string }[][];
  };
}

async function fetchWpType(type: "pages" | "posts") {
  const all: WpItem[] = [];
  let page = 1;
  let totalPages = 1;
  do {
    const context = AUTHENTICATED ? "&context=edit" : "";
    const url = `${SITE}/wp-json/wp/v2/${type}?per_page=100&page=${page}&_embed=wp:featuredmedia,wp:term${context}`;
    const { data, res } = await getJson<WpItem[]>(url);
    totalPages = Number(res.headers.get("x-wp-totalpages") ?? "1");
    all.push(...data);
    console.log(`  ${type}: page ${page}/${totalPages} (+${data.length})`);
    page++;
  } while (page <= totalPages);
  await writeRaw(`${type}.json`, all);
  return all;
}

/**
 * Prefer the author's unfiltered source over WordPress's rendered output, so
 * render-time transforms (wptexturize et al) don't get baked into our source.
 * `raw` is only present when authenticated.
 */
function bodyOf(item: WpItem): string {
  return item.content.raw ?? item.content.rendered;
}

/** Titles come back entity-encoded when rendered; `raw` is already plain. */
function titleOf(item: WpItem): string {
  return item.title.raw ?? decodeEntities(item.title.rendered);
}

/**
 * A manual excerpt lives in `raw`; when the author never wrote one it is
 * empty and WordPress auto-generates `rendered` from the body.
 */
function excerptOf(item: WpItem): string {
  const raw = item.excerpt.raw?.trim();
  if (raw) return stripHtml(raw);
  return stripHtml(decodeEntities(item.excerpt.rendered));
}

/** "/about" -> "about", "/" -> "index", "/a/b" -> "a/b" */
function pageFileKey(path: string): string {
  const trimmed = path.replace(/^\/+|\/+$/g, "");
  return trimmed === "" ? "index" : trimmed;
}

async function writePage(p: WpItem) {
  const path = pathOf(p.link);
  await writeMd(
    `pages/${pageFileKey(path)}.md`,
    {
      id: p.id,
      slug: p.slug,
      path,
      title: titleOf(p),
      modified: p.modified,
      parent: p.parent || undefined,
      order: p.menu_order || undefined,
      featuredImage: p._embedded?.["wp:featuredmedia"]?.[0]?.source_url,
    },
    bodyOf(p),
  );
}

async function writePost(p: WpItem) {
  const path = pathOf(p.link);
  const terms = (p._embedded?.["wp:term"] ?? []).flat();
  const year = p.date.slice(0, 4);
  await writeMd(
    `posts/${year}/${p.date.slice(0, 10)}-${p.slug}.md`,
    {
      id: p.id,
      slug: p.slug,
      path,
      title: titleOf(p),
      date: p.date,
      modified: p.modified,
      excerpt: excerptOf(p),
      categories: terms
        .filter((t) => t.taxonomy === "category")
        .map((t) => t.name),
      tags: terms.filter((t) => t.taxonomy === "post_tag").map((t) => t.name),
      featuredImage: p._embedded?.["wp:featuredmedia"]?.[0]?.source_url,
    },
    bodyOf(p),
  );
}

// ---- The Events Calendar (tribe/events/v1) ----------------------------------

interface TribeEvent {
  id: number;
  slug: string;
  url: string;
  title: string;
  description: string;
  excerpt: string;
  start_date: string;
  end_date: string;
  all_day: boolean;
  timezone: string;
  cost: string;
  website: string;
  is_virtual: boolean;
  virtual_url: string | null;
  venue?:
    | {
        venue?: string;
        address?: string;
        city?: string;
        state?: string;
        zip?: string;
      }
    | unknown[];
  organizer?: { organizer?: string }[] | unknown[];
  categories?: { name: string }[];
  image?: { url?: string } | false;
}

async function fetchEvents() {
  const all: TribeEvent[] = [];
  let page = 1;
  let totalPages = 1;
  const base = `${SITE}/wp-json/tribe/events/v1/events?per_page=50&start_date=2015-01-01%2000:00:00`;
  do {
    const { data } = await getJson<{
      events: TribeEvent[];
      total_pages: number;
    }>(`${base}&page=${page}`);
    totalPages = data.total_pages ?? 1;
    all.push(...(data.events ?? []));
    console.log(
      `  events: page ${page}/${totalPages} (+${data.events?.length ?? 0})`,
    );
    page++;
  } while (page <= totalPages);
  await writeRaw("events.json", all);
  return all;
}

/** "/event/foo/2026-07-20" -> "foo-2026-07-20" (unique per instance). */
function eventFileKey(path: string): string {
  return path
    .replace(/^\/event\//, "")
    .replace(/^\/+|\/+$/g, "")
    .replace(/\//g, "-");
}

async function writeEvent(e: TribeEvent) {
  const path = pathOf(e.url);
  const venue = !Array.isArray(e.venue) && e.venue ? e.venue : undefined;
  const organizer =
    Array.isArray(e.organizer) && e.organizer.length
      ? (e.organizer[0] as { organizer?: string })
      : undefined;
  const year = e.start_date.slice(0, 4);
  await writeMd(
    `events/${year}/${eventFileKey(path)}.md`,
    {
      id: e.id,
      slug: e.slug,
      path,
      title: decodeEntities(e.title),
      start: e.start_date,
      end: e.end_date,
      allDay: e.all_day,
      timezone: e.timezone,
      cost: e.cost || undefined,
      website: e.website || undefined,
      isVirtual: e.is_virtual,
      virtualUrl: e.virtual_url || undefined,
      venue: venue?.venue
        ? clean({
            name: decodeEntities(venue.venue),
            address: venue.address,
            city: venue.city,
            state: venue.state,
            zip: venue.zip,
          })
        : undefined,
      organizer: organizer?.organizer
        ? decodeEntities(organizer.organizer)
        : undefined,
      categories: (e.categories ?? []).map((c) => c.name),
      image: !e.image ? undefined : e.image.url,
    },
    e.description || "",
  );
}

// ---- main -------------------------------------------------------------------

console.log(`Migrating content from ${SITE}`);
console.log(
  AUTHENTICATED
    ? "  source: content.raw (authenticated, context=edit) — the author's own text"
    : "  source: content.rendered (unauthenticated) — WordPress render output;\n" +
        "          set WP_USER/WP_APP_PASSWORD to migrate the unfiltered source",
);
if (NORMALIZE) {
  console.log(
    "  --normalize: undoing render-time typography (curly quotes -> ASCII)",
  );
}

// Clear the source dirs so a re-sync doesn't leave stale (deleted) items.
for (const dir of ["pages", "posts", "events"]) {
  await rm(join(CONTENT, dir), { recursive: true, force: true });
}

console.log("Fetching pages…");
const pages = await fetchWpType("pages");
for (const p of pages) await writePage(p);

console.log("Fetching posts…");
const posts = await fetchWpType("posts");
for (const p of posts) await writePost(p);

console.log("Fetching events…");
const events = await fetchEvents();

// Multiple recurring-event records can resolve to one public URL; one URL = one
// page. Collapse by path (stable: lowest id wins) so we don't write ambiguous
// duplicate files.
const byPath = new Map<string, TribeEvent>();
for (const e of events) {
  const p = pathOf(e.url);
  const cur = byPath.get(p);
  if (!cur || e.id < cur.id) byPath.set(p, e);
}
const uniqueEvents = [...byPath.values()];
for (const e of uniqueEvents) await writeEvent(e);
const collapsed = events.length - uniqueEvents.length;
if (collapsed) console.log(`  collapsed ${collapsed} duplicate event URLs`);

console.log(
  `\nDone. Wrote ${pages.length} pages, ${posts.length} posts, ` +
    `${uniqueEvents.length} events (of ${events.length} records)` +
    `\nas per-item Markdown under ${CONTENT}\\{pages,posts,events}`,
);
