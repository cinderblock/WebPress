import type { MetaFunction } from "react-router";
import { Link } from "react-router";
import { shortDate } from "~/lib/format";
import { SITE, pageMeta } from "~/lib/site";
import { postsIndex } from "./data";

export const meta: MetaFunction = ({ location }) =>
  pageMeta({
    title: `Blog · ${SITE.name}`,
    description: `News and updates from ${SITE.name}.`,
    path: location.pathname,
  });

export default function Blog() {
  return (
    <main id="main">
      <div className="container page-head">
        <h1>Blog</h1>
        <p className="muted">News and updates from {SITE.name}.</p>
      </div>
      <div className="container" style={{ paddingBottom: "3rem" }}>
        <div className="grid grid--cards">
          {postsIndex.map((p) => (
            <Link
              key={p.id}
              to={p.path}
              className="card"
              style={{ textDecoration: "none" }}
            >
              <div className="meta">
                {shortDate(p.date)}
                {p.categories[0] ? ` · ${p.categories[0]}` : ""}
              </div>
              <h3>{p.title}</h3>
              <p>
                {p.excerpt.slice(0, 150)}
                {p.excerpt.length > 150 ? "…" : ""}
              </p>
              <span className="card__more">Read →</span>
            </Link>
          ))}
        </div>
      </div>
    </main>
  );
}
