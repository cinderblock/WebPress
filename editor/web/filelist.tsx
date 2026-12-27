/** The list of everything on the site that can be edited. */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { urlForContentPath } from "../src/content/urls";
import type { ItemMeta, Listing, SiteApi } from "./api";
import { Segmented } from "./controls";
import { buildGroups, type Group } from "./groups";

const SORTS = [
  { value: "site" as const, label: "Site order" },
  { value: "title" as const, label: "A–Z" },
  { value: "newest" as const, label: "Newest" },
  { value: "oldest" as const, label: "Oldest" },
];
type Sort = (typeof SORTS)[number]["value"];

const fileName = (p: string) => p.split("/").pop()!.replace(/\.md$/, "");
const folder = (p: string) => p.slice(0, p.lastIndexOf("/"));

/** Titles, addresses, and dates, fetched a folder at a time as they're shown. */
function useMeta(api: SiteApi, base: string, listing: Listing | null) {
  const [meta, setMeta] = useState<Record<string, ItemMeta>>({});
  const asked = useRef(new Set<string>());

  // A new listing means something moved, or it's another branch altogether.
  useEffect(() => {
    asked.current = new Set();
    setMeta({});
  }, [listing]);

  const load = useCallback(
    (paths: string[]) => {
      const from = asked.current;
      for (const dir of new Set(paths.map(folder))) {
        if (from.has(dir)) continue;
        from.add(dir);
        api.meta(base, dir).then(
          (found) => {
            if (asked.current === from)
              setMeta((had) => ({ ...had, ...found.meta }));
          },
          // The list still works by filename. Opening the group tries again.
          () => from.delete(dir),
        );
      }
    },
    [api, base],
  );
  return { meta, load };
}

export function FileList({
  api,
  base,
  listing,
  selected,
  changed,
  onOpen,
}: {
  api: SiteApi;
  base: string;
  listing: Listing | null;
  selected: string | null;
  /** Paths that the person's draft changes. */
  changed: Set<string>;
  onOpen: (path: string) => void;
}) {
  const [filter, setFilter] = useState("");
  const [sort, setSort] = useState<Sort>("site");
  const { meta, load } = useMeta(api, base, listing);

  const groups = useMemo(
    () => (listing ? buildGroups(listing.items, listing.nav) : []),
    [listing],
  );
  useEffect(() => {
    for (const g of groups) if (g.open) load(g.items);
  }, [groups, load]);

  const wanted = filter.trim().toLowerCase();
  // Searching looks at titles, so it needs all of them.
  useEffect(() => {
    if (wanted && listing) load(listing.items);
  }, [wanted, listing, load]);

  const titleOf = (p: string) => meta[p]?.title ?? fileName(p);
  const urlOf = (p: string) => meta[p]?.url ?? urlForContentPath(p) ?? "";
  const dateOf = (p: string) =>
    meta[p]?.date ?? /\d{4}-\d{2}-\d{2}/.exec(p)?.[0] ?? "";

  const matches = (p: string) =>
    [p, titleOf(p), urlOf(p)].some((s) => s.toLowerCase().includes(wanted));
  const sorted = (paths: string[]) => {
    if (sort === "site") return paths;
    return paths.toSorted((a, b) =>
      sort === "title"
        ? titleOf(a).localeCompare(titleOf(b))
        : sort === "newest"
          ? dateOf(b).localeCompare(dateOf(a))
          : dateOf(a).localeCompare(dateOf(b)),
    );
  };

  const entry = (p: string, group: Group) => {
    const dated = group.type === "events" || group.type === "posts";
    return (
      <button
        type="button"
        key={p}
        aria-current={selected === p}
        className={`entry${selected === p ? " sel" : ""}`}
        onClick={() => onOpen(p)}
      >
        <span className="entry__title">
          {changed.has(p) && (
            <span className="dot" role="img" aria-label="In your draft:" />
          )}
          {titleOf(p)}
          {meta[p]?.draft && <span className="entry__tag">off the site</span>}
        </span>
        <span className="entry__detail">
          {dated ? dateOf(p).slice(0, 16).replace("T", " ") : urlOf(p) || p}
        </span>
      </button>
    );
  };

  return (
    <aside id="list">
      <input
        className="f"
        type="search"
        placeholder="Search the site"
        aria-label="Search the site"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
      <div className="sortbar">
        <Segmented
          label="Sort"
          options={SORTS}
          selected={[sort]}
          onPress={setSort}
        />
      </div>

      {groups.map((g) => {
        const shown = sorted(g.items.filter(matches));
        if (!shown.length) return null;
        return (
          <details
            key={g.id}
            className={`grp grp--${g.type}`}
            open={g.open || wanted !== ""}
            onToggle={(e) => {
              if (e.currentTarget.open) load(g.items);
            }}
          >
            <summary>
              {g.label}
              <span className="count">{shown.length}</span>
            </summary>
            <div className="entries">{shown.map((p) => entry(p, g))}</div>
          </details>
        );
      })}
    </aside>
  );
}
