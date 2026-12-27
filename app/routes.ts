/**
 * Routes are assembled from webpress.config.ts — the theme's home page, then
 * every plugin's routes, then the kernel's catch-all document route. To add or
 * remove a route, add or remove a plugin; don't edit this file.
 */

import type { RouteConfig } from "@react-router/dev/routes";
import config from "../webpress.config";
import { collectRoutes } from "webpress/routes";

export default collectRoutes(config, import.meta.dirname) satisfies RouteConfig;
