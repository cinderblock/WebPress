/**
 * Arranges a site's files the way the site does, so finding the Housing page
 * doesn't take knowing where its file is.
 */

import { isSeriesPath, urlForContentPath } from "../src/content/urls";
import type { NavItem } from "./api";

export interface Group {
  id: string;
  /** Which color it gets. */
  type: "main" | "nav" | "other" | "series" | "events" | "posts" | "config";
  label: string;
  /** In the site's own order. */
  items: string[];
  open: boolean;
}

/** Every address under a menu entry, in the menu's order. */
const linksIn = (item: NavItem): string[] => [
  ...(item.to ? [item.to] : []),
  ...(item.children ?? []).flatMap(linksIn),
];

export function buildGroups(items: string[], nav: NavItem[]): Group[] {
  const groups: Group[] = [];
  const add = (group: Group) => {
    if (group.items.length) groups.push(group);
  };

  const pages = new Map(
    items
      .filter((p) => p.startsWith("content/pages/"))
      .map((p) => [urlForContentPath(p), p]),
  );
  /** Takes the pages at these addresses, so each page is listed once. */
  const take = (links: string[]) =>
    links.flatMap((to) => {
      const url = to.replace(/\/+$/, "");
      const path = pages.get(url);
      pages.delete(url);
      return path ?? [];
    });

  add({
    id: "main",
    type: "main",
    label: "Main pages",
    items: take(nav.filter((n) => !n.children).flatMap(linksIn)),
    open: true,
  });
  nav.forEach((n, i) => {
    if (n.children)
      add({
        id: `nav-${i}`,
        type: "nav",
        label: n.label,
        items: take(linksIn(n)),
        open: true,
      });
  });
  add({
    id: "other",
    type: "other",
    label: "Other pages",
    items: [...pages.values()].sort(),
    open: groups.length === 0,
  });

  const events = items.filter((p) => p.startsWith("content/events/"));
  add({
    id: "series",
    type: "series",
    label: "Repeating events",
    items: events.filter(isSeriesPath).sort(),
    open: true,
  });
  byYear(
    events.filter((p) => !isSeriesPath(p)),
    "events",
    "Events",
  );
  byYear(
    items.filter((p) => p.startsWith("content/posts/")),
    "posts",
    "Posts",
  );

  add({
    id: "config",
    type: "config",
    label: "Site settings",
    items: items.filter((p) => p.startsWith("content/config/")).sort(),
    open: false,
  });
  return groups;

  /** A group for each year, newest first, with only the newest open. */
  function byYear(paths: string[], type: "events" | "posts", label: string) {
    const years = Map.groupBy(paths, (p) => p.split("/")[2]);
    [...years.keys()]
      .sort()
      .reverse()
      .forEach((year, i) =>
        add({
          id: `${type}-${year}`,
          type,
          label: `${label}, ${year}`,
          items: years.get(year)!.sort().reverse(),
          open: i === 0,
        }),
      );
  }
}
