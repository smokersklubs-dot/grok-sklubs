import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Hono } from "hono";
import { missingLegal, sellsSomething } from "./clientshared/legalDetails.js";
import { config } from "./config.js";
import { hostedMode, hostedSettings, plans } from "./hosted.js";

/**
 * Hosted mode: /sitemap.xml with the public pages, announced in /robots.txt — only once the operator has filled in the
 * legal details, so search engines are not sent to incomplete legal pages. Before that, and with the mode off, both
 * addresses answer as they always did (robots.txt: the web app's own file, web/public/robots.txt).
 */
export function registerSitemap(site: Hono<any>, hostedPages: string[]) {
  const ready = () => {
    if (!hostedMode()) return false;
    const s = hostedSettings.get();
    return missingLegal(s.legal, sellsSomething(plans.offered(), s.creditsForSale)).length === 0;
  };
  const headers = { "cache-control": "public, max-age=3600", "x-content-type-options": "nosniff" };
  site.get("/sitemap.xml", async (c, next) => {
    if (!ready()) return next();
    const urls = ["/", "/telecharger", ...hostedPages, "/confidentialite", "/privacy"].map((p) => `  <url><loc>${config.publicUrl}${p}</loc></url>\n`).join("");
    return c.body(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}</urlset>\n`, 200, { ...headers, "content-type": "application/xml; charset=utf-8" });
  });
  site.get("/robots.txt", async (c, next) => {
    if (!ready()) return next();
    const file = path.join(config.webDist, "robots.txt");
    const rules = existsSync(file) ? readFileSync(file, "utf8").trimEnd() : "User-agent: *\nDisallow: /api/";
    return c.text(`${rules}\n\nSitemap: ${config.publicUrl}/sitemap.xml\n`, 200, headers);
  });
}
