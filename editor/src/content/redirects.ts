/**
 * Keeps a renamed page's old address working, in the site's `public/_redirects`
 * (https://developers.cloudflare.com/workers/static-assets/redirects/).
 */

export const REDIRECTS_PATH = "public/_redirects";

/** The parts of a rule, or null for comments and blank lines. */
function parseRule(line: string) {
  const [source, target, ...rest] = line.trim().split(/\s+/);
  return target && !source.startsWith("#") ? { source, target, rest } : null;
}

const isDynamic = (line: string) => /[*:]/.test(parseRule(line)?.source ?? "");

/**
 * `text` after the page at `from` has moved to `to`.
 *
 * Rules that already pointed at `from` now go straight to `to`, so no visitor is
 * sent through two hops. Rules from `to` are dropped: a redirect wins over a
 * page, so renaming something back to an address it once had would otherwise
 * hide it.
 */
export function moveRedirects(
  text: string,
  from: string,
  to: string,
  {
    published,
    below = false,
  }: {
    /** Whether anyone could have linked to `from`. If not, it needs no rule. */
    published: boolean;
    /** Also move everything under `from`, such as a repeating event's dates. */
    below?: boolean;
  },
): string {
  const replaced = [from, to].flatMap((p) =>
    below ? [p, `${p}/`, `${p}/*`] : [p, `${p}/`],
  );
  const lines = text.trimEnd() ? text.trimEnd().split(/\r?\n/) : [];
  const out = lines.flatMap((line) => {
    const rule = parseRule(line);
    if (!rule) return [line];
    if (replaced.includes(rule.source)) return [];
    const target =
      rule.target === from
        ? to
        : below && rule.target === `${from}/:splat`
          ? `${to}/:splat`
          : rule.target;
    return target === rule.target
      ? [line]
      : [[rule.source, target, ...rule.rest].join(" ")];
  });

  if (published) {
    // Cloudflare counts every rule after the first dynamic one as dynamic, and
    // allows far fewer of those, so plain rules go above it.
    const dynamic = out.findIndex(isDynamic);
    const plain = [`${from} ${to} 301`];
    if (!below) plain.push(`${from}/ ${to} 301`);
    out.splice(dynamic === -1 ? out.length : dynamic, 0, ...plain);
    if (below) out.push(`${from}/* ${to}/:splat 301`);
  }
  return out.length ? `${out.join("\n")}\n` : "";
}

/** Whether a rule in `text` answers `url`. */
export const redirects = (text: string, url: string): boolean =>
  text.split(/\r?\n/).some((line) => {
    const source = parseRule(line)?.source;
    if (!source) return false;
    return source.endsWith("*")
      ? url.startsWith(source.slice(0, -1))
      : source === url;
  });
