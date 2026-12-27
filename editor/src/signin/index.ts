/**
 * Who is making a request.
 *
 * The editor commits to repositories as a trusted GitHub App, so this is all
 * that stands between the public internet and write access. A `SignIn` never
 * returns a stand-in identity: it returns a person, or it throws.
 */

export interface Identity {
  /** Commits are authored with both. */
  name: string;
  email: string;
}

export interface SignIn {
  identify(request: Request): Promise<Identity>;
  /** Why anyone at all can get in, or null when sign-in is enforced. */
  unprotected: string | null;
}
