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
  // One React only. With more than one installed copy in reach (a checkout of the repository nested in another one,
  // each with its own node_modules, as the agents' worktrees under .claude/worktrees are), Vite resolved `react` for
  // react-dom and zustand to another copy than the app's: two Reacts in the pre-bundled dependencies, and every hook
  // failed with « Cannot read properties of null (reading 'useState') » (web/scripts/ai-accounts.test.mjs).
  resolve: { dedupe: ["react", "react-dom"] },
  server: {
    port: 5173,
    proxy: {
      "/p/": { target, changeOrigin: true },
      "/api": { target, changeOrigin: true, ws: true },
    },
  },
  build: { outDir: "dist", sourcemap: false },
});
