/**
 * Finds links to pages of the site that don't exist.
 *
 * Only links within the site: every one either matches something the site has or
 * it doesn't, with no requests to make. Checking other sites' pages would make
 * saving slow, and would fail whenever they do.
 */

import type { LintFinding } from "webpress/lint";
import { redirects } from "./redirects";
import { isSeriesPath, urlForContentPath } from "./urls";

/** What a site answers to, as far as can be told without building it. */
export interface SiteAddresses {
  /** Every file in the repository. */
  files: string[];
  /** Addresses that no file accounts for (`routes` in webpress.editor.json). */
  routes: string[];
  /** The text of public/_redirects. */
  redirects: string;
  /** Hostnames that are this site, for links written out in full. */
  hosts: string[];
}

interface FoundLink {
  url: string;
  line: number;
  column: number;
}

/** Every link and image in Markdown or HTML that points within the site. */
export function extractLinks(text: string, hosts: string[] = []): FoundLink[] {
  const out: FoundLink[] = [];
  let inFence = false;

  text.split(/\r?\n/).forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      return;
    }
    if (inFence) return;
    const prose = line.replace(/`[^`]*`/g, (code) => " ".repeat(code.length));

    const patterns = [
      /\]\(<?([^)\s>]+)>?(?:\s+["'][^)]*)?\)/g,
      /\b(?:href|src)\s*=\s*["']([^"']+)["']/gi,
    ];
    for (const pattern of patterns)
      for (const m of prose.matchAll(pattern)) {
        const full = /^https?:\/\/([^/?#]+)(.*)$/i.exec(m[1]);
        if (full && !hosts.includes(full[1].toLowerCase())) continue;
        const url = full ? full[2] || "/" : m[1];
        // Not "#section", "mailto:", or "//another.host".
        if (!url.startsWith("/") || url.startsWith("//")) continue;
        out.push({ url, line: i + 1, column: m.index + 1 });
      }
  });
  return out.sort((a, b) => a.line - b.line || a.column - b.column);
}

/** "/about/?x#y" and "/about" are the same page. */
const normalize = (url: string) =>
  decode(url.split(/[?#]/)[0]).replace(/\/+$/, "") || "/";

function decode(url: string): string {
  try {
    return decodeURIComponent(url);
  } catch {
    return url;
  }
}

/** @param known Addresses beyond what `site` gives, from files' frontmatter. */
export function checkLinks(
  text: string,
  site: SiteAddresses,
  known: string[] = [],
): LintFinding[] {
  const urls = new Set(
    [
      "/",
      ...site.routes,
      ...known,
      ...site.files.map(urlForContentPath).filter((u) => u !== null),
      ...site.files
        .filter((f) => f.startsWith("public/"))
        .map((f) => f.slice("public".length)),
    ].map(normalize),
  );
  const series = new Set(
    site.files.filter(isSeriesPath).map((f) => urlForContentPath(f)),
  );
  const resolves = (url: string) => {
    if (urls.has(url) || redirects(site.redirects, url)) return true;
    // Which dates a repeating event has depends on its rule, so any will do.
    const date = /^(\/event\/[^/]+)\/\d{4}-\d{2}-\d{2}$/.exec(url);
    return date !== null && series.has(date[1]);
  };

  const seen = new Set<string>();
  return extractLinks(text, site.hosts).flatMap((link): LintFinding[] => {
    const url = normalize(link.url);
    if (seen.has(url) || resolves(url)) return [];
    seen.add(url);
    const upload = url.startsWith("/wp-content/");
    return [
      {
        ruleId: upload ? "wordpress-upload" : "dead-link",
        // A page can link to one that's still to be written. An upload left
        // behind on the old WordPress site won't turn up by itself.
        level: upload ? "error" : "warn",
        line: link.line,
        column: link.column,
        match: link.url,
        message: upload
          ? `The site doesn't have ${link.url}, an old WordPress upload. Remove the link, or ask whoever runs the site to add the file.`
          : `The site has no page at ${link.url}. Check the link for a typo.`,
      },
    ];
  });
}
