/**
 * Where a branch of a site can be read.
 *
 * The site is a Worker on Workers Builds: the production branch deploys to the
 * live site, and every other branch gets a preview at
 * `<branch>-<worker>.<subdomain>.workers.dev`.
 */

import type { Site } from "./sites";

type Hosted = Pick<
  Site,
  "origin" | "worker" | "workersHost" | "productionBranch"
>;

/** Cloudflare's form of a branch name: lowercase, hyphens for the rest. */
export const branchAlias = (branch: string) =>
  branch
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/**
 * The production branch has no preview of its own: asking for one gives a
 * hostname that doesn't exist.
 */
export const branchUrl = (site: Hosted, branch: string) =>
  branch === site.productionBranch
    ? `${site.origin}/`
    : `https://${branchAlias(branch)}-${site.worker}.${site.workersHost}/`;
