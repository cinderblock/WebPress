import { Link } from "react-router";
import { shortDate } from "~/lib/format";
import { postsIndex } from "./data";

/** "From the blog" cards, rendered into the theme's home slot. */
export default function LatestPostsSection() {
  const latest = postsIndex.slice(0, 3);
  if (latest.length === 0) return null;

  return (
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
  );
}
