import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

const target = process.env.API_TARGET ?? "http://localhost:8787";

export default defineConfig({
  plugins: [react()],
  // The pre-bundled dependencies of the dev server, kept in this checkout. Vite's default (node_modules/.vite) lands in
  // node_modules, which several checkouts of the repository may share through a link: another checkout's dev server or
  // browser tests then rewrite the bundles under this one's open page, which stops loading (« Outdated Optimize Dep »,
  // a reload, a blank page) — the browser tests failed now and then that way.
  cacheDir: fileURLToPath(new URL("./.vite-cache", import.meta.url)),
  server: {
    port: 5173,
    proxy: {
      "/p/": { target, changeOrigin: true },
      // No changeOrigin for the API: the server's CSRF guard compares Origin with Host (auth.ts
      // originAllowed), so rewriting Host to the API port made every browser POST (presence,
      // kpi-history…) answer 403 in dev. Keeping the dev origin as Host matches the prod setup
      // (web and API served from one origin).
      "/api": { target, changeOrigin: false, ws: true },
    },
  },
  build: { outDir: "dist", sourcemap: false },
});
