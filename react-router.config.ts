import type { Config } from "@react-router/dev/config";
import prerender from "./content/generated/prerender.json";

// Every URL that gets prerendered to static HTML, assembled by the build from
// plugin collections and routes (webpress/build.ts). Content keeps its own
// paths — posts at /YYYY/MM/DD/slug/, events at /event/<slug>/[<date>/] — so
// links migrated from WordPress keep resolving.
export default {
  ssr: false,
  prerender: prerender as string[],
} satisfies Config;
