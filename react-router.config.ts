import type { Config } from "@react-router/dev/config";
import { renameSync, rmdirSync } from "node:fs";
import { join } from "node:path";
import prerender from "./content/generated/prerender.json";

// Every URL that gets prerendered to static HTML, assembled by the build from
// plugin collections and routes (webpress/build.ts). Content keeps its own
// paths — posts at /YYYY/MM/DD/slug/, events at /event/<slug>/[<date>/] — so
// links migrated from WordPress keep resolving.
export default {
  ssr: false,
  // Plus the not-found page: /404 matches no document, so the kernel's
  // catch-all route renders its 404 there.
  prerender: [...(prerender as string[]), "/404"],
  // Workers static assets answers unknown paths with /404.html and a 404
  // status ("not_found_handling" in wrangler.jsonc).
  async buildEnd({ reactRouterConfig }) {
    const client = join(reactRouterConfig.buildDirectory, "client");
    renameSync(join(client, "404", "index.html"), join(client, "404.html"));
    rmdirSync(join(client, "404"));
  },
} satisfies Config;
