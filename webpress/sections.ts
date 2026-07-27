/**
 * Types + lookup for the generated section registry
 * (content/generated/sections.tsx), which lets plugins render into named
 * slots in the theme without the theme importing them.
 */

import type { ComponentType } from "react";

export interface SectionEntry {
  slot: string;
  order: number;
  /** Plugin that contributed it, for debugging. */
  plugin: string;
  Component: ComponentType;
}

/** Sections for one slot, in ascending `order`. */
export function sectionsFor(
  sections: SectionEntry[],
  slot: string,
): SectionEntry[] {
  return sections
    .filter((s) => s.slot === slot)
    .sort((a, b) => a.order - b.order);
}
