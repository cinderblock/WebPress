/**
 * The editor's Worker, whichever way it's set up.
 *
 * It answers `/api/*` and `/health`; the editor itself (web/) is static files.
 * Saving commits to a draft branch in the site's repository, written as the
 * person editing, and Cloudflare builds a preview of every branch.
 *
 * Three things vary, and each has a module of its own: who is signed in
 * (signin/), which sites there are (sites.ts), and what publishing does
 * (publish/).
 */

import { handleSite } from "./api";
import { HttpError } from "./errors";
import { createGitHub, missingAppVars, type AppEnv } from "./git/github";
import { publishers } from "./publish";
import type { SignIn } from "./signin";
import { siteFor, type SiteList } from "./sites";

export interface Setup<Env> {
  signIn(env: Env): SignIn;
  sites(env: Env, request: Request): SiteList;
  /** Names of the settings that are missing. */
  missing(env: Env): string[];
}

const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "cache-control": "no-store" } });

export function createWorker<Env extends AppEnv>(setup: Setup<Env>) {
  async function handleApi(request: Request, env: Env): Promise<Response> {
    const signIn = setup.signIn(env);
    const answer = await signIn.answer?.(request);
    if (answer) return answer;

    const who = await signIn.identify(request);
    const sites = setup.sites(env, request);
    const { pathname } = new URL(request.url);

    if (pathname === "/api/me")
      return json({
        name: who.name,
        email: who.email,
        signIn: signIn.kind,
        unprotected: signIn.unprotected,
        sites: (await sites.forPerson(who)).map((site) => ({
          id: site.id,
          origin: site.origin,
          productionBranch: site.productionBranch,
          publish: site.publish,
        })),
      });

    const [, id, action] =
      /^\/api\/sites\/([^/]+)\/([a-z-]+)$/.exec(pathname) ?? [];
    if (!action) throw new HttpError(404, "Not found.");
    const site = await siteFor(sites, who, decodeURIComponent(id));
    const git = createGitHub(env, site);
    const publisher = publishers[site.publish];
    return json(
      await handleSite({ site, who, git, publisher }, action, request),
    );
  }

  /** Open to anyone, so it says what's missing and nothing about the sites. */
  function health(env: Env): Response {
    const missing = [...setup.missing(env), ...missingAppVars(env)];
    return json({ ok: !missing.length, missing }, missing.length ? 503 : 200);
  }

  return {
    async fetch(request: Request, env: Env): Promise<Response> {
      const { pathname } = new URL(request.url);
      if (pathname === "/health") return health(env);
      if (!pathname.startsWith("/api/"))
        return new Response("Not found", { status: 404 });
      try {
        return await handleApi(request, env);
      } catch (e) {
        if (e instanceof HttpError)
          return json({ error: e.message, ...e.extra }, e.status);
        console.error(e);
        return json({ error: "Something went wrong. Try again." }, 500);
      }
    },
  };
}
