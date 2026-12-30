// L50: first of all, the « un seul serveur » lock on the data folder (datalock.ts), before the database opens.
import "./datalockboot.js"; import { tr } from "./i18n.js";
import { workflowResults } from "./workflow-result-runtime.js";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { isWorkPath } from "./clientshared/workpaths.js";
import { missingLegal, sellsSomething } from "./clientshared/legalDetails.js";
import { hostedMode, hostedSettings, plans } from "./hosted.js";
import { Hono } from "hono";
import { closeAllDesktops, computerKind, initComputer } from "./computer.js";
import { startFreeComputers } from "./freecomputers.js";
import { setLookSource, setTaskRunning } from "./linux.js"; import { setAccountResume } from "./accountcomputers.js";
import { bots, users } from "./store.js";
import { assertConfig, config } from "./config.js";
import { checkDataKeys } from "./datakey.js"; import { sealedCheck, sealedWarning } from "./sealedcheck.js";
import { startSessionSweep } from "./twofactor.js";
import { startUploadSweep } from "./uploadparts.js";
import { sweepExtractions } from "./botfileops.js"; import { sweepDeliveryFolders } from "./workboardpr.js";
import { connectors } from "./connectors.js";
import { localTools } from "./localtools.js";
import { defaultModelRef, listProviders } from "./llm/index.js";
import { api, botLinkRoutes, site } from "./routes.js";
import { closeAllBotLinks, initBotLinks } from "./botlink.js";
import { membersOf, sharedComputers } from "./sharedcomputers.js";
import { startDiskWatchdog } from "./diskwatch.js";
import { startScheduler } from "./scheduler.js";
import { startNativeTerminalWatch } from "./native-terminal.js";
import { startAutoBackup } from "./autobackup.js";
import { startGithubIssueWorker } from "./githubissues.js";
import { startStudioExports } from "./studiomp4.js";
import { startSocial } from "./social-service.js";
import { startHealthChecks } from "./health.js";
import { startSentinel } from "./sentinel/index.js";
import { startAnnouncements } from "./announcements.js";
import { installErrorCounter, noteSignal } from "./sentinel/signals.js";
import { attachLiveScreens } from "./vnc.js";
import { relayUpgrade } from "./relay.js";
import { registerWebBotAuthDirectory } from "./botrouteroutes.js"; import "./botforward.js"; // L169: key directory, browser tunnel
import { closeLeftOpenWatchNotices } from "./agent/watch.js";
import { continueAfterStepLimit, expireOrphanApprovals, interrupt, isRunning, recoverInterruptedTurns, startJobWatch } from "./agent/loop.js";
import { recoverUnconfirmedAsks } from "./agent/team.js";
// D-23 (accountcomputers.ts): a bot with a task running keeps its account's computer; a card goes on by itself once it is free.
setTaskRunning(isRunning); setAccountResume(continueAfterStepLimit);
import { startMediaJobs } from "./mediajobs.js";
import { gracefulStop } from "./agent/restartguard.js";
import { startFreezeGuard } from "./freezeguard.js";
import { startApart } from "./startapart.js";
import { stopEnginesForShutdown } from "./agent/engine.js";
import { crashedTurn, TurnCrashed } from "./agent/crashguard.js";
import { rowScope } from "./store.js";
import { startLimitWatch } from "./agent/sublimit.js";
import { startResearchWorker } from "./researchreports.js";
import { sweepUncertain } from "./agent/executions.js"; import { sweepUnknownSpend } from "./thirdparty.js";
import { telegram } from "./telegram.js"; import { channels } from "./channelroutes.js";
import { closeSlackSockets } from "./native/triggers.js";
import { receiving, startMailReceiver, stopMailReceiver } from "./botmail.js";
import { voiceUpgrade } from "./voice/session.js"; import { terminalUpgrade } from "./native-terminal-stream.js"; import { phoneUpgrade, startTelephony } from "./telephony/index.js";
import { turnstileKeys } from "./publicsignup.js";
import { appCsp, hashedAssets, htmlNoTransform, inlineScriptHashes, limitBodies, openSetupProblem, securityHeaders } from "./hardening.js";
import { pagesHostGuard, pagesOrigin, pagesOriginProblem } from "./pagesorigin.js";
import { apkRedirect } from "./apkdownload.js";
import { forgetStoredCvc } from "./agent/payments.js";
import { registerCompanionAnimRoute } from "./companions-r2.js";
import { refusalText } from "./apierrors.js";

