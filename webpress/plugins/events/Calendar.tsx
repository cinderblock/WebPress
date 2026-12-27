import type { MetaFunction } from "react-router";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import { dateParts, isUpcoming, longDate, time, tzAbbrev } from "~/lib/format";
import { useNow } from "~/lib/useNow";
import { SITE, pageMeta } from "~/lib/site";
import { upcomingEvents } from "./data";

export const meta: MetaFunction = ({ location }) =>
  pageMeta({
    title: `Calendar · ${SITE.name}`,
    description: `Upcoming ${SITE.name} events.`,
    path: location.pathname,
  });

// Filter chips are derived from the categories actually present in the data
// (most common first), plus the built-in All/Online filters — no site-specific
// taxonomy baked into code.
const counts = new Map<string, number>();
for (const e of upcomingEvents) {
  for (const c of e.categories) counts.set(c, (counts.get(c) ?? 0) + 1);
}
const CATEGORY_FILTERS = [...counts.entries()]
  .sort((a, b) => b[1] - a[1])
  .slice(0, 5)
  .map(([c]) => c);

type FilterKey = "all" | "online" | (string & {});

function matches(ev: (typeof upcomingEvents)[number], key: FilterKey): boolean {
  if (key === "all") return true;
  if (key === "online") return ev.isVirtual;
  return ev.categories.includes(key);
}

export default function Calendar() {
  const [filter, setFilter] = useState<FilterKey>("all");
  const [q, setQ] = useState("");
  const now = useNow();

  // Drop events that have already passed, relative to the *client's* current
  // day — so the list stays correct between deploys and as a left-open tab
  // crosses midnight. Before hydration (now === null) show the build snapshot.
  const upcoming = useMemo(
    () =>
      now
        ? upcomingEvents.filter((e) => isUpcoming(e.start, now))
        : upcomingEvents,
    [now],
  );

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return upcoming.filter(
      (e) =>
        matches(e, filter) &&
        (!needle || e.title.toLowerCase().includes(needle)),
    );
  }, [upcoming, filter, q]);

  const tz = upcoming[0] ? tzAbbrev(upcoming[0].start, SITE.timezone) : null;
  let lastMonth = "";

  return (
    <main id="main">
      <div className="container page-head">
        <h1>Calendar</h1>
        <p className="muted">
          {upcoming.length} upcoming events.{tz ? ` All times ${tz}.` : ""}
        </p>
      </div>

      <div className="container" style={{ paddingBottom: "3rem" }}>
        <div className="filters">
          {(
            [
              ["all", "All"],
              ...CATEGORY_FILTERS.map((c) => [c, c] as const),
              ["online", "Online"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>

        <input
          type="search"
          placeholder="Search events…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Search events"
          style={{
            width: "100%",
            maxWidth: "24rem",
            padding: "0.6rem 0.9rem",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius)",
            background: "var(--surface)",
            color: "var(--text)",
            marginBottom: "1.5rem",
            font: "inherit",
          }}
        />

        {shown.length === 0 && (
          <p className="muted">No events match that filter.</p>
        )}

        {shown.map((e) => {
          const { month, day } = dateParts(e.start);
          const monthLabel = longDate(e.start).replace(/^\w+, /, "");
          const monthKey = monthLabel.replace(/\d+,?\s?/g, "").trim();
          const showDivider = monthKey !== lastMonth;
          lastMonth = monthKey;
          return (
            <div key={e.id}>
              {showDivider && (
                <h2
                  style={{
                    fontSize: "1.1rem",
                    marginTop: "2rem",
                    color: "var(--muted)",
                  }}
                >
                  {monthKey}
                </h2>
              )}
              <Link to={e.path} className="event-row">
                <div className="event-row__date">
                  <div className="m">{month}</div>
                  <div className="d">{day}</div>
                  <div className="t">
                    {e.allDay ? "all day" : time(e.start)}
                  </div>
                </div>
                <div>
                  <h3>{e.title}</h3>
                  <p className="where">
                    {e.isVirtual ? "🖥 Online" : `📍 ${e.venue || "TBA"}`}
                  </p>
                  {e.excerpt && (
                    <p className="muted" style={{ margin: "0.25rem 0 0.5rem" }}>
                      {e.excerpt.slice(0, 160)}
                      {e.excerpt.length > 160 ? "…" : ""}
                    </p>
                  )}
                  {e.categories.slice(0, 3).map((c) => (
                    <span className="tag" key={c}>
                      {c}
                    </span>
                  ))}
                </div>
              </Link>
            </div>
          );
        })}
      </div>
    </main>
  );
}
