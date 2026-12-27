import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Builds the editor's pages (web/) into dist/, which its Worker serves.
export default defineConfig({
  root: "web",
  // Not under web/, where Vite would put it by default.
  cacheDir: "../node_modules/.vite",
  plugins: [react()],
  build: { outDir: "../dist", emptyOutDir: true },
  server: {
    port: 9998,
    strictPort: true,
    // `wrangler dev` answers the API. A pattern, since a plain "/api" would also
    // take the source file /api.ts.
    proxy: { "^/api/": "http://127.0.0.1:8787" },
  },
});
