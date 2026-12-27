/** Dates as the site has them: the wall clock in the site's own timezone. */

/** Now, as "YYYY-MM-DDTHH:MM:SS". */
export function nowIn(timezone: string, now = new Date()): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
}

export const todayIn = (timezone: string, now?: Date) =>
  nowIn(timezone, now).slice(0, 10);

/** "Sat, Dec 19, 2026" for "2026-12-19", in the reader's language. */
export const prettyDate = (ymd: string) =>
  new Date(`${ymd}T12:00:00Z`).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

/** "3 days ago". */
export function ago(iso: string, now = Date.now()): string {
  let n = (Date.parse(iso) - now) / 1000;
  const units: [number, Intl.RelativeTimeFormatUnit][] = [
    [60, "second"],
    [60, "minute"],
    [24, "hour"],
    [7, "day"],
    [4.35, "week"],
    [12, "month"],
    [Infinity, "year"],
  ];
  const format = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  for (const [size, unit] of units) {
    if (Math.abs(n) < size) return format.format(Math.round(n), unit);
    n /= size;
  }
  return "";
}
