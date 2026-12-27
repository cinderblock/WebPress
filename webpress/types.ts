/**
 * The WebPress plugin surface.
 *
 * A plugin is a plain object (usually returned by a factory function so it can
 * take options) registered in webpress.config.ts. Everything here is
 * DECLARATIVE DATA or PURE FUNCTIONS — the kernel does all filesystem work.
 * That matters: webpress.config.ts is imported by app/routes.ts and
 * react-router.config.ts, which are evaluated by the build tooling, so a
 * plugin module that reached for node:fs at import time would break them.
 */

import type { PluggableList } from "unified";

/** content/config/site.json, with SITE_URL applied. */
export interface SiteConfig {
  name: string;
  tagline: string;
  description: string;
  url: string;
  timezone: string;
}

/** One parsed source file: frontmatter plus its body rendered to HTML. */
export interface RawDoc {
  /** Source path relative to the collection dir, e.g. "2026/hello.md". */
  file: string;
  data: Record<string, unknown>;
  html: string;
}

export interface CollectionContext {
  site: SiteConfig;
  /** Canonical origin, no trailing slash (SITE_URL env wins over site.url). */
  siteUrl: string;
  /** Build date as YYYY-MM-DD — use this instead of new Date() so a
   *  collection's output is a pure function of its inputs. */
  today: string;
  /** Plain-text excerpt from rendered HTML. */
  excerpt(html: string, length?: number): string;
}

/** A URL to prerender, optionally with a sitemap lastmod. */
export interface PathEntry {
  path: string;
  lastmod?: string;
}

/**
 * A content collection: one `content/<dir>` tree in, one or more generated
 * JSON files out.
 */
export interface Collection<T = unknown> {
  /** Identifier, also the default output filename (`<name>.json`). */
  name: string;
  /** Directory under content/ to read recursively for .md files. */
  dir: string;
  /**
   * Map one source doc to zero or more records. Returning an array is how
   * expansion works (e.g. a recurring event series → dated instances).
   */
  transform(doc: RawDoc, ctx: CollectionContext): T | T[] | null;
  /** Comparator for the emitted records. */
  sort?(a: T, b: T): number;
  /**
   * Generated files for this collection, as filename → JSON value. Defaults
   * to `{ "<name>.json": records }`. Override to emit slim indexes or to
   * filter what ships (e.g. upcoming events only).
   */
  output?(records: T[], ctx: CollectionContext): Record<string, unknown>;
  /** URLs these records should be prerendered at (and listed in the sitemap). */
  paths?(records: T[], ctx: CollectionContext): (string | PathEntry)[];
}

/** A React Router route contributed by a plugin. */
export interface PluginRoute {
  /** URL pattern in React Router syntax. Omit when `index` is true. */
  path?: string;
  /** Register as the index (`/`) route. */
  index?: boolean;
  /** Component file: absolute (see `filesNextTo`), or relative to the site root. */
  file: string;
  /** Literal URLs to prerender for this route. */
  prerender?: string[];
}

/**
 * Registers a collection as path-addressable documents rendered by the
 * kernel's document route (the `*` splat). The component receives one record
 * and renders it; the kernel handles resolution and the 404.
 */
export interface DocumentSource {
  /** Collection name whose records carry `path`, `title`, and `html`. */
  collection: string;
  /** Generated JSON file holding those records (defaults to `<collection>.json`). */
  file?: string;
  /** Component file: absolute (see `filesNextTo`), or relative to the site root. */
  component: string;
}

/**
 * A component a plugin contributes into a named slot in the theme (the home
 * page's "home" slot today). This is what makes plugins genuinely removable:
 * without it, the theme would have to import plugin data directly and every
 * removal would mean editing the theme.
 */
export interface SectionSource {
  /** Theme slot to render into. Defaults to "home". */
  slot?: string;
  /** Component file: absolute (see `filesNextTo`), or relative to the site root. */
  component: string;
  /** Ascending sort within the slot. Defaults to 100. */
  order?: number;
}

/** Everything a plugin can see once all collections have been built. */
export interface BuildContext {
  site: SiteConfig;
  siteUrl: string;
  today: string;
  /** Collection name → its records. */
  collections: Record<string, unknown[]>;
  /** Every prerendered URL, from all collections and routes. */
  paths: PathEntry[];
}

/** A file to write, at a path relative to the repo root. */
export interface EmittedFile {
  path: string;
  content: string;
}

export interface WebPressPlugin {
  name: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- plugins own
  // their own record types; the kernel only moves them around opaquely.
  collections?: Collection<any>[];
  /** Extra remark/rehype plugins for the shared markdown processor. */
  markdown?: { remark?: PluggableList; rehype?: PluggableList };
  routes?: PluginRoute[];
  documents?: DocumentSource[];
  /** Components rendered into the theme's slots (e.g. the home page). */
  sections?: SectionSource[];
  /** Derive additional build outputs (sitemap, feeds, search indexes, …). */
  emit?(ctx: BuildContext): EmittedFile[] | Promise<EmittedFile[]>;
}

export interface WebPressConfig {
  plugins: WebPressPlugin[];
}
