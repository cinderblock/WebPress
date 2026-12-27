/**
 * A repeat rule as the form's controls hold it, and back.
 *
 * Opening an event and saving it must not rewrite its rule, so everything the
 * controls don't show is carried along.
 */

import {
  parseRRule,
  WEEKDAYS,
  type Weekday,
} from "webpress/plugins/events/recurrence";

export interface RuleDraft {
  freq: "WEEKLY" | "MONTHLY";
  interval: number;
  days: Weekday[];
  /**
   * Monthly only: which ones in the month, 1 to 5, or -1 for the last. Several,
   * since a meeting can be on the 2nd and 4th Thursday. In the order they were
   * written.
   */
  nths: number[];
  /** The last date it can happen, or "" for no end. */
  until: string;
  /** How many times it happens, from a rule written by hand. */
  count: number | null;
}

const uniq = <T>(xs: T[]): T[] => [...new Set(xs)];

/** The weekday of a YYYY-MM-DD date. */
export function weekdayOfDate(ymd: string): Weekday {
  const d = new Date(`${ymd}T12:00:00Z`);
  return WEEKDAYS[d.getUTCDay()] ?? "MO";
}

/** Whether the controls can show this rule without losing part of it. */
export function canEdit(rrule: string): boolean {
  try {
    const rule = parseRRule(rrule);
    if (rule.freq === "WEEKLY" && !rule.byday.length) return true;
    const rebuilt = parseRRule(toRRule(toDraft(rrule, "MO")));
    return JSON.stringify(rebuilt) === JSON.stringify(rule);
  } catch {
    return false;
  }
}

/** @param weekday The day of the event itself, for a rule that names none. */
export function toDraft(rrule: string | null, weekday: Weekday): RuleDraft {
  if (rrule === null)
    return {
      freq: "WEEKLY",
      interval: 1,
      days: [weekday],
      nths: [1],
      until: "",
      count: null,
    };
  const { freq, interval, byday, until, count } = parseRRule(rrule);
  return {
    freq,
    interval,
    days: byday.length ? uniq(byday.map((b) => b.day)) : [weekday],
    nths: byday.length ? uniq(byday.map((b) => b.nth ?? 1)) : [1],
    until: until ?? "",
    count,
  };
}

export function toRRule(d: RuleDraft): string {
  const days =
    d.freq === "WEEKLY" ? d.days : d.nths.map((n) => `${n}${d.days[0]}`);
  return [
    `FREQ=${d.freq}`,
    d.interval > 1 && `INTERVAL=${d.interval}`,
    `BYDAY=${days.join(",")}`,
    // A rule can't have both, and a date is what the form offers.
    d.until
      ? `UNTIL=${d.until.replace(/-/g, "")}`
      : d.count !== null && `COUNT=${d.count}`,
  ]
    .filter(Boolean)
    .join(";");
}
