/** Straight to the branch, with nobody else's approval. */

import type { Publisher } from ".";
import { HttpError } from "../errors";

export const live: Publisher = {
  review: async () => null,

  async publish({ git, draft, base }) {
    // Once the draft has everything the branch does, the branch can move up to
    // it. The commits stay the person's own.
    if (!(await git.merge(draft, base)))
      throw new HttpError(
        409,
        "This can't be published: the site has newer changes to the same text. Copy what you want to keep, discard the draft, and make your changes again.",
      );
    if (!(await git.moveUp(base, draft)))
      throw new HttpError(
        409,
        "Someone else published at the same moment. Try again.",
      );
    await git.deleteBranch(draft);
    return null;
  },
};
