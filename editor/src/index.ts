/**
 * The editor's Worker.
 *
 * It answers `/api/*` and `/health`; the editor itself (web/) is static files.
 * Saving commits to a draft branch in the site's repository, written as the
 * person editing, and Cloudflare builds a preview of every branch.
 *
 * Three things vary between deployments, and each has a module of its own: who
 * is signed in (signin/), which sites there are (sites.ts), and what publishing
 * does (publish/).
 */

import { handleSite } from "./api";
import { HttpError } from "./errors";
import { createGitHub, missingAppVars, type AppEnv } from "./git/github";
import { siteOrigin } from "./preview-urls";
import { pullRequest } from "./publish/pull-request";
import {
  accessSignIn,
  missingAccessVars,
  type AccessEnv,
} from "./signin/access";
import { missingSiteVars, siteFor, sitesFromEnv, type SiteEnv } from "./sites";

export interface Env extends AccessEnv, AppEnv, SiteEnv {}

const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "cache-control": "no-store" } });

async function handleApi(request: Request, env: Env): Promise<unknown> {
  const signIn = accessSignIn(env);
  const who = await signIn.identify(request);
  const sites = sitesFromEnv(env, request.url);
  const { pathname } = new URL(request.url);

  if (pathname === "/api/me")
    return {
      ...who,
      unprotected: signIn.unprotected,
      sites: (await sites.forPerson(who)).map((site) => ({
        id: site.id,
        origin: siteOrigin(site),
        productionBranch: site.productionBranch,
      })),
    };

  const [, id, action] =
    /^\/api\/sites\/([^/]+)\/([a-z-]+)$/.exec(pathname) ?? [];
  if (!action) throw new HttpError(404, "Not found.");
  const site = await siteFor(sites, who, decodeURIComponent(id));
  return handleSite(
    { site, who, git: createGitHub(env, site), publisher: pullRequest },
    action,
    request,
  );
}

/** Open to anyone, so it says what's missing and nothing about the site. */
function health(env: Env): Response {
  const missing = [
    ...missingSiteVars(env),
    ...missingAppVars(env),
    ...missingAccessVars(env),
  ];
  return json({ ok: !missing.length, missing }, missing.length ? 503 : 200);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === "/health") return health(env);
    if (!pathname.startsWith("/api/"))
      return new Response("Not found", { status: 404 });
    try {
      return json(await handleApi(request, env));
    } catch (e) {
      if (e instanceof HttpError)
        return json({ error: e.message, ...e.extra }, e.status);
      console.error(e);
      return json({ error: "Something went wrong. Try again." }, 500);
    }
  },
};
