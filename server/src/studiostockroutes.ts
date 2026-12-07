/**
 * F9 — stock cutaways seen from the studio (docs/STUDIO-VIDEO.md):
 *  - GET/PUT/DELETE /studio-stock/keys[/:provider]: the account's own keys for the stock libraries (never sent back).
 *  - POST /bots/:id/studio-stock/search: the bot's own library first (the owner's uploads whose name matches), then
 *    each stock library that has a key; a library without one is skipped quietly and named in the answer, so the
 *    panel can say how to add one. Nothing is cached on the server.
 *  - GET /bots/:id/studio-stock/thumb: a still of a result, fetched from that library's picture host only.
 *  - POST /bots/:id/studio-stock/pick: downloads ONLY the clip the owner chose, as a background job (studiotasks.ts):
 *    the clip is asked again by its id with the key (no address or credit is taken from the browser), saved as
 *    uploads/stock-<provider>-<id>.mp4, and its credit is recorded (studiostockrecord.ts). The editor then places it.
 */
import type { Hono } from "hono";
import { attachmentAt, listFiles, storeBytes } from "./computer.js";
import { bots } from "./store.js";
import type { StudioCredit } from "./studiocutaways.js";
import { isStockProvider, StockKeyError, stockKeys } from "./studiostockkeys.js";
import { downloadStockFile, fetchStockThumb, StockError, stockAdapters, type StockHit } from "./studiostockproviders.js";
import { recordStockCredit, stockCreditOf } from "./studiostockrecord.js";
import { enqueueStudioTask, registerStudioTaskRunner, StudioTaskError } from "./studiotasks.js";

const noStore = { "cache-control": "no-store" };
const media = /\.(?:mp4|webm|mov|png|jpe?g|webp)$/i;
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const stopWords = new Set(["des", "les", "une", "sur", "avec", "dans", "pour", "the", "and", "with", "from", "qui", "que", "aux", "par"]);

/** The owner's uploads whose file name shares a word with the description (their own footage is always offered first). */
export function librarySearch(botId: string, query: string, max = 3) {
  const words = fold(query).split(/[^a-z0-9]+/).filter(w => w.length > 2 && !stopWords.has(w));
  if (!words.length) return [];
  return listFiles(botId, "uploads")
    .filter(f => !f.dir && media.test(f.name) && !/^stock-(?:pexels|pixabay)-/i.test(f.name))
    .map(f => ({ f, score: words.filter(w => fold(f.name).includes(w)).length }))
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score || b.f.modifiedAt - a.f.modifiedAt)
    .slice(0, max)
    .map(({ f }) => ({ path: "uploads/" + f.name, name: f.name, kind: /\.(?:mp4|webm|mov)$/i.test(f.name) ? "video" as const : "image" as const }));
}

const keysView = (userId: string) => stockKeys.list(userId).map(k => ({
  ...k, label: stockAdapters[k.provider].label, signup: stockAdapters[k.provider].signup,
  licence: stockAdapters[k.provider].licence, licenceUrl: stockAdapters[k.provider].licenceUrl,
}));

const stockFileName = (provider: string, id: string) => `stock-${provider}-${id}.mp4`;

registerStudioTaskRunner("stock", async (input: { provider: string; id: string }, ctx) => {
  if (!isStockProvider(input.provider)) throw new StudioTaskError("Banque d’images inconnue.");
  const adapter = stockAdapters[input.provider];
  const path = "uploads/" + stockFileName(adapter.id, input.id);
  // Picked again (another cutaway, a second tab): the clip already downloaded is used again, with its credit.
  const known = stockCreditOf(ctx.bot.id, path);
  const there = attachmentAt(ctx.bot.id, path);
  const key = stockKeys.secret(ctx.user.id, adapter.id);
  if (!key && !(known && there)) throw new StudioTaskError(`Ajoute d’abord ta clé ${adapter.label} dans Images d’illustration.`);
  ctx.stage("downloading");
  try {
    const found = key ? await adapter.item(key, input.id, ctx.signal) : null;
    if (known && there) return { path, name: there.name, seconds: found?.hit.seconds ?? 0, credit: known };
    if (!found) throw new StudioTaskError("Ce plan n’est plus disponible sur " + adapter.label + ". Choisis-en un autre.");
    const bytes = await downloadStockFile(adapter, found.file, ctx.signal);
    if (!ctx.stillOwned()) throw new StudioTaskError("Téléchargement annulé.");
    const att = storeBytes(ctx.bot.id, "uploads", stockFileName(adapter.id, input.id), bytes);
    const credit: StudioCredit = {
      path: att.path, provider: adapter.id, author: found.hit.author, ...(found.hit.authorUrl ? { authorUrl: found.hit.authorUrl } : {}),
      page: found.hit.page, licence: adapter.licence, licenceUrl: adapter.licenceUrl, downloadedAt: Date.now(),
    };
    recordStockCredit(ctx.bot.id, credit);
    return { path: att.path, name: att.name, seconds: found.hit.seconds, width: found.file.width, height: found.file.height, credit };
  } catch (error) {
    if (error instanceof StudioTaskError) throw error;
    if (ctx.signal.aborted) throw new StudioTaskError("Téléchargement annulé.");
    if (error instanceof StockError) throw new StudioTaskError(stockProblem(adapter.label, error.code));
    throw new StudioTaskError("Le plan n’a pas pu être téléchargé. Réessaie.");
  }
});

