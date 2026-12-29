/**
 * Where a new piece of content goes, and what it starts out as.
 *
 * The one place that knows how a site names its files, so nobody using the
 * editor writes a `path:` or picks a folder:
 *
 *   page     content/pages/<slug>.md               /<slug>
 *            content/pages/<parent>/<slug>.md      /<parent>/<slug>
 *   post     content/posts/<year>/<date>-<slug>.md /<year>/<month>/<day>/<slug>
 *   event    content/events/<year>/<date>-<slug>.md /event/<date>-<slug>
 *            (with the date, so next year's can have the same name)
 *   series   content/events/<slug>.md              /event/<slug>
 *            (one file with a `recurrence:` rule; its dates are never stored)
 *
 * The browser runs this too, to show an address before anything is created.
 */

import { HOME_PATH, pagePath, slugify } from "./urls";

export type NewKind = "page" | "post" | "event" | "series";

export interface NewItemInput {
  kind: NewKind;
  title: string;
  /** YYYY-MM-DD. Required for everything but pages. */
  date?: string;
  /** HH:MM, in the site's timezone. Events only. */
  startTime?: string;
  endTime?: string;
  /** The page to put this one under, such as "docs". Pages only. */
  parent?: string;
  categories?: string[];
  venue?: string;
  isVirtual?: boolean;
  /** Left out of the site until this is turned off. */
  draft?: boolean;
  /** Shown in the list of posts. Posts only. */
  summary?: string;
}

export interface PlannedItem {
  path: string;
  /** Its address on the site. */
  url: string;
  frontmatter: Record<string, unknown>;
  body: string;
}

/** The message is for the person filling in the form. */
export class InvalidNewItem extends Error {}

/**
 * A number for `id`, which keys lists and calendar entries.
 *
 * Made from the address, so planning an item twice gives the same id, and far
 * above the ids WordPress gives out. Two addresses can still collide; the build
 * stops on a repeated id.
 */
export function idForUrl(url: string): number {
  let h = 0;
  for (const ch of url) h = (h * 31 + ch.charCodeAt(0)) % 100_000_000;
  return 900_000_000 + h;
}

const DAY_MS = 86_400_000;

function dayOf(date: string | undefined): Date {
  const day = new Date(`${date}T00:00:00Z`);
  // The round trip catches dates that don't exist, such as February 30.
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date ?? "") ||
    Number.isNaN(day.getTime()) ||
    day.toISOString().slice(0, 10) !== date
  )
    throw new InvalidNewItem("It needs a date.");
  return day;
}

function timeOf(time: string | undefined, name: string): string {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time ?? ""))
    throw new InvalidNewItem(`It needs ${name} time.`);
  return time!;
}

/** Where each kind goes, to tell which ones a site's `editable` allows. */
export const EXAMPLE_PATHS: Record<NewKind, string> = {
  page: "content/pages/a.md",
  post: "content/posts/2026/2026-01-01-a.md",
  event: "content/events/2026/2026-01-01-a.md",
  series: "content/events/a.md",
};

export function planNewItem(
  input: NewItemInput,
  { timezone }: { timezone: string },
): PlannedItem {
  const title = input.title.trim();
  if (!title) throw new InvalidNewItem("It needs a title.");
  const stem = slugify(title);
  if (!stem)
    throw new InvalidNewItem(
      "The title needs some letters or numbers, to make its address from.",
    );

  const start = (url: string, slug: string) => ({
    id: idForUrl(url),
    slug,
    path: url,
    title,
    ...(input.draft ? { draft: true } : {}),
  });

  switch (input.kind) {
    case "page": {
      const parent = pagePath(input.parent ?? "");
      const rel = parent ? `${parent}/${stem}` : stem;
      if (`content/pages/${rel}.md` === HOME_PATH)
        throw new InvalidNewItem(
          "That name is the home page's. Choose another title.",
        );
      return {
        path: `content/pages/${rel}.md`,
        url: `/${rel}`,
        frontmatter: start(`/${rel}`, stem),
        body: "Write the page here.",
      };
    }

    case "post": {
      dayOf(input.date);
      const [y, m, d] = input.date!.split("-");
      const url = `/${y}/${m}/${d}/${stem}`;
      return {
        path: `content/posts/${y}/${input.date}-${stem}.md`,
        url,
        frontmatter: {
          ...start(url, stem),
          date: `${input.date}T09:00:00`,
          ...(input.summary?.trim() ? { excerpt: input.summary.trim() } : {}),
          categories: input.categories ?? [],
          tags: [],
        },
        body: "Write the post here.",
      };
    }

    case "event":
    case "series": {
      const day = dayOf(input.date);
      const from = timeOf(input.startTime, "a start");
      const until = timeOf(input.endTime, "an end");
      // One that ends "before" it starts runs past midnight.
      const lastDay =
        until < from
          ? new Date(day.getTime() + DAY_MS).toISOString().slice(0, 10)
          : input.date;
      const isSeries = input.kind === "series";
      const slug = isSeries ? stem : `${input.date}-${stem}`;
      const url = `/event/${slug}`;
      const weekday = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"][
        day.getUTCDay()
      ];
      return {
        path: isSeries
          ? `content/events/${slug}.md`
          : `content/events/${input.date!.slice(0, 4)}/${slug}.md`,
        url,
        frontmatter: {
          ...start(url, slug),
          start: `${input.date} ${from}:00`,
          end: `${lastDay} ${until}:00`,
          allDay: false,
          timezone,
          isVirtual: input.isVirtual ?? false,
          ...(input.venue?.trim()
            ? { venue: { name: input.venue.trim() } }
            : {}),
          categories: input.categories ?? [],
          ...(isSeries
            ? { recurrence: { rrule: `FREQ=WEEKLY;BYDAY=${weekday}` } }
            : {}),
        },
        body: "Describe the event here: what it is, who it's for, and what to bring.",
      };
    }

    default:
      throw new InvalidNewItem("Choose what to add.");
  }
}

/**
 * Where a file goes when its address changes. Only the last part of the address
 * changes; the rest, such as a post's date or a page's parent, stays.
 */
export function planRename(
  oldPath: string,
  wanted: string,
): { path: string; url: string; slug: string } {
  if (oldPath === HOME_PATH)
    throw new InvalidNewItem("The home page's address can't be changed.");
  const slug = slugify(wanted);
  if (!slug)
    throw new InvalidNewItem(
      "The new address needs at least one letter or number.",
    );
  const last = /[^/]+\.md$/;

  const plan = (() => {
    const post = oldPath.match(
      /^content\/posts\/\d{4}\/((\d{4})-(\d{2})-(\d{2}))-[^/]+\.md$/,
    );
    if (post) {
      const [, date, y, m, d] = post;
      return {
        path: oldPath.replace(last, `${date}-${slug}.md`),
        url: `/${y}/${m}/${d}/${slug}`,
      };
    }
    const path = oldPath.replace(last, `${slug}.md`);
    const page = path.match(/^content\/pages\/(.+)\.md$/);
    if (page) return { path, url: `/${page[1]}` };
    if (/^content\/events\/(?:\d{4}\/)?[^/]+\.md$/.test(path))
      return { path, url: `/event/${slug}` };
    throw new InvalidNewItem("This file's address can't be changed here.");
  })();

  if (plan.path === oldPath)
    throw new InvalidNewItem("That is already its address.");
  return { ...plan, slug };
}
