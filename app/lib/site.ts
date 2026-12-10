/**
 * Site identity, navigation, and socials.
 *
 * The editable DATA lives in committed config files under `content/config/`
 * (so the in-browser editor can round-trip it, and edits are traceable in
 * git). This module just types that data. Structure and layout stay in code —
 * only the lists/values are content.
 */

import type { MetaDescriptor } from "react-router";
import siteData from "../../content/config/site.json";
import socialsData from "../../content/config/socials.json";
import navData from "../../content/config/navigation.json";

export interface SiteInfo {
  name: string;
  tagline: string;
  description: string;
  /** Canonical production origin, e.g. "https://example.com". */
  url: string;
  /** IANA timezone events are entered in, e.g. "America/Los_Angeles". */
  timezone: string;
}
export const SITE = siteData as SiteInfo;

export interface Social {
  label: string;
  href: string;
}
export const SOCIALS = socialsData as Social[];

export interface NavLink {
  label: string;
  to: string;
}
export interface NavGroup {
  label: string;
  to?: string;
  children?: NavLink[];
}

/**
 * Primary nav, straight from content/config/navigation.json — a menu tree of
 * groups with optional dropdown children (WordPress-menu-like, but in git).
 */
export const NAV = navData as NavGroup[];

/**
 * A page's title, description, canonical link, and social cards (Open Graph
 * and Twitter, with the image from `bun run icons`). Canonical URLs use
 * `url` from content/config/site.json, the production origin, even on branch
 * previews.
 */
export function pageMeta({
  title,
  description,
  path,
  type = "website",
}: {
  title: string;
  description: string;
  /** The page's path, starting with "/". Omit it for the 404. */
  path?: string;
  /** og:type. */
  type?: string;
}): MetaDescriptor[] {
  const origin = SITE.url.replace(/\/$/, "");
  // Every prerendered page is <path>/index.html, which Cloudflare serves at
  // <path>/ ("html_handling" in wrangler.jsonc), so that is the canonical URL.
  const url =
    path === undefined
      ? undefined
      : `${origin}${path.endsWith("/") ? path : `${path}/`}`;
  const image = `${origin}/og.png`;
  return [
    { title },
    { name: "description", content: description },
    ...(url
      ? [
          { tagName: "link", rel: "canonical", href: url },
          { property: "og:url", content: url },
        ]
      : []),
    { property: "og:type", content: type },
    { property: "og:site_name", content: SITE.name },
    { property: "og:title", content: title },
    { property: "og:description", content: description },
    { property: "og:image", content: image },
    { property: "og:image:width", content: "1200" },
    { property: "og:image:height", content: "630" },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:title", content: title },
    { name: "twitter:description", content: description },
    { name: "twitter:image", content: image },
  ];
}
