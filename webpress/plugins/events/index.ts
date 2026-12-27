/**
 * Events — a calendar without a plugin's worth of database tables.
 *
 * A recurring series is ONE file with a `recurrence:` rule (see
 * series.ts); the build expands it into dated instances over a
 * rolling window, so a daily rebuild keeps the calendar moving forward
 * instead of pre-generating hundreds of rows.
 *
 * This is the plugin API's stress test: a custom frontmatter schema, a build
 * transform that changes the record count, two contributed routes, split
 * slim/full output, and prerendered paths.
 */

import { filesNextTo } from "../../config";
import type { WebPressPlugin } from "../../types";
import { expandSeries } from "./series";
import type { EventFull, EventSlim, Venue } from "./types";

const here = filesNextTo(import.meta.url);

export interface EventsOptions {
  /** URL of the calendar index. */
  calendarPath?: string;
  /** How far ahead recurring series are expanded. */
  horizonDays?: number;
}

const DAY_MS = 86_400_000;

/** Only upcoming events ship — past ones are dropped from the output. */
const upcomingOf = (events: EventFull[], today: string) =>
  events.filter((e) => e.start.slice(0, 10) >= today);

export function events(options: EventsOptions = {}): WebPressPlugin {
  const { calendarPath = "/calendar", horizonDays = 180 } = options;

  return {
    name: "events",

    collections: [
      {
        name: "events",
        dir: "events",

        transform({ data, html }, ctx): EventFull[] {
          const horizon = new Date(Date.parse(ctx.today) + horizonDays * DAY_MS)
            .toISOString()
            .slice(0, 10);

          // One doc can become many records: this is where a series expands.
          return expandSeries(data, ctx.today, horizon).map((d) => {
            const v = d.venue as Partial<Venue> | undefined;
            return {
              id: d.id as number | string,
              path: d.path as string,
              series: (d.series as string) ?? null,
              title: d.title as string,
              start: d.start as string,
              end: d.end as string,
              allDay: (d.allDay as boolean) ?? false,
              timezone: (d.timezone as string) ?? ctx.site.timezone,
              descriptionHtml: html,
              cost: (d.cost as string) ?? null,
              website: (d.website as string) ?? null,
              isVirtual: (d.isVirtual as boolean) ?? false,
              virtualUrl: (d.virtualUrl as string) ?? null,
              venue: v
                ? {
                    name: v.name ?? "",
                    address: v.address ?? null,
                    city: v.city ?? null,
                    state: v.state ?? null,
                    zip: v.zip ?? null,
                  }
                : null,
              organizer: (d.organizer as string) ?? null,
              categories: (d.categories as string[]) ?? [],
              image: (d.image as string) ?? null,
            };
          });
        },

        sort: (a: EventFull, b: EventFull) => a.start.localeCompare(b.start),

        output: (records: EventFull[], ctx) => {
          const upcoming = upcomingOf(records, ctx.today);
          return {
            "events-full.json": upcoming,
            "events-upcoming.json": upcoming.map((e): EventSlim => ({
              id: e.id,
              path: e.path,
              title: e.title,
              start: e.start,
              end: e.end,
              allDay: e.allDay,
              isVirtual: e.isVirtual,
              venue: e.venue?.name ?? null,
              categories: e.categories,
              excerpt: ctx.excerpt(e.descriptionHtml, 280),
            })),
          };
        },

        // A series' own address shows its next date (see getEvent).
        paths: (records: EventFull[], ctx) =>
          upcomingOf(records, ctx.today)
            .flatMap((e) => (e.series ? [e.path, e.series] : [e.path]))
            .map((path) => ({ path })),
      },
    ],

    routes: [
      {
        path: calendarPath.replace(/^\//, ""),
        file: here("./Calendar.tsx"),
        prerender: [calendarPath],
      },
      // Event detail pages are their own route rather than documents: their
      // records aren't page-shaped (no `html` field, lots of metadata) and
      // they all live under one URL prefix.
      { path: "event/*", file: here("./Detail.tsx") },
    ],

    sections: [{ component: here("./HomeSection.tsx"), order: 20 }],
  };
}

export default events;
