/**
 * The kernel's catch-all document route.
 *
 * Resolves a pathname against every document source plugins registered (the
 * generated registry) and renders it with that source's component; renders the
 * 404 when nothing claims the path. Registered last in app/routes.ts so it
 * only sees what no plugin route matched.
 */

import type { MetaFunction } from "react-router";
import { Link, useLocation } from "react-router";
import { documentSources } from "../../content/generated/documents";
import { resolveDocument } from "../../webpress/documents";
import { SITE } from "~/lib/site";

export const meta: MetaFunction = ({ location }) => {
  const found = resolveDocument(documentSources, location.pathname);
  const title = found
    ? `${found.doc.title} · ${SITE.name}`
    : `Not found · ${SITE.name}`;
  const description = found?.doc.excerpt || SITE.description;
  return [
    { title },
    { name: "description", content: description },
    { property: "og:title", content: found?.doc.title ?? "Page not found" },
    { property: "og:description", content: description },
    { property: "og:type", content: found ? "article" : "website" },
  ];
};

function NotFound() {
  return (
    <main id="main" className="container section text-center">
      <p className="kicker">404</p>
      <h1>Page not found</h1>
      <p className="muted">That page doesn't exist or has moved.</p>
      <p>
        <Link className="btn btn-primary" to="/">
          Back home
        </Link>
      </p>
    </main>
  );
}

export default function Document() {
  const { pathname } = useLocation();
  const found = resolveDocument(documentSources, pathname);
  if (!found) return <NotFound />;

  const { Component, doc } = { ...found.source, doc: found.doc };
  return <Component doc={doc} />;
}
