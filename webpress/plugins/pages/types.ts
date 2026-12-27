export interface Page {
  id: number;
  slug: string;
  path: string;
  title: string;
  html: string;
  excerpt: string;
  parent: number;
  order: number;
  modified: string;
  featuredImage: string | null;
}
