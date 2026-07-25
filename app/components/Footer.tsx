import { Link } from "react-router";
import { NAV, SITE, SOCIALS } from "~/lib/site";
import { useNow } from "~/lib/useNow";
import site from "../../content/generated/site.json";

export function Footer() {
  // Build year in the prerendered HTML (stable across server + first client
  // render), then the live year after hydration — avoids a year-boundary
  // hydration mismatch.
  const now = useNow();
  const year = now ? now.getFullYear() : site.buildYear;

  // Nav groups with children get their own footer column.
  const columns = NAV.filter((g) => g.children?.length);
  const topLevel = NAV.filter((g) => g.to && !g.children?.length);

  return (
    <footer className="site-footer">
      <div className="container site-footer__grid">
        <div>
          <h4>{SITE.name}</h4>
          <p className="muted" style={{ margin: "0 0 0.5rem" }}>
            {SITE.description}
          </p>
          {SOCIALS.length > 0 && (
            <div className="socials">
              {SOCIALS.map((s) => (
                <a key={s.label} href={s.href}>
                  {s.label}
                </a>
              ))}
            </div>
          )}
        </div>

        <div>
          <h4>Site</h4>
          <ul>
            <li>
              <Link to="/">Home</Link>
            </li>
            {topLevel.map((g) => (
              <li key={g.to}>
                <Link to={g.to!}>{g.label}</Link>
              </li>
            ))}
          </ul>
        </div>

        {columns.map((g) => (
          <div key={g.label}>
            <h4>{g.label}</h4>
            <ul>
              {g.children!.map((c) => (
                <li key={c.to}>
                  <Link to={c.to}>{c.label}</Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="site-footer__bar">
        <div className="container">
          © {year} {SITE.name} · Built with WebPress
        </div>
      </div>
    </footer>
  );
}
