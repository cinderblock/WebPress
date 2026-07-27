import type { MetaFunction } from "react-router";
import { Link } from "react-router";
import { SITE } from "~/lib/site";
import { sections } from "../../content/generated/sections";
import { sectionsFor } from "../../webpress/sections";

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
    icon: "🧩",
    title: "Plugins, not forks",
    body: "Pages, blog, events, and sitemap are all plugins on a public API. Add one and it wires up its own content, routes, and pages; remove one and it takes them with it.",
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

      {/* Whatever the enabled plugins contribute — remove a plugin and its
          section disappears with it, no edit here required. */}
      {sectionsFor(sections, "home").map(({ plugin, Component }) => (
        <Component key={plugin} />
      ))}
    </main>
  );
}
