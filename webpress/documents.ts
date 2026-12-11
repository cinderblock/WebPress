/**
 * Types for the generated document registry (content/generated/documents.tsx)
 * and the lookup the kernel's `*` route uses.
 *
 * A "document" is any record addressable by URL path — a page, a post, or
 * whatever a plugin registers. Each document source pairs its records with the
 * component that renders one.
 */

import type { ComponentType } from "react";
import { canonicalPath } from "./paths";

export interface DocumentRecord {
  path: string;
  title: string;
  html: string;
  excerpt?: string;
  [key: string]: unknown;
}

export interface DocumentSourceEntry {
  /** Collection name, e.g. "pages". */
  collection: string;
  /** Plugin that registered it, for debugging. */
  plugin: string;
  records: DocumentRecord[];
  Component: ComponentType<{ doc: DocumentRecord }>;
}

export interface ResolvedDocument {
  source: DocumentSourceEntry;
  doc: DocumentRecord;
}

/** First source claiming this pathname wins (config order). */
export function resolveDocument(
  sources: DocumentSourceEntry[],
  pathname: string,
): ResolvedDocument | undefined {
  const want = canonicalPath(pathname);
  for (const source of sources) {
    const doc = source.records.find((r) => r.path === want);
    if (doc) return { source, doc };
  }
  return undefined;
}