function stockProblem(label: string, code: StockError["code"]) {
  return code === "key" ? `${label} refuse la clé enregistrée. Vérifie-la dans Images d’illustration.`
    : code === "limit" ? `${label} limite le nombre de recherches : réessaie dans quelques minutes.`
    : `${label} ne répond pas pour l’instant. Réessaie dans un moment.`;
}

export function registerStudioStock(api: Hono<any>) {
  const botOf = (c: any) => {
    const bot = bots.owned(c.get("user").id, c.req.param("id") ?? "");
    return bot && bot.kind === "agent" && !bot.hidden ? bot : null;
  };
  api.get("/studio-stock/keys", c => c.json({ keys: keysView(c.get("user").id) }, 200, noStore));
  api.put("/studio-stock/keys/:provider", async c => {
    const user = c.get("user"), provider = c.req.param("provider");
    if (!isStockProvider(provider)) return c.json({ error: "Banque d’images inconnue." }, 404);
    const body = await c.req.json().catch(() => null);
    try { stockKeys.set(user.id, provider, body?.key); }
    catch (error) { return c.json({ error: error instanceof StockKeyError ? error.message : "Clé invalide." }, 400); }
    return c.json({ keys: keysView(user.id) }, 200, noStore);
  });
  api.delete("/studio-stock/keys/:provider", c => {
    const user = c.get("user"), provider = c.req.param("provider");
    if (!isStockProvider(provider)) return c.json({ error: "Banque d’images inconnue." }, 404);
    stockKeys.remove(user.id, provider);
    return c.json({ keys: keysView(user.id) }, 200, noStore);
  });
  api.post("/bots/:id/studio-stock/search", async c => {
    const bot = botOf(c);
    if (!bot) return c.notFound();
    const body = await c.req.json().catch(() => null);
    const query = typeof body?.query === "string" ? body.query.replace(/\s+/g, " ").trim() : "";
    const aspect = ["vertical", "wide", "square"].includes(body?.aspect) ? body.aspect : "vertical";
    if (!query || query.length > 160) return c.json({ error: "Décris ce que l’image doit montrer (160 caractères au plus)." }, 400);
    const user = c.get("user");
    const stock: (StockHit & { thumb: string })[] = [];
    const skipped: string[] = [], failed: { provider: string; message: string }[] = [];
    await Promise.all(Object.values(stockAdapters).map(async adapter => {
      const key = stockKeys.secret(user.id, adapter.id);
      if (!key) { skipped.push(adapter.id); return; }
      try {
        for (const hit of await adapter.search(key, query, aspect, c.req.raw.signal))
          stock.push({ ...hit, thumb: `/api/bots/${encodeURIComponent(bot.id)}/studio-stock/thumb?${new URLSearchParams({ provider: adapter.id, u: hit.thumb })}` });
      } catch (error) {
        failed.push({ provider: adapter.id, message: stockProblem(adapter.label, error instanceof StockError ? error.code : "down") });
      }
    }));
    stock.sort((a, b) => a.provider.localeCompare(b.provider));
    return c.json({ library: librarySearch(bot.id, query), stock: stock.slice(0, 6), skipped: skipped.sort(), failed }, 200, noStore);
  });
  api.get("/bots/:id/studio-stock/thumb", async c => {
    const bot = botOf(c), provider = c.req.query("provider") ?? "";
    if (!bot || !isStockProvider(provider)) return c.notFound();
    const got = await fetchStockThumb(stockAdapters[provider], c.req.query("u") ?? "", c.req.raw.signal);
    if (!got) return c.notFound();
    return c.body(new Uint8Array(got.bytes), 200, { "content-type": got.type, ...noStore, "x-content-type-options": "nosniff" });
  });
  api.post("/bots/:id/studio-stock/pick", async c => {
    const bot = botOf(c);
    if (!bot) return c.notFound();
    const body = await c.req.json().catch(() => null);
    if (!isStockProvider(body?.provider) || typeof body?.id !== "string" || !/^\d{1,15}$/.test(body.id))
      return c.json({ error: "Choisis un plan dans les résultats." }, 400);
    try {
      return c.json({ job: enqueueStudioTask(bot, c.get("user"), "stock", `${body.provider}-${body.id}`, { provider: body.provider, id: body.id }, 25,
        "Un plan est déjà en train d’être téléchargé. Attends qu’il arrive ou arrête-le.") }, 202);
    } catch (error) {
      return c.json({ error: (error as Error).message, code: "busy" }, 409);
    }
  });
}
