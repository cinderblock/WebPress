/**
 * Measure whether a WordPress site's RAW content differs from its RENDERED
 * content — before committing to a migration strategy.
 *
 * The question this answers: WordPress runs `wptexturize` at render time,
 * turning straight quotes curly, `--` into dashes and `...` into an ellipsis.
 * Migrating `content.rendered` therefore bakes render-time typography into
 * what becomes your source of truth. Fetching `content.raw` avoids that —
 * BUT only if the author typed ASCII in the first place. Plenty of sites are
 * written by pasting from Google Docs, in which case post_content already
 * holds curly quotes and switching to raw gains nothing on this axis.
 *
 * It also reports the COST of raw: Gutenberg block comments and shortcodes
 * that the rendered output has already resolved, and which a migration would
 * have to handle itself.
 *
 * Read-only. Fetches a small sample and writes nothing.
 *
 *   WP_USER=jane WP_APP_PASSWORD='xxxx xxxx ...' \
 *     bun run scripts/compare-wp-raw.ts https://example.com [count]
 */

export {}; // top-level await requires this file to be a module

const site = (process.argv[2] ?? process.env.WP_SITE ?? "").replace(/\/+$/, "");
const sampleSize = Number(process.argv[3] ?? "10");

const user = process.env.WP_USER;
const password = process.env.WP_APP_PASSWORD;

if (!site || !user || !password) {
  console.error(
    "compare-wp-raw: needs a site and Application Password credentials.\n\n" +
      "  WP_USER=<login> WP_APP_PASSWORD='xxxx xxxx xxxx xxxx xxxx xxxx' \\\n" +
      "    bun run scripts/compare-wp-raw.ts https://example.com [count]\n\n" +
      "Create one at: WP Admin -> Users -> Profile -> Application Passwords.\n" +
      "The account needs edit capability for context=edit to return raw.",
  );
  process.exit(1);
}

const CURLY = [0x2018, 0x2019, 0x201c, 0x201d];
const DASHES = [0x2013, 0x2014];
const ELLIPSIS = 0x2026;

const countOf = (text: string, codes: number[]) =>
  [...text].filter((c) => codes.includes(c.codePointAt(0)!)).length;

const auth =
  "Basic " +
  Buffer.from(`${user}:${password.replace(/\s+/g, "")}`).toString("base64");

interface Item {
  id: number;
  slug: string;
  title: { rendered: string; raw?: string };
  content: { rendered: string; raw?: string };
}

const url = `${site}/wp-json/wp/v2/posts?per_page=${sampleSize}&context=edit&orderby=date&order=desc`;

const res = await fetch(url, {
  headers: {
    "user-agent": "webpress-migration/1.0 (raw vs rendered check)",
    authorization: auth,
  },
});

if (!res.ok) {
  console.error(
    `compare-wp-raw: ${res.status} ${res.statusText}\n` +
      (res.status === 401 || res.status === 403
        ? "Authentication failed, or the account lacks edit capability.\n"
        : ""),
  );
  process.exit(2);
}

const items = (await res.json()) as Item[];

if (items.length === 0) {
  console.error("compare-wp-raw: no posts returned.");
  process.exit(2);
}

if (items[0]!.content.raw === undefined) {
  console.error(
    "compare-wp-raw: responses have no `raw` field — context=edit was ignored.\n" +
      "The account probably lacks edit capability on these posts.",
  );
  process.exit(2);
}

const totals = {
  rawCurly: 0,
  renderedCurly: 0,
  rawDash: 0,
  renderedDash: 0,
  rawEllipsis: 0,
  renderedEllipsis: 0,
  shortcodes: 0,
  blocks: 0,
  identical: 0,
};

console.log(`Comparing ${items.length} most recent posts from ${site}\n`);

for (const item of items) {
  const raw = item.content.raw ?? "";
  const rendered = item.content.rendered;

  const rawCurly = countOf(raw, CURLY);
  const renderedCurly = countOf(rendered, CURLY);
  const shortcodes = (raw.match(/\[[a-z][a-z0-9_-]*[^\]]*\]/gi) ?? []).length;
  const blocks = (raw.match(/<!--\s*\/?wp:/g) ?? []).length;

  totals.rawCurly += rawCurly;
  totals.renderedCurly += renderedCurly;
  totals.rawDash += countOf(raw, DASHES);
  totals.renderedDash += countOf(rendered, DASHES);
  totals.rawEllipsis += countOf(raw, [ELLIPSIS]);
  totals.renderedEllipsis += countOf(rendered, [ELLIPSIS]);
  totals.shortcodes += shortcodes;
  totals.blocks += blocks;
  if (raw === rendered) totals.identical++;

  console.log(
    `  ${item.slug.slice(0, 48).padEnd(48)} ` +
      `curly raw=${String(rawCurly).padStart(3)} rendered=${String(renderedCurly).padStart(3)}` +
      (shortcodes ? `  shortcodes=${shortcodes}` : "") +
      (blocks ? `  blocks=${blocks}` : ""),
  );
}

console.log(`
--- totals over ${items.length} posts ---
curly quotes      raw ${totals.rawCurly}   rendered ${totals.renderedCurly}
en/em dashes      raw ${totals.rawDash}   rendered ${totals.renderedDash}
ellipses          raw ${totals.rawEllipsis}   rendered ${totals.renderedEllipsis}
raw === rendered  ${totals.identical}/${items.length} posts
cost of raw:      ${totals.shortcodes} shortcodes, ${totals.blocks} block delimiters to handle
`);

const typographyGain =
  totals.renderedCurly -
  totals.rawCurly +
  (totals.renderedDash - totals.rawDash) +
  (totals.renderedEllipsis - totals.rawEllipsis);

if (typographyGain > 0) {
  console.log(
    `VERDICT: raw is cleaner by ${typographyGain} render-time substitutions.\n` +
      `Migrating raw keeps the author's actual source; let the typography\n` +
      `plugin re-apply the pretty forms at build time.`,
  );
} else {
  console.log(
    `VERDICT: no typography gain — the authors' source already contains the\n` +
      `same characters (likely pasted from a word processor). Prefer rendered\n` +
      `content and normalize on import instead; raw would only add\n` +
      `${totals.shortcodes + totals.blocks} block/shortcode constructs to handle.`,
  );
}