// The Sentinelle's error counter (sentinel/signals.ts): from here on, every console.error line counts.
installErrorCounter();
try { assertConfig(); checkDataKeys(); const p = pagesOriginProblem(); if (p) throw new Error(p); } catch (err) { console.error(`\nCannot start: ${(err as Error).message}\n`); process.exit(1); }
// The keys are well formed; are they the ones this data was sealed with (a restore with another SESSION_SECRET)? Said, never blocking.
try { const w = sealedWarning(sealedCheck()); if (w) console.error(w); } catch (err) { console.error("[data-key] check not made:", (err as Error).message); }
// M6: a fresh install open to others needs its setup code; one that already has accounts always starts.
{
  const problem = openSetupProblem({ users: users.all().length, setupCode: config.setupCode, publicUrl: config.publicUrl });
  if (problem) { console.error(`\nCannot start: ${problem}\n`); process.exit(1); }
}

const builtIndex = existsSync(path.join(config.webDist, "index.html")) ? readFileSync(path.join(config.webDist, "index.html"), "utf8") : null;
const app = new Hono();
// Security headers on every response (M3) and a size limit on every request body (M7), before any route.
app.use("*", pagesHostGuard); // S2: on the pages host (PAGES_ORIGIN) only the pages and their libraries, nothing of the app
app.use("*", securityHeaders(appCsp(builtIndex ? inlineScriptHashes(builtIndex) : [], { turnstile: config.openSignup && !!turnstileKeys(), pages: pagesOrigin() })));
app.use("*", limitBodies);
import { scoreWorker } from "./scoreworker.js";
import { openRouterCatalog } from "./openrouter.js";
app.route("/api/score-worker", scoreWorker);
app.route("/api", api);
app.all("/api/*", (c) => c.json({ error: refusalText(c, "No such endpoint.") }, 404));

registerWebBotAuthDirectory(app);
app.route("/", site);
// Companion loops not bundled in the web build come from the private R2 vault (404 = still picture).
registerCompanionAnimRoute(app);

// In production the server also serves the built web app; unknown paths fall back to its index page.
if (builtIndex) {
  const index = builtIndex;
  // The old APK link (the retired « appli web Android ») leads to the native app when a release carries it, else to /telecharger (apkdownload.ts).
  app.get("/download/sklubot.apk", apkRedirect());
  // Phones only offer to install the Android app when the file is announced as one.
  app.use("/download/*", async (c, next) => { await next(); if (c.req.path.endsWith(".apk")) c.header("content-type", "application/vnd.android.package-archive"); });
  // Video captions (web/public/media/*.vtt, the landing and download pages): a <track> needs text/vtt (nosniff is on).
  app.use("/media/*", async (c, next) => { await next(); if (c.req.path.endsWith(".vtt") && c.res.ok) c.header("content-type", "text/vtt; charset=utf-8"); });
  // The public pages' pictures, film and fonts (web/public/promo, web/public/fonts): not hashed, so cached a week and
  // revalidated after (RFC 9111 §5.2.2.1 max-age; RFC 5861 stale-while-revalidate).
  app.use("/promo/*", async (c, next) => { await next(); if (c.res.ok && !c.res.headers.has("cache-control")) c.header("cache-control", "public, max-age=604800, stale-while-revalidate=86400"); });
  app.use("/fonts/*", async (c, next) => { await next(); if (c.res.ok && !c.res.headers.has("cache-control")) c.header("cache-control", "public, max-age=2592000, stale-while-revalidate=86400"); });
  // « Compagnons » (web/public/companions): the bots' pictures change only with a release; a week in the browser's cache.
  app.use("/companions/*", async (c, next) => { await next(); if (c.res.ok) c.header("cache-control", "public, max-age=604800"); });
  app.use("/assets/*", hashedAssets());
  app.use("*", htmlNoTransform());
  app.use("*", serveStatic({ root: path.relative(process.cwd(), config.webDist) || "." }));
  // Audit 14: an address the app does not have is answered with the app (it shows « page introuvable », web/src/components/
  // NotFound.tsx) and the 404 status, so links checkers and search engines see it too.
  app.get("*", (c) => c.html(index, ["", "/index.html", "/telecharger"].includes(c.req.path.replace(/(?<!\/)\/+$/, "")) || isWorkPath(c.req.path) ? 200 : 404));
}

