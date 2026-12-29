/**
 * Addresses, slugs, and where content files live. No dependencies: the browser
 * imports this too.
 */

/** URL- and branch-safe form of some text. */
export function slugify(input: string): string {
  return input
    .normalize("NFD")
    .replace(/\p{M}/gu, "") // "José" is "jose", not "jos"
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-$/, "");
}

/** A page path from user input: slugs joined by "/", or "" for the top level. */
export const pagePath = (input: string) =>
  input.split("/").map(slugify).filter(Boolean).join("/");

/** The home page's file, on a site that keeps its home page in content. */
export const HOME_PATH = "content/pages/index.md";

/**
 * The address a content file's NAME suggests.
 *
 * A file's real address is its frontmatter `path`, which imported WordPress
 * content can set to anything. But reading that means fetching the file, and
 * new files are always named for their address (`new-item.ts`), so this is
 * right nearly always and free. Where a wrong answer would show, callers fall
 * back to the frontmatter.
 */
export function urlForContentPath(path: string): string | null {
  if (path === HOME_PATH) return "/";

  const page = path.match(/^content\/pages\/(.+)\.md$/);
  if (page) return `/${page[1]}`;

  const post = path.match(
    /^content\/posts\/\d{4}\/(\d{4})-(\d{2})-(\d{2})-(.+)\.md$/,
  );
  if (post) return `/${post.slice(1).join("/")}`;

  // One-off events are in year folders; a series is at the top level.
  const event = path.match(/^content\/events\/(?:\d{4}\/)?([^/]+)\.md$/);
  if (event) return `/event/${event[1]}`;

  return null;
}

/** Repeating events are the ones not in a year folder. */
export const isSeriesPath = (path: string) =>
  /^content\/events\/[^/]+\.md$/.test(path);
