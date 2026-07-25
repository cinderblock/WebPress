import type { MetaFunction } from "react-router";
import { Link } from "react-router";
import { postsIndex, upcomingEvents } from "~/lib/data";
import { dateParts, isUpcoming, shortDate, time } from "~/lib/format";
import { useNow } from "~/lib/useNow";
import { SITE } from "~/lib/site";

export const meta: MetaFunction = () => {
  const title = `${SITE.name} — ${SITE.tagline}`;
  return [
    { title },
    { name: "description", content: SITE.description },
    { property: "og:type", content: "website" },
    { property: "og:title", content: title },
    { property: "og:description", content: SITE.description },
    { name: "twitter:card", content: "summary" },
  ];
};

const FEATURES = [
  {
    icon: "⚡",
    title: "Static by default",
    body: "Every page is prerendered to plain HTML and served from the CDN edge. No PHP, no database, no server to keep alive — and the free tier covers it.",
  },
  {
    icon: "🗂",
    title: "Content lives in git",
    body: "One Markdown file per page, post, or event. Every change is a commit with an author and a diff; every branch gets its own preview URL.",
  },
  {
    icon: "✏️",
    title: "WYSIWYG for everyone",
    body: "A hosted in-browser editor commits to a draft branch and opens a pull request — contributors never need to know git is underneath.",
  },
  {
    icon: "📅",
    title: "Events built in",
    body: "Recurring series are one file with a repeats rule, expanded into instances at build time. No events plugin, no 365 pre-generated rows.",
  },
  {
    icon: "🚚",
    title: "WordPress migration",
    body: "A one-shot importer pulls your existing pages, posts, and events out of the WordPress REST API and keeps the old URLs working.",
  },
  {
    icon: "🔍",
    title: "Content linting",
    body: "House-style rules live in config and run everywhere: in CI, on the command line, and on every save in the editor.",
  },
];

export default function Home() {
  const now = useNow();
  // Next few events relative to the client's current day (see useNow); before
  // hydration (now === null) render the build snapshot.
  const nextEvents = (
    now
      ? upcomingEvents.filter((e) => isUpcoming(e.start, now))
      : upcomingEvents
  ).slice(0, 4);
  const latest = postsIndex.slice(0, 3);

  return (
    <main id="main">
      <section className="hero">
        <div className="container">
          <p className="kicker">Static-first publishing</p>
          <h1>
            Everything WordPress does.
            <br />
            <em>Nothing running on a server.</em>
          </h1>
          <p className="lead">{SITE.description}</p>
          <div className="hero__actions">
            <Link className="btn btn-primary" to="/docs/getting-started/">
              Get started
            </Link>
            <Link className="btn btn-outline" to="/about/">
              Why WebPress?
            </Link>
          </div>
        </div>
      </section>

      {/* Feature grid */}
      <section className="section">
        <div className="container">
          <div className="grid grid--cards">
            {FEATURES.map((f) => (
              <div className="card" key={f.title}>
                <div className="card__icon" aria-hidden="true">
                  {f.icon}
                </div>
                <h3>{f.title}</h3>
                <p>{f.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Upcoming events */}
      <section className="section section--alt">
        <div className="container">
          <div className="section__head">
            <h2>Upcoming events</h2>
            <Link to="/calendar">Full calendar →</Link>
          </div>
          <div className="stack">
            {nextEvents.map((e) => {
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

      {/* Latest posts */}
      <section className="section">
        <div className="container">
          <div className="section__head">
            <h2>From the blog</h2>
            <Link to="/blog">All posts →</Link>
          </div>
          <div className="grid grid--cards">
            {latest.map((p) => (
              <Link
                key={p.id}
                to={p.path}
                className="card"
                style={{ textDecoration: "none" }}
              >
                <div className="meta">{shortDate(p.date)}</div>
                <h3>{p.title}</h3>
                <p>{p.excerpt.slice(0, 140)}…</p>
                <span className="card__more">Read →</span>
              </Link>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
