/**
 * An editor for one site: set up with variables, with Cloudflare Access to sign
 * in, and pull requests to publish. Configured by wrangler.jsonc.
 */

import type { AppEnv } from "./git/github";
import {
  accessSignIn,
  missingAccessVars,
  type AccessEnv,
} from "./signin/access";
import { missingSiteVars, sitesFromEnv, type SiteEnv } from "./sites";
import { createWorker } from "./worker";

export interface Env extends AccessEnv, AppEnv, SiteEnv {}

export default createWorker<Env>({
  signIn: accessSignIn,
  sites: (env, request) => sitesFromEnv(env, request.url),
  missing: (env) => [...missingSiteVars(env), ...missingAccessVars(env)],
});
