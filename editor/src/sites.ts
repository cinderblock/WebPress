/**
 * Which sites this editor edits, and for whom.
 *
 * The editor always works from a list. An editor deployed for one site has a
 * list of one, read from its own variables (`sitesFromEnv`). A shared editor
 * reads the list, and who may edit what, from a database (db/sites.ts).
 */

import { HttpError } from "./errors";
import type { Identity } from "./signin";

export interface Site {
  /** In the editor's URLs: `/api/sites/<id>/…`. */
  id: string;
  /** GitHub repository, "owner/name". */
  repo: string;
  /** The GitHub App's installation on that repository. */
  installationId: string;
  /** The branch the live site is built from. */
  productionBranch: string;
  /** Where the live site is served, with no trailing slash. */
  origin: string;
  /** The name of the Cloudflare Worker that serves the site. */
  worker: string;
  /** Where that Worker's account serves Workers: "<subdomain>.workers.dev". */
  workersHost: string;
  /** Whether a draft waits for someone's review, or goes straight to the site. */
  publish: "review" | "live";
}

export interface SiteList {
  /** The sites this person may edit. */
  forPerson(who: Identity): Promise<Site[]>;
}

/** The site called `id`, if this person may edit it. */
export async function siteFor(
  sites: SiteList,
  who: Identity,
  id: string,
): Promise<Site> {
  const site = (await sites.forPerson(who)).find((s) => s.id === id);
  // The same answer for "no such site" and "not yours".
  if (!site) throw new HttpError(404, "No site here that you can edit.");
  return site;
}

export interface SiteEnv {
  GH_REPO?: string;
  GH_INSTALLATION_ID?: string;
  PRODUCTION_BRANCH?: string;
  SITE_WORKER?: string;
  WORKERS_SUBDOMAIN?: string;
}

const REQUIRED = [
  "GH_REPO",
  "GH_INSTALLATION_ID",
  "PRODUCTION_BRANCH",
  "SITE_WORKER",
] as const;

/** Names of the variables a one-site editor is missing. */
export const missingSiteVars = (env: SiteEnv): string[] =>
  REQUIRED.filter((name) => !env[name]);

/**
 * One site, from the Worker's variables, open to everyone who can sign in.
 *
 * @param requestUrl The request being answered. An editor on workers.dev shares
 *   its account's subdomain with the site; on a custom domain, set
 *   WORKERS_SUBDOMAIN.
 */
export function sitesFromEnv(env: SiteEnv, requestUrl: string): SiteList {
  return {
    async forPerson() {
      const missing = missingSiteVars(env);
      if (missing.length)
        throw new HttpError(503, `The editor needs ${missing.join(", ")} set.`);

      const host = new URL(requestUrl).hostname;
      const workersHost = env.WORKERS_SUBDOMAIN
        ? `${env.WORKERS_SUBDOMAIN}.workers.dev`
        : host.endsWith(".workers.dev")
          ? host.split(".").slice(-3).join(".")
          : null;
      if (!workersHost)
        throw new HttpError(
          503,
          "The editor needs WORKERS_SUBDOMAIN set, since it isn't on workers.dev itself.",
        );

      const repo = env.GH_REPO!;
      const name = /^[\w.-]+\/([\w.-]+)$/.exec(repo)?.[1];
      if (!name) throw new HttpError(503, `GH_REPO must be "owner/name".`);
      return [
        {
          id: name,
          repo,
          installationId: env.GH_INSTALLATION_ID!,
          productionBranch: env.PRODUCTION_BRANCH!,
          origin: `https://${env.SITE_WORKER}.${workersHost}`,
          worker: env.SITE_WORKER!,
          workersHost,
          publish: "review",
        },
      ];
    },
  };
}
