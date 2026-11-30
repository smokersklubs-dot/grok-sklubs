// Screenshots of the chat-and-interface batch, at 390 and 1440 px, light and dark → docs/screenshots/chatui/:
// the chat (source pills, an e-mail card with To / Cc, the 👍 and new-note lines, a kept draft, « / » with the built-in
// commands; section=chat with rows played into the store), and GalleryChatUi.tsx views (one conversation by hand, a second
// conversation beside, the memory counter and bulk bar, « Demander au journal », the Doctor's « Corriger », the screen
// problems, a display error), « Mode Simple » on the chat's « + » menu.
//
//   node web/scripts/shots-chatui.mjs        (starts its own Vite dev server; needs Playwright's Chromium)
import { createServer } from "vite";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "../docs/screenshots/chatui");
mkdirSync(OUT, { recursive: true });
const server = await createServer({ root: ROOT, logLevel: "error", server: { port: 0, strictPort: false } });
await server.listen();
const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
const browser = await chromium.launch();
const problems = [];
const BOT = "bot_gallery";
const LONG = process.argv.includes("--long");
const playRows = (page, long) => page.evaluate(([bot, long]) => {
  const s = window.__galleryStore.getState();
  const gen = s.threads[bot].generation;
  const top = Math.max(...s.threads[bot].rows.map((r) => r.seq));
  const row = (seq, body) => ({ botId: bot, generation: gen, seq, rev: 1, createdAt: Date.now(), body });
  s.applyEvent({ type: "rows", botId: bot, generation: gen, rows: [
    row(top + 1, { kind: "message", role: "user", text: "Compare les prix des vélos cargo et prépare un e-mail pour Camille." }),
    row(top + 2, { kind: "message", role: "assistant", text: `D'après [Le Monde](https://www.lemonde.fr/economie/article/velos-cargo) et https://www.service-public.fr/particuliers/vosdroits/F36000, l'aide va jusqu'à 2 000 €. Voir aussi <https://insee.fr/fr/statistiques>${long ? " et https://un-site-avec-un-nom-de-domaine-vraiment-tres-long-pour-voir.example.org/page" : ""}.`, sources: [{ url: "https://www.lemonde.fr/economie/article/velos-cargo", title: "Le Monde" }, { url: "https://www.ademe.fr/velo", title: "ADEME" }] }),
    row(top + 3, { kind: "card", card: { type: "approval", approvalId: "apr_gallery_mail", title: "Envoyer un e-mail depuis Gmail ?", detail: "to: camille@example.fr\nsubject: Vélos cargo\nbody: Bonjour Camille, …", tool: "Gmail: mail_send", source: "Gmail", status: "pending", draft: { to: long ? "Camille Martin-Dupont <camille.martin-dupont@une-adresse-tres-longue.example.fr>" : "camille@example.fr", cc: "", subject: "Vélos cargo", body: "Bonjour Camille,\n\nVoici la comparaison des prix.\n\nBonne journée" } } }),
    row(top + 4, { kind: "notice", tone: "info", text: "👍 — jiren lance ce qu’il a proposé. Tout ce qui demande ton accord te sera quand même demandé." }),
    row(top + 5, { kind: "notice", tone: "info", text: "🧠 Nouvelle note retenue : « Préfère les réunions le matin ». Tu peux la voir, la changer ou la retirer dans la Mémoire du bot." }),
  ] });
}, [BOT, long]);
try {
  for (const [w, h] of [[390, 844], [1440, 900]]) {
    for (const theme of ["light", "dark"]) {
      const mobile = w < 800;
      const open = async (query, init) => {
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: mobile, hasTouch: mobile, locale: "fr-FR", colorScheme: theme });
        if (init) await ctx.addInitScript(init);
        const page = await ctx.newPage();
        page.on("pageerror", (e) => { if (!/gallery: a part that cannot be drawn/.test(e.message)) problems.push(`${query} ${w} ${theme}: ${e.message}`); });
        await page.goto(`${base}?dev=gallery&embed=1&theme=${theme}${LONG ? "&long=1" : ""}${query}`, { waitUntil: "networkidle" });
        await page.waitForTimeout(500);
        return { ctx, page };
      };
      const done = async (ctx, page, name, full = true) => {
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        if (overflow > 1) problems.push(`${name} ${w} ${theme}: horizontal overflow ${overflow}px`);
        await page.screenshot({ path: join(OUT, `${name}-${w}-${theme}.png`), fullPage: full });
        await ctx.close();
      };
      const need = async (page, sel, name, n = 1) => { try { await page.waitForSelector(sel, { timeout: 4000 }); const c = await page.locator(sel).count(); if (c < n) problems.push(`${name} ${w} ${theme}: ${c} × ${sel}, expected ${n}`); } catch { problems.push(`${name} ${w} ${theme}: missing ${sel}`); } };
      // The chat: pills, the e-mail card's To / Cc, the two lines, a kept draft.
      { const { ctx, page } = await open("&section=chat&test=1", () => { try { localStorage.setItem("sklubot.draft.bot_gallery:1", JSON.stringify({ text: "Un brouillon pas fini pour Camille", files: [{ name: "devis.pdf", path: "uploads/x/devis.pdf", mime: "application/pdf", size: 120000 }], at: Date.now() })); } catch { /* a sandboxed frame */ } });
        await page.waitForFunction(() => !!window.__galleryStore);
        await playRows(page, LONG); await page.waitForTimeout(300);
        await need(page, ".source-pill", "chat", 4); await need(page, ".draft-editor input", "chat", 2); await need(page, ".draft-kept", "chat");
        await page.evaluate(() => { const el = document.querySelector(".transcript"); el.scrollTop = el.scrollHeight; });
        await page.screenshot({ path: join(OUT, `chat-${w}-${theme}.png`) });
        await page.evaluate(() => [...document.querySelectorAll(".sources")].pop().scrollIntoView({ block: "center" }));
        await done(ctx, page, "pills", false); }
      { const { ctx, page } = await open("&section=chat&test=1");
        await page.locator("textarea.composer-input").fill("/");
        await need(page, ".slash-builtin", "slash", 8);
        await done(ctx, page, "slash", false); }
      { const { ctx, page } = await open("&section=chat&test=1", () => { try { localStorage.setItem("sklubot.simpleMode", "1"); } catch { /* a sandboxed frame */ } });
        await page.locator(".composer-plus").click(); await page.waitForTimeout(200);
        await done(ctx, page, "simple-menu", false); }
      { const { ctx, page } = await open("&section=chatui&view=convs");
        await need(page, ".conv", "convs", 3);
        await page.locator(".conv").nth(1).getByRole("button", { name: "Partager, archiver ou supprimer" }).click();
        await need(page, ".conv-actions", "convs");
        await page.locator(".conv-actions").getByRole("button", { name: "Créer un lien de lecture" }).click(); await page.waitForTimeout(300);
        await need(page, ".conv-share-url", "convs");
        await done(ctx, page, "convs"); }
      if (!mobile) { const { ctx, page } = await open("&section=chatui&view=parallel"); await need(page, ".parallel-chat", "parallel", 2); await done(ctx, page, "parallel", false); }
      { const { ctx, page } = await open("&section=chatui&view=memory"); await need(page, ".memory-counter", "memory"); await page.locator(".memory-pick").nth(0).check(); await page.locator(".memory-pick").nth(2).check(); await need(page, ".memory-bulk .btn", "memory", 2); await done(ctx, page, "memory"); }
      { const { ctx, page } = await open("&section=chatui&view=journal"); await page.locator(".journal-ask input").fill("Quels e-mails Léa a envoyés cette semaine ?"); await page.locator(".journal-ask button[type=submit]").click(); await need(page, ".journal-ask-answer li", "journal", 3); await done(ctx, page, "journal"); }
      { const { ctx, page } = await open("&section=chatui&view=doctor"); await need(page, ".doctor-autofix", "doctor", 2); const n = await page.locator(".doctor-row.is-critical .doctor-autofix").count(); if (n !== 1) problems.push(`doctor ${w} ${theme}: ${n} fix buttons on critical lines, expected 1 (the secret stays a step card)`); await done(ctx, page, "doctor"); }
      { const { ctx, page } = await open("&section=chatui&view=screen"); await need(page, ".screen-problem", "screen", 4); await done(ctx, page, "screen"); }
      { const { ctx, page } = await open("&section=chatui&view=error"); await need(page, ".display-error", "error", 2); await done(ctx, page, "error"); }
    }
  }
} finally {
  await browser.close();
  await server.close();
}
console.log(problems.length ? `Problems:\n${problems.join("\n")}` : `OK: screenshots in ${OUT}`);
process.exit(problems.length ? 1 : 0);
