/** What the list of files shows for each one. */
export interface ItemMeta {
  title?: string;
  /** Its address on the site. */
  url?: string;
  /** When an event starts, or a post is dated. */
  date?: string;
  recurs?: boolean;
  draft?: boolean;
}

/**
 * A file's title, address, and date, from its frontmatter.
 *
 * Reads the few lines it needs instead of parsing the YAML: a folder can hold
 * hundreds of files, and a Worker gets little CPU time.
 */
export function readMeta(text: string): ItemMeta {
  const end = text.indexOf("\n---", 3);
  const lines = text.slice(0, end === -1 ? 4000 : end).split(/\r?\n/);

  const field = (name: string): string | undefined => {
    const at = lines.findIndex((l) => l.startsWith(`${name}:`));
    if (at === -1) return undefined;
    const value = lines[at].slice(name.length + 1).trim();
    // A long value goes on the indented lines below: `title: >-`.
    if (/^[>|][-+]?$/.test(value)) {
      const rest = lines.slice(at + 1);
      const stop = rest.findIndex((l) => /^\S/.test(l));
      return rest
        .slice(0, stop === -1 ? undefined : stop)
        .map((l) => l.trim())
        .join(" ")
        .trim();
    }
    if (/^'.*'$/.test(value)) return value.slice(1, -1).replace(/''/g, "'");
    if (/^".*"$/.test(value)) return value.slice(1, -1).replace(/\\(.)/g, "$1");
    return value || undefined;
  };

  return {
    title: field("title"),
    url: field("path"),
    date: field("start") ?? field("date"),
    ...(lines.some((l) => l.startsWith("recurrence:")) ? { recurs: true } : {}),
    ...(field("draft") === "true" ? { draft: true } : {}),
  };
}
