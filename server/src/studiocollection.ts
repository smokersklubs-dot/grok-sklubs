import { Hono } from "hono";
import { createReadStream, lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";

// Only operator-curated files, never a bot workspace. Mount after the account checks.
export function studioCollection(dir: string) {
  function catalog() {
    try {
      if (!lstatSync(dir).isDirectory()) return null;
      const manifest = join(dir, "catalog.json");
      if (!lstatSync(manifest).isFile()) return null;
      const data = JSON.parse(readFileSync(manifest, "utf8"));
      if (typeof data.title !== "string" || !Array.isArray(data.films)) return null;
      const films: { file: string; title: string }[] = [];
      for (const film of data.films) {
        if (typeof film.title !== "string" || typeof film.file !== "string" ||
            !/^[a-z0-9_-]{1,60}\.mp4$/.test(film.file) || !lstatSync(join(dir, film.file)).isFile()) return null;
        films.push({ file: film.file, title: film.title });
      }
      return { title: data.title, films };
    } catch { return null; }
  }
  const app = new Hono();
  app.use("*", async (c, next) => {
    c.header("Cache-Control", "private, no-store");
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Cross-Origin-Resource-Policy", "same-origin");
    await next();
  });
  app.get("/", c => c.json(catalog()));
  app.get("/:file", c => {
    const file = c.req.param("file");
    if (!catalog()?.films.some(f => f.file === file)) return c.notFound();
    const path = join(dir, file);
    const { size } = lstatSync(path);
    const range = /^bytes=(\d*)-(\d*)$/.exec(c.req.header("range") ?? "");
    const start = range ? range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2])) : 0;
    const end = range?.[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start > end || start >= size) return c.body(null, 416, { "content-range": "bytes */" + size });
    c.header("Accept-Ranges", "bytes");
    c.header("Content-Type", "video/mp4");
    c.header("Content-Length", String(end - start + 1));
    if (range) c.header("Content-Range", "bytes " + start + "-" + end + "/" + size);
    return c.body(Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream, range ? 206 : 200);
  });
  return app;
}
