/** Which sites there are, and who may edit each, from the database. */

import type { D1Database } from "@cloudflare/workers-types";
import { asc, eq, getTableColumns } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { SiteList } from "../sites";
import { member, site } from "./schema";

export function sitesFromDb(db: D1Database): SiteList {
  return {
    forPerson: (who) =>
      drizzle(db)
        .select(getTableColumns(site))
        .from(site)
        .innerJoin(member, eq(member.siteId, site.id))
        .where(eq(member.userId, who.id))
        .orderBy(asc(site.id)),
  };
}