setLookSource((key) => {
  const bot = bots.byId(key);
  if (!bot) {
    // A shared computer (Part B) wears its own look: its name, in the neutral colour, for its account.
    const shared = sharedComputers.byId(key);
    const owner = shared ? users.byId(shared.userId) : null;
    if (!shared || !owner) return null;
    return { name: tr(owner.locale, "Shared computer {name}", { name: shared.name }), label: tr(owner.locale, "Shared by your bots"), color: "slate", locale: owner.locale, owner: owner.name };
  }
  const owner = users.byId(bot.userId);
  // A custom character colour also tints the bot's computer.
  return owner ? { name: bot.name, label: bot.label, color: bot.character.customColor ?? bot.color, locale: owner.locale, owner: owner.name, kind: bot.character.type } : null;
});
// H2: each computer's own socket to this server (opened when a computer wakes, or adopted below).
initBotLinks(botLinkRoutes, membersOf);

let computerNote: string;
try {
  const owners = new Map(users.all().flatMap((u) => bots.list(u.id, true).map((b) => [b.id, u.id] as [string, string])));
  computerNote = await initComputer(owners, { retryMs: 15_000 });
} catch (err) { console.error(`\nCannot start: ${(err as Error).message}\n`); process.exit(1); }
// Hosted mode: the free plan's disposable computers (freecomputers.ts) — leftovers wiped, then swept every 30 s.
if (computerKind() === "linux") await startFreeComputers().catch((err) => console.error("[free computers]", (err as Error).message));

