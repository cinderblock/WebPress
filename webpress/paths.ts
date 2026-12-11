/**
 * URL paths: WebPress serves pages without a trailing slash (`/about`, not
 * `/about/`), matching `html_handling: "drop-trailing-slash"` in
 * wrangler.jsonc, which redirects the slash form to this one.
 *
 * WordPress URLs end in a slash, so imported content arrives that way. Paths
 * are made canonical where content enters the build (frontmatter `path`, and
 * root-relative links in rendered bodies), so either form works in a file.
 */

/** "/about/" -> "/about", "about" -> "/about", "/" stays "/". */
export function canonicalPath(path: string): string {
  const trimmed = path.replace(/^\/*/, "/").replace(/\/+$/, "");
  return trimmed === "" ? "/" : trimmed;
}

/**
 * A root-relative href with its path made canonical, keeping any query or
 * fragment: "/about/#team" -> "/about#team". Anything else (absolute,
 * protocol-relative, relative, fragment-only) is returned unchanged.
 */
export function canonicalHref(href: string): string {
  if (!href.startsWith("/") || href.startsWith("//")) return href;
  const cut = href.search(/[?#]/);
  const path = cut === -1 ? href : href.slice(0, cut);
  const rest = cut === -1 ? "" : href.slice(cut);
  return canonicalPath(path) + rest;
}
