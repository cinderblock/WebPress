/**
 * Turns a recurring series into the dated events it stands for.
 *
 * A series is one file, content/events/<slug>.md. The build expands it over a
 * rolling window, and the daily rebuild keeps the window moving, instead of
 * WordPress's approach of storing hundreds of instances.
 *
 * `start` and `end` give the first date and the time of day. `path` is the
 * series' own address (/event/<slug>); each instance adds `/<date>` to it, the
 * same shape WordPress uses, so old links keep working.
 */

import { occurrences, type Recurrence } from "./recurrence";

const DAY_MS = 86_400_000;
const dayMs = (s: string) => Date.parse(`${s.slice(0, 10)}T00:00:00Z`);

/** Expand a doc's frontmatter into one object per date in [from, to]. */
export function expandSeries(
  data: Record<string, unknown>,
  from: string,
  to: string,
): Record<string, unknown>[] {
  const { recurrence, ...event } = data;
  if (!recurrence) return [event];

  const path = String(data.path);
  const start = String(data.start ?? "");
  if (!start) throw new Error(`${path} repeats, so it needs a start`);
  const end = String(data.end ?? start);
  const timeOf = (s: string) => s.slice(10); // keeps the separator before it
  // 1 for an event that runs past midnight.
  const nights = (dayMs(end) - dayMs(start)) / DAY_MS;

  return occurrences(recurrence as Recurrence, start, from, to).map((date) => ({
    ...event,
    series: path,
    id: `${data.id}-${date}`,
    path: `${path}/${date}`,
    start: date + timeOf(start),
    end:
      new Date(dayMs(date) + nights * DAY_MS).toISOString().slice(0, 10) +
      timeOf(end),
  }));
}
