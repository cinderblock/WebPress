/**
 * WordPress eXtended RSS (WXR) import — the universal migration path.
 *
 * A WXR file is what WP Admin -> Tools -> Export produces. Two properties
 * make it the best source we have:
 *
 *   1. `<content:encoded>` is RAW `post_content`, straight from the database
 *      and BEFORE `the_content` filters run. No wptexturize, so no curly
 *      quotes baked into what becomes our source of truth.
 *   2. It needs no credentials, no REST API, and no server access. It works
 *      for sites behind a login, sites with the REST API disabled, and sites
 *      that are already switched off.
 *
 * It also carries drafts, every post type, categories, tags, and postmeta —
 * which is where The Events Calendar stores event data.
 *
 * ISOMORPHIC AND PURE: no node:fs, no network. Parsing and conversion return
 * `{path, content}` objects and the CALLER decides what to do with them —
 * the CLI writes files, the browser wizard commits them through the GitHub
 * App. One implementation, both front ends.
 */

import { XMLParser } from "fast-xml-parser";
import matter from "gray-matter";
import { fixText } from "./check-chars";
import { canonicalPath } from "../webpress/paths";
import { htmlToMarkdown, looksLikeHtml } from "./html-to-md";

export interface WxrItem {
  id: number;
  type: string;
  status: string;
  title: string;
  slug: string;
  link: string;
  date: string;
  modified: string;
  parent: number;
  menuOrder: number;
  /** Raw post_content (pre-filter). */
  content: string;
  excerpt: string;
  categories: string[];
  tags: string[];
  /** postmeta, e.g. The Events Calendar's _EventStartDate. */
  meta: Record<string, string>;
  /** Source URL, for attachments only. */
  attachmentUrl: string;
}

export interface ImportFile {
  path: string;
  content: string;
}

export interface ConvertOptions {
  /** Include drafts, pending, and private items. Default: publish only. */
  includeUnpublished?: boolean;
  /**
   * Strip smart quotes / invisible characters (see check-chars). WXR is
   * already raw so this is usually unnecessary — but authors who paste from
   * a word processor put curly quotes in post_content themselves.
   */
  normalize?: boolean;
  /**
   * Origin of the site being migrated. Only uploads on THIS host are pulled
   * local; other sites keep their own URLs. Inferred from the items when
   * omitted.
   */
  siteUrl?: string;
}

const asArray = <T>(v: T | T[] | undefined): T[] =>
  v === undefined ? [] : Array.isArray(v) ? v : [v];

/** WXR values arrive as string | number | boolean, or {"#text": ...}. */
function text(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "object") {
    const inner = (value as Record<string, unknown>)["#text"];
    return inner === undefined ? "" : String(inner);
  }
  return String(value);
}

/** Parse a WXR document into typed items. Accepts the file as a string. */
export function parseWxr(xml: string): WxrItem[] {
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@",
    // Keep values as written: post IDs and dates must not be coerced, and
    // "0123" style slugs must not become numbers.
    parseTagValue: false,
    parseAttributeValue: false,
    trimValues: true,
    // WXR uses namespaced tags (wp:post_id, content:encoded); keep them.
    removeNSPrefix: false,
  });

  const doc = parser.parse(xml) as Record<string, any>;
  const channel = doc?.rss?.channel;
  if (!channel) return [];

  return asArray<Record<string, any>>(channel.item).map((item) => {
    // Categories and tags share the <category> tag, split by @domain.
    const terms = asArray<Record<string, any>>(item.category);
    const named = (domain: string) =>
      terms
        .filter((t) => t["@domain"] === domain)
        .map((t) => text(t))
        .filter(Boolean);

    const meta: Record<string, string> = {};
    for (const m of asArray<Record<string, any>>(item["wp:postmeta"])) {
      const key = text(m["wp:meta_key"]);
      if (key) meta[key] = text(m["wp:meta_value"]);
    }

    return {
      id: Number(text(item["wp:post_id"])) || 0,
      type: text(item["wp:post_type"]),
      status: text(item["wp:status"]),
      title: text(item.title),
      slug: text(item["wp:post_name"]),
      link: text(item.link),
      date: text(item["wp:post_date"]),
      modified: text(item["wp:post_modified"]),
      parent: Number(text(item["wp:post_parent"])) || 0,
      menuOrder: Number(text(item["wp:menu_order"])) || 0,
      content: text(item["content:encoded"]),
      excerpt: text(item["excerpt:encoded"]),
      categories: named("category"),
      tags: named("post_tag"),
      meta,
      attachmentUrl: text(item["wp:attachment_url"]),
    };
  });
}

