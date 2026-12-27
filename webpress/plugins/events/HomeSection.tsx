import { Link } from "react-router";
import { dateParts, isUpcoming, time } from "~/lib/format";
import { useNow } from "~/lib/useNow";
import { upcomingEvents } from "./data";

/** "Upcoming events" strip, rendered into the theme's home slot. */
export default function UpcomingEventsSection() {
  const now = useNow();
  // Relative to the client's current day (see useNow); before hydration
  // (now === null) render the build snapshot.
  const next = (
    now
      ? upcomingEvents.filter((e) => isUpcoming(e.start, now))
      : upcomingEvents
  ).slice(0, 4);

  if (next.length === 0) return null;

  return (
    <section className="section section--alt">
      <div className="container">
        <div className="section__head">
          <h2>Upcoming events</h2>
          <Link to="/calendar">Full calendar →</Link>
        </div>
        <div className="stack">
          {next.map((e) => {
            const { month, day } = dateParts(e.start);
            return (
              <Link className="event-row" key={e.id} to={e.path}>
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
                  {e.categories.slice(0, 2).map((c) => (
                    <span className="tag" key={c}>
                      {c}
                    </span>
                  ))}
                </div>
              </Link>
            );
          })}
        </div>
      </div>
    </section>
  );
}
