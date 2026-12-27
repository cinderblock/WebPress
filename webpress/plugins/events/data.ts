/**
 * Event data accessors.
 *
 * `upcomingEvents` is the slim list (safe for landing/list pages);
 * `getEvent` reaches into the full records and is imported ONLY by the detail
 * route, so descriptions never load on an index page.
 */

import eventsFullData from "~site/content/generated/events-full.json";
import eventsUpcomingData from "~site/content/generated/events-upcoming.json";
import { canonicalPath } from "../../paths";
import type { EventFull, EventSlim } from "./types";

export const upcomingEvents = eventsUpcomingData as EventSlim[];
export const eventsFull = eventsFullData as EventFull[];

/** The event at this address. For a series' own address, its next date. */
export function getEvent(pathname: string): EventFull | undefined {
  const want = canonicalPath(pathname);
  return (
    eventsFull.find((e) => e.path === want) ??
    // Soonest first: the build sorts them.
    eventsFull.find((e) => e.series === want)
  );
}
