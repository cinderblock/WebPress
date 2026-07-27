/**
 * Event data accessors.
 *
 * `upcomingEvents` is the slim list (safe for landing/list pages);
 * `getEvent` reaches into the full records and is imported ONLY by the detail
 * route, so descriptions never load on an index page.
 */

import eventsFullData from "../../content/generated/events-full.json";
import eventsUpcomingData from "../../content/generated/events-upcoming.json";
import type { EventFull, EventSlim } from "./types";

export const upcomingEvents = eventsUpcomingData as EventSlim[];
export const eventsFull = eventsFullData as EventFull[];

const normalize = (p: string) => (p.endsWith("/") ? p : p + "/");

export function getEvent(pathname: string): EventFull | undefined {
  const want = normalize(pathname);
  return eventsFull.find((e) => normalize(e.path) === want);
}
