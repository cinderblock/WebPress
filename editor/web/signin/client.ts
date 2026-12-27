/** The browser's side of src/signin/passkey.ts. Each throws if it didn't work. */

import { passkeyClient } from "@better-auth/passkey/client";
import { createAuthClient } from "better-auth/client";

const auth = createAuthClient({ plugins: [passkeyClient()] });

interface Failure {
  code?: string;
  message?: string;
  status: number;
}

/** What the browser says when someone closes its window, or takes too long. */
const CANCELLED = new Set([
  "AUTH_CANCELLED",
  "ERROR_CEREMONY_ABORTED",
  "ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY",
]);

/** The device a link was opened on can already sign its person in. */
export class HasPasskey extends Error {}

function check(error: Failure | null, cancelled: string, refused: string) {
  if (!error) return;
  if (error.code === "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED")
    throw new HasPasskey(
      "This device already has your passkey. Sign in with it instead.",
    );
  if (CANCELLED.has(error.code ?? "")) throw new Error(cancelled);
  if (error.code === "BAD_INVITE") throw new Error(error.message);
  if (error.status >= 500 || error.status === 0)
    throw new Error(
      "The editor's server didn't answer. Try again in a minute.",
    );
  throw new Error(refused);
}

export async function signIn(): Promise<void> {
  const { error } = await auth.signIn.passkey();
  check(
    error as Failure | null,
    "You weren't signed in. Try again when you're ready.",
    "That passkey doesn't work here. If you have another one, try that, or ask for a new link.",
  );
}

/** Make a passkey for whoever the invite is for, and sign them in. */
export async function acceptInvite(token: string): Promise<void> {
  const cancelled = "No passkey was made. Try again when you're ready.";
  const refused =
    "That didn't work. Try again, or open the link on another device.";
  // Otherwise the passkey would be for whoever used this browser last.
  const { error: staying } = await auth.signOut();
  check(staying as Failure | null, cancelled, refused);
  const { error } = await auth.passkey.addPasskey({
    context: token,
    createSession: true,
  });
  check(error as Failure | null, cancelled, refused);
}

export async function signOut(): Promise<void> {
  const { error } = await auth.signOut();
  if (error) throw new Error("You're still signed in. Try signing out again.");
}

/** Make a session that's in use last longer. */
export const renew = () => auth.getSession();
