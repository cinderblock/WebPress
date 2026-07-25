import { Link, NavLink } from "react-router";
import { NAV, SITE } from "~/lib/site";

function Brand() {
  return (
    <Link to="/" className="brand" aria-label={`${SITE.name} — home`}>
      <img
        className="brand__mark"
        src="/favicon.svg"
        alt=""
        width={30}
        height={30}
      />
      <span className="brand__name">
        Web<b>Press</b>
      </span>
    </Link>
  );
}

export function Header() {
  return (
    <header className="site-header">
      <div className="container site-header__inner">
        <Brand />

        {/* Desktop nav */}
        <nav className="nav" aria-label="Primary">
          <ul className="nav__list">
            {NAV.map((group) => (
              <li className="nav__item" key={group.label}>
                {group.to ? (
                  <NavLink to={group.to} className="nav__link">
                    {group.label}
                  </NavLink>
                ) : (
                  <span className="nav__link" aria-haspopup="true">
                    {group.label} ▾
                  </span>
                )}
                {group.children && (
                  <ul className="nav__menu">
                    {group.children.map((c) => (
                      <li key={c.to}>
                        <NavLink to={c.to}>{c.label}</NavLink>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </nav>

        {/* Mobile nav — native disclosure, no JS */}
        <details className="nav-toggle">
          <summary aria-label="Menu">☰ Menu</summary>
          <div className="nav-panel">
            <ul>
              {NAV.map((group) => (
                <li key={group.label}>
                  {group.to ? (
                    <NavLink to={group.to}>{group.label}</NavLink>
                  ) : (
                    <strong>{group.label}</strong>
                  )}
                  {group.children && (
                    <ul className="sub">
                      {group.children.map((c) => (
                        <li key={c.to}>
                          <NavLink to={c.to}>{c.label}</NavLink>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </details>
      </div>
    </header>
  );
}
