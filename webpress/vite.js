/**
 * The engine's Vite plugin.
 *
 * Plugin components read the site's generated data and its theme, neither of
 * which they can reach by a relative path once the engine is installed as a
 * package. Two aliases stand in for them. The site's tsconfig.json has the
 * same two under `paths`, for the type checker:
 *
 *   ~site/...   the site's root, e.g. ~site/content/generated/pages.json
 *   ~/...       the site's theme, app/. The bundled plugins use
 *               ~/components/Prose, ~/lib/format, ~/lib/site, and
 *               ~/lib/useNow.
 *
 * JavaScript, unlike the rest: Node loads it straight from vite.config.ts.
 */

/**
 * @param {string} root The site's root folder.
 * @returns {import("vite").Plugin}
 */
export function webpress(root) {
  const dir = root.replaceAll("\\", "/");
  return {
    name: "webpress",
    config: () => ({
      resolve: {
        alias: [
          { find: /^~site\//, replacement: `${dir}/` },
          { find: /^~\//, replacement: `${dir}/app/` },
        ],
      },
      // The engine ships TypeScript and imports the site's files, so Vite has
      // to build it along with the site instead of leaving it to Node.
      ssr: { noExternal: ["webpress"] },
    }),
  };
}