// ---- Conversion to content files --------------------------------------------

const PUBLISHED = new Set(["publish"]);

/**
 * Statuses that must NEVER be imported, even with `includeUnpublished`.
 * Deleted content staying deleted is not negotiable: a real export turned out
 * to contain 32 trashed events and 7 the-Events-Calendar "ignored" ones, all
 * of which would otherwise have come back from the dead.
 */
const NEVER = new Set([
  "trash",
  "auto-draft",
  "tribe-ignored",
  "spam",
  "request-failed",
]);

/** Title -> URL-safe slug, for items WordPress never assigned a post_name. */
function slugify(title: string): string {
  return title
    .toLowerCase()
    .replace(/['"]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

/**
 * A stable, non-empty slug. Drafts often have an empty `post_name` — without
 * this, every one of them produced a file literally called ".md" and silently
 * overwrote the previous one.
 */
function slugOf(item: WxrItem): string {
  return item.slug || slugify(item.title) || `id-${item.id}`;
}

/**
 * Live URL -> site-relative path, e.g. "/about" (WordPress's trailing slash
 * dropped; see webpress/paths.ts).
 *
 * Unpublished items have no permalink yet: WordPress emits `?p=123` or the
 * bare site root for them, so taking the pathname would collapse all of them
 * onto "/" (measured: six pages colliding on content/pages/index.md). Fall
 * back to the slug whenever the link isn't a real permalink.
 */
function pathOf(link: string, slug: string): string {
  try {
    const url = new URL(link);
    if (url.search || url.pathname === "/") return `/${slug}`;
    return canonicalPath(url.pathname);
  } catch {
    return `/${slug}`;
  }
}

/** "/about" -> "about", "/" -> "index", "/a/b" -> "a/b" */
function pageFileKey(path: string): string {
  const trimmed = path.replace(/^\/+|\/+$/g, "");
  return trimmed === "" ? "index" : trimmed;
}

/**
 * Where a WordPress upload lives once it's ours.
 *
 * `https://site.com/wp-content/uploads/2024/03/photo.jpg` -> `/media/2024/03/photo.jpg`
 *
 * The year/month structure is kept because WordPress guarantees uniqueness
 * only within it — flattening would collide on names like `logo.png`.
 */
export function mediaPathFor(url: string): string {
  const match = url.match(/\/wp-content\/uploads\/(.+)$/);
  if (match) return `/media/${match[1]!.split("?")[0]}`;
  const name = url.split("/").pop()?.split("?")[0] ?? "file";
  return `/media/${name}`;
}

const bareHost = (host: string) => host.replace(/^www\./, "").toLowerCase();

/**
 * Point THIS SITE'S upload references at our own copy. Without this the site
 * keeps hot-linking WordPress, and every image dies the day it's switched off
 * — measured: 67 references across 43 items in one real export.
 *
 * Only the migrated site's own host is rewritten. Other WordPress sites are
 * left completely alone: an earlier version rewrote every `/wp-content/
 * uploads/` URL regardless of host, which silently redirected two documents
 * hosted by OTHER organisations at our own domain, where
 * they 404'd. Someone else's file is not ours to serve.
 */
export function rewriteMedia(text: string, siteUrl: string): string {
  let host = "";
  try {
    host = bareHost(new URL(siteUrl).host);
  } catch {
    // No usable site URL: only root-relative uploads can safely be localized.
  }

  return text.replace(
    /((?:https?:)?\/\/([^\s"')/]+))?\/wp-content\/uploads\/([^\s"')]+)/g,
    (
      full,
      _prefix: string | undefined,
      urlHost: string | undefined,
      rest: string,
    ) => {
      // No host at all means a root-relative URL, which is always ours.
      if (urlHost && (!host || bareHost(urlHost) !== host)) return full;
      return `/media/${rest.split("?")[0]}`;
    },
  );
}

/** An upload to copy across, paired with where it should land. */
export interface Asset {
  /** Original URL on the WordPress site. */
  url: string;
  /** Repo-relative destination, e.g. public/media/2024/03/photo.jpg */
  path: string;
  /**
   * Content files pointing at this asset. Populated for referenced assets so
   * that skipping one (too large, 404) can name exactly what it breaks
   * instead of leaving a silent hole.
   */
  referencedBy?: string[];
}

/** The site's own origin, for turning /media/ paths back into source URLs. */
export function parseSiteUrl(xml: string): string {
  const base = xml.match(
    /<wp:base_site_url>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?<\/wp:base_site_url>/,
  );
  return (base?.[1] ?? "").replace(/\/$/, "");
}

/**
 * The media the CONTENT ACTUALLY USES, which is not the same thing as the
 * media library — in a real export those differed in both directions:
 *
 *   - 231 of 251 library files were referenced by nothing at all (years of
 *     accumulated uploads), so fetching the library wastes ~130 MB.
 *   - 37 referenced files were NOT in the library, because WordPress serves
 *     resized variants (`photo-1024x768.jpg`) while `wp:attachment_url` only
 *     ever lists the original. Fetching only the library would have left
 *     those images broken on the new site.
 *
 * So this scans the converted output for `/media/...` and maps each back to
 * its source URL. That is the set worth downloading.
 */
export function collectReferencedAssets(
  files: ImportFile[],
  siteUrl: string,
): Asset[] {
  const byPath = new Map<string, Asset>();
  const base = siteUrl.replace(/\/$/, "");

  for (const file of files) {
    for (const ref of file.content.match(/\/media\/[^\s"')\]]+/g) ?? []) {
      const path = ref.replace(/[.,)]+$/, "");
      const existing = byPath.get(path);
      if (existing) {
        if (!existing.referencedBy!.includes(file.path)) {
          existing.referencedBy!.push(file.path);
        }
        continue;
      }
      byPath.set(path, {
        url: `${base}/wp-content/uploads/${path.slice("/media/".length)}`,
        path: `public${path}`,
        referencedBy: [file.path],
      });
    }
  }
  return [...byPath.values()];
}

/**
 * Every attachment in the export, with its destination. Returned separately
 * from the content files because fetching them needs the network — the
 * CLI downloads them, and the browser wizard can commit them via the API.
 */
export function collectAssets(items: WxrItem[]): Asset[] {
  const seen = new Set<string>();
  const assets: Asset[] = [];
  for (const item of items) {
    if (item.type !== "attachment" || !item.attachmentUrl) continue;
    if (seen.has(item.attachmentUrl)) continue;
    seen.add(item.attachmentUrl);
    assets.push({
      url: item.attachmentUrl,
      path: `public${mediaPathFor(item.attachmentUrl)}`,
    });
  }
  return assets;
}

/** Drop empty values so frontmatter stays clean. */
function clean(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === null || v === undefined || v === "") continue;
    if (Array.isArray(v) && v.length === 0) continue;
    out[k] = v;
  }
  return out;
}

function toMarkdown(body: string, normalize: boolean, siteUrl: string): string {
  const md = looksLikeHtml(body) ? htmlToMarkdown(body) : body.trim();
  const local = rewriteMedia(md, siteUrl);
  return normalize ? fixText(local) : local;
}

function serialize(
  data: Record<string, unknown>,
  body: string,
  normalize: boolean,
): string {
  const frontmatter = normalize
    ? (JSON.parse(fixText(JSON.stringify(clean(data)))) as Record<
        string,
        unknown
      >)
    : clean(data);
  return matter.stringify(`\n${body}\n`, frontmatter);
}

/**
 * The Events Calendar keeps event details in postmeta, and venues and
 * organizers in separate post types (`tribe_venue`, `tribe_organizer`)
 * referenced by ID.
 */
function venueOf(item: WxrItem, venues: Map<number, WxrItem>) {
  const id = Number(item.meta._EventVenueID);
  const venue = id ? venues.get(id) : undefined;
  if (!venue) return undefined;
  return clean({
    name: venue.title,
    address: venue.meta._VenueAddress,
    city: venue.meta._VenueCity,
    state: venue.meta._VenueStateProvince || venue.meta._VenueState,
    zip: venue.meta._VenueZip,
  });
}

function organizerOf(item: WxrItem, organizers: Map<number, WxrItem>) {
  const id = Number(item.meta._EventOrganizerID);
  return id ? organizers.get(id)?.title : undefined;
}

/**
 * Guarantee every file gets its own path. Two real events shared the slug
 * "intro-101", so without this one silently overwrote the other — the worst
 * possible failure for an importer, because the output still looks fine.
 */
function deduplicate(files: ImportFile[]): ImportFile[] {
  const used = new Set<string>();
  return files.map((file) => {
    if (!used.has(file.path)) {
      used.add(file.path);
      return file;
    }
    // Append a counter before the extension until the path is free.
    const base = file.path.replace(/\.md$/, "");
    let n = 2;
    while (used.has(`${base}-${n}.md`)) n++;
    const path = `${base}-${n}.md`;
    used.add(path);
    return { ...file, path };
  });
}

/**
 * Convert parsed WXR items into the content tree. Returns files rather than
 * writing them, so this runs unchanged in the browser.
 */
export function wxrToFiles(
  items: WxrItem[],
  options: ConvertOptions = {},
): ImportFile[] {
  const { includeUnpublished = false, normalize = false } = options;

  // Fall back to the first real permalink in the export.
  const siteUrl =
    options.siteUrl ||
    items.map((i) => i.link).find((l) => l.startsWith("http")) ||
    "";

  const venues = new Map<number, WxrItem>();
  const organizers = new Map<number, WxrItem>();
  // _thumbnail_id points at an attachment item elsewhere in the export.
  const media = new Map<number, string>();
  for (const item of items) {
    if (item.type === "tribe_venue") venues.set(item.id, item);
    if (item.type === "tribe_organizer") organizers.set(item.id, item);
    if (item.type === "attachment" && item.attachmentUrl) {
      media.set(item.id, mediaPathFor(item.attachmentUrl));
    }
  }

  const featuredImageOf = (item: WxrItem) =>
    media.get(Number(item.meta._thumbnail_id));

  const wanted = items.filter(
    (item) =>
      !NEVER.has(item.status) &&
      (includeUnpublished || PUBLISHED.has(item.status)),
  );

  const files: ImportFile[] = [];

  for (const item of wanted) {
    const body = toMarkdown(item.content, normalize, siteUrl);
    const slug = slugOf(item);
    const path = pathOf(item.link, slug);

    if (item.type === "page") {
      files.push({
        path: `content/pages/${pageFileKey(path)}.md`,
        content: serialize(
          {
            id: item.id,
            slug,
            path,
            title: item.title,
            modified: item.modified,
            featuredImage: featuredImageOf(item),
            parent: item.parent || undefined,
            order: item.menuOrder || undefined,
            status: item.status === "publish" ? undefined : item.status,
          },
          body,
          normalize,
        ),
      });
      continue;
    }

    if (item.type === "post") {
      const year = item.date.slice(0, 4);
      files.push({
        path: `content/posts/${year}/${item.date.slice(0, 10)}-${slug}.md`,
        content: serialize(
          {
            id: item.id,
            slug,
            path,
            title: item.title,
            date: item.date,
            modified: item.modified,
            excerpt: item.excerpt,
            featuredImage: featuredImageOf(item),
            categories: item.categories,
            tags: item.tags,
            status: item.status === "publish" ? undefined : item.status,
          },
          body,
          normalize,
        ),
      });
      continue;
    }

    if (item.type === "tribe_events") {
      const start = item.meta._EventStartDate ?? item.date;
      const year = start.slice(0, 4);
      files.push({
        path: `content/events/${year}/${slug}-${start.slice(0, 10)}.md`,
        content: serialize(
          {
            id: item.id,
            slug,
            path,
            title: item.title,
            start,
            end: item.meta._EventEndDate,
            allDay: item.meta._EventAllDay === "yes" ? true : undefined,
            timezone: item.meta._EventTimezone,
            cost: item.meta._EventCost,
            website: item.meta._EventURL,
            isVirtual: item.meta._VirtualEvent === "yes" ? true : undefined,
            virtualUrl: item.meta._VirtualURL,
            venue: venueOf(item, venues),
            organizer: organizerOf(item, organizers),
            image: featuredImageOf(item),
            categories: item.categories,
            status: item.status === "publish" ? undefined : item.status,
          },
          body,
          normalize,
        ),
      });
      continue;
    }

    // Attachments, venues, organizers, nav_menu_item, revisions: skipped.
  }

  return deduplicate(files);
}

/** Human-readable summary for the wizard's preview step. */
export function summarize(items: WxrItem[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of items) {
    const key =
      item.status === "publish" ? item.type : `${item.type} (${item.status})`;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}
