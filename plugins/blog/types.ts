export interface Post {
  id: number;
  slug: string;
  path: string;
  title: string;
  date: string;
  modified: string;
  html: string;
  excerpt: string;
  categories: string[];
  tags: string[];
  featuredImage: string | null;
}

/** Slim metadata for index pages — no article HTML. */
export interface PostIndex {
  id: number;
  slug: string;
  path: string;
  title: string;
  date: string;
  excerpt: string;
  categories: string[];
  featuredImage: string | null;
}