// Approvals a subscription turn was waiting on lived in memory: after a restart nobody waits for them any more.
const lapsed = expireOrphanApprovals();
if (lapsed) console.log(`${lapsed} approval(s) left from before the restart could not be kept open: marked expired.`);
// Actions that were running when the server stopped: their outcome is unknown. They are never replayed; the user gets a card.
// Notices of the turn watch that still asked something belong to turns the restart ended: they are history now.
closeLeftOpenWatchNotices();
const uncertain = sweepUncertain();
workflowResults.recover(Date.now());
if (uncertain) console.log(`${uncertain} action(s) cut off by the restart are marked uncertain.`);
// Saved cards no longer keep their security code (payments.ts): cards saved before are sealed again without it.
const cvcForgotten = forgetStoredCvc();
if (cvcForgotten) console.log(`${cvcForgotten} saved card(s): security code removed from storage.`);
sweepUnknownSpend(); // paid calls cut off by the stop: counted, outcome unknown, retryable (thirdparty.ts, mission § 7)
startNativeTerminalWatch();
startScheduler();
// Expired sessions, pending two-factor sign-ins and one-time links are deleted (twofactor.ts), now and every hour.
startSessionSweep();
startUploadSweep(); sweepExtractions(); sweepDeliveryFolders();
if (process.env.NO_SCHEDULER !== "1") startGithubIssueWorker();
if (computerKind() === "linux") startStudioExports();
startAutoBackup();
startHealthChecks(); startMediaJobs(); // Wan2GP runs left open by a restart (mediajobs.ts)
// The Sentinelle (sentinel/): a read-only scan every SENTINEL_EVERY_MIN minutes, incidents and alerts to the owner/operators.
startSentinel();
// « Annonces » (announcements.ts): push and e-mail of announcements, once per reader, every minute.
startAnnouncements();
// M2: the disk watchdog (DISK_FREE_MIN_MB; Linux computers only).
startDiskWatchdog();
// « Coût équivalent » (equivcost.ts): the public OpenRouter catalog (no account, no user data sent) gives the paid price
// of the free and open models used here; read once at start, kept in memory (openrouter.ts).
if (!config.schedulerOff) void openRouterCatalog().catch(() => undefined);
const server = serve({ fetch: app.fetch, port: config.port }, () => {
  const ready = listProviders().filter((p) => p.available()).map((p) => p.label);
  console.log(`Ollobu is running at ${config.publicUrl}`);
  console.log(ready.length ? `Model providers: ${ready.join(", ")} (default ${defaultModelRef()})` : "No API key configured: bots can run on your Claude or ChatGPT subscription (bot settings → Brain), or add ANTHROPIC_API_KEY to .env.");
  console.log(computerNote);
  if (hostedMode()) { const s = hostedSettings.get(), missing = missingLegal(s.legal, sellsSomething(plans.list(), s.creditsForSale)); if (missing.length) console.warn(`[hosted] The legal pages are incomplete (${missing.join(", ")}): fill them in at Settings → Administration → Legal details.`); }
  // From here on the server is up: one bad request or a stray failure in the background is logged, never
  // allowed to stop the whole server. Start-up failures above still stop it, as they should.
  // An error raised from inside a bot's turn (a timer or an event callback of one of its tools) stops that turn only: it
  // ends with a failure card and its queue goes on (agent/crashguard.ts). A rejected promise nobody awaited is logged with
  // the turn it came from; it stops nothing (the turn's own awaits are caught by the turn).
  process.on("uncaughtException", (err) => {
    noteSignal("uncaught", "exception"); console.error("[uncaught]", err);
    try { const botId = crashedTurn(err); if (botId) interrupt(botId, new TurnCrashed(err)); } catch (e) { console.error("[uncaught] turn", e); }
  });
  process.on("unhandledRejection", (err) => console.error("[unhandled rejection]", rowScope.getStore()?.botId ? `(turn of ${rowScope.getStore()!.botId})` : "", err));
  startFreezeGuard(); // started only now: a start, a migration or safe mode may take as long as they need (freezeguard.ts)
  // Then the bots' own work: what a restart cut off is picked up under the guard's eye, never before it.
  // Each on its own: one that cannot start (an unreadable line in the database) is told to the operator (the Sentinelle
  // reads this signal) and leaves the others to start.
  if (!config.schedulerOff) for (const start of [recoverUnconfirmedAsks, () => telegram.start(), () => channels.start(), startTelephony, recoverInterruptedTurns, startJobWatch, startLimitWatch, startSocial, startResearchWorker])
    startApart(start);
});
// The proxy in front keeps its connections for later requests, 90 s for cloudflared: this server must close them after it,
// never before, or a request sent at that very moment is lost (Node closes them after 5 s by itself).
Object.assign(server, { keepAliveTimeout: 100_000, headersTimeout: 101_000 });

attachLiveScreens(server as unknown as import("node:http").Server, [relayUpgrade, voiceUpgrade, terminalUpgrade, phoneUpgrade]); // phoneUpgrade: Twilio Media Streams (telephony/phoneline.ts)
// The bots' own email addresses (wave 6): the embedded receiver, only when the operator set MAIL_DOMAIN and MAIL_SMTP_PORT.
if (receiving()) startMailReceiver().then((port) => console.log(`Receiving mail for @${config.mailDomain} on port ${port}.`), (err) => console.error(`[mail] receiver not started: ${(err as Error).message}`));

let closing = false;
async function shutdown() {
  if (closing) return; closing = true;
  // L18: running turns finish the step they are in and wait at the next step boundary (at most GRACEFUL_STOP_SEC, 20 s),
  // so the restart picks them up cleanly instead of cutting an action in half (agent/restartguard.ts).
  const left = await gracefulStop().catch(() => -1);
  if (left > 0) console.log(`${left} turn(s) were still in the middle of a step when the server stopped.`);
  // A subscription tool still at work stops too (5 s at most); one that could not be reached is stopped at the next start.
  await Promise.race([stopEnginesForShutdown().catch(() => 0), new Promise((r) => setTimeout(r, 5000))]);
  server.close();
  telegram.stopAll(); channels.stopAll();
  closeSlackSockets();
  await stopMailReceiver().catch(() => {});
  await Promise.all([closeAllDesktops(), connectors.closeAll(), localTools.closeAll()]).catch(() => {});
  closeAllBotLinks();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
