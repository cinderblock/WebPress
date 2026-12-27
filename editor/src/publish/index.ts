/** What a site does with a draft that's ready. */

import type { ChangedFile, Git } from "../git/github";
import type { Identity } from "../signin";
import type { Site } from "../sites";
import { live } from "./live";
import { pullRequest } from "./pull-request";

/** A draft that has been sent for review. */
export interface Review {
  number: number;
  url: string;
}

export interface Publisher {
  /** The review this draft is waiting on, if it has been sent. */
  review(git: Git, draft: string, base: string): Promise<Review | null>;
  /** @returns The review it now waits on, or null if it's done. */
  publish(args: {
    git: Git;
    draft: string;
    base: string;
    who: Identity;
    changed: ChangedFile[];
    previewUrl: string;
  }): Promise<Review | null>;
}

export const publishers: Record<Site["publish"], Publisher> = {
  review: pullRequest,
  live,
};
