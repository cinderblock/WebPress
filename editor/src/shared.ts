/**
 * One editor for many sites: a database of people and sites, and passkeys to
 * sign in. Each site says how it publishes. Configured by a copy of
 * wrangler.shared.example.jsonc.
 */

import { sitesFromDb } from "./db/sites";
import type { AppEnv } from "./git/github";
import {
  missingPasskeyVars,
  passkeySignIn,
  type PasskeyEnv,
} from "./signin/passkey";
import { createWorker } from "./worker";

export interface SharedEnv extends PasskeyEnv, AppEnv {}

export default createWorker<SharedEnv>({
  signIn: passkeySignIn,
  // Nobody gets this far without a session, which takes the database.
  sites: (env) => sitesFromDb(env.DB!),
  missing: missingPasskeyVars,
});
