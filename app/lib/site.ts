/**
 * Site identity, navigation, and socials.
 *
 * The editable DATA lives in committed config files under `content/config/`
 * (so the in-browser editor can round-trip it, and edits are traceable in
 * git). This module just types that data. Structure and layout stay in code —
 * only the lists/values are content.
 */

import siteData from "../../content/config/site.json";
import socialsData from "../../content/config/socials.json";
import navData from "../../content/config/navigation.json";

export interface SiteInfo {
  name: string;
  tagline: string;
  description: string;
  /** Canonical production origin, e.g. "https://example.com". */
  url: string;
  /** IANA timezone events are entered in, e.g. "America/Los_Angeles". */
  timezone: string;
}
export const SITE = siteData as SiteInfo;

export interface Social {
  label: string;
  href: string;
}
export const SOCIALS = socialsData as Social[];

export interface NavLink {
  label: string;
  to: string;
}
export interface NavGroup {
  label: string;
  to?: string;
  children?: NavLink[];
}

/**
 * Primary nav, straight from content/config/navigation.json — a menu tree of
 * groups with optional dropdown children (WordPress-menu-like, but in git).
 */
export const NAV = navData as NavGroup[];
