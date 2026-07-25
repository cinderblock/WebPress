/**
 * HTML cleanup for rendered content. Kept free of content-data imports (only
 * the tiny site config) so components like Prose can use it without pulling
 * in the full pages/posts JSON.
 *
 * Prepares rendered/migrated HTML for display:
 *  - rewrite absolute links to the site's own origin as site-relative (so the
 *    static site is self-contained and old internal links keep working),
 *  - strip `title=` attributes (never use hover-only tooltips).
 */
import site from "../../content/config/site.json";

const origin = new URL(site.url).host.replace(/^www\./, "");
const originRe = new RegExp(
  `https?://(www\\.)?${origin.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`,
  "g",
);

export function cleanHtml(html: string): string {
  return html
    .replace(originRe, "")
    .replace(/\s+title="[^"]*"/g, "")
    .replace(/\s+title='[^']*'/g, "");
}
