/**
 * What "Publish" does with a draft.
 *
 * One way today: open a pull request, for someone to review and merge
 * (`pull-request.ts`). Publishing straight to the live site would be another
 * `Publisher`.
 */

import type { Git } from "../git/github";
import type { Identity } from "../signin";

/** A draft that has been sent for review. */
export interface Review {
  number: number;
  url: string;
}

export interface Publisher {
  /** The review this draft is waiting on, if it has been sent. */
  review(git: Git, draft: string, base: string): Promise<Review | null>;
  publish(args: {
    git: Git;
    draft: string;
    base: string;
    who: Identity;
    changed: { path: string; status: string }[];
    previewUrl: string;
    title?: string;
  }): Promise<Review>;
}
