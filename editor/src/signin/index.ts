/**
 * Who is making a request.
 *
 * The editor commits to repositories as a trusted GitHub App, so this is all
 * that stands between the public internet and write access. A `SignIn` never
 * returns a stand-in identity: it returns a person, or it throws.
 */

export interface Identity {
  /** Stays the same if their name or email changes. */
  id: string;
  /** Commits are authored with both. */
  name: string;
  email: string;
}

export interface SignIn {
  /** What the page should offer someone who is signed out, or signing out. */
  kind: "access" | "passkey";
  identify(request: Request): Promise<Identity>;
  /** Why anyone at all can get in, or null when sign-in is enforced. */
  unprotected: string | null;
  /** Answers requests that are part of signing in, or null for any other. */
  answer?(request: Request): Promise<Response | null>;
}
