/** Slim post index — safe to import from list/landing pages. */

import postsIndexData from "~site/content/generated/posts-index.json";
import type { PostIndex } from "./types";

export const postsIndex = postsIndexData as PostIndex[];
