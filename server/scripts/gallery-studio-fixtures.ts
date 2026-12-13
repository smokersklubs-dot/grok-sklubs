/**
 * Dev only — the sample answers of the three Production studios (Workflow, Social, Design) for the web gallery
 * (web/src/dev/studioFixtures.ts): the REAL server routes on a throwaway database, a sample account with sample
 * content (stand-in model, fake social accounts that never publish), each GET answer saved to
 * web/src/dev/studioFixtures.json. No network, no paid call. Run: cd server && npx tsx scripts/gallery-studio-fixtures.ts
 */
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-gallery-studios-"));
process.env.SESSION_SECRET = "gallery-secret-gallery-secret-gallery";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.PUBLIC_URL = "https://bots.example.test";
process.env.DEFAULT_MODEL = "anon:anon-1";
delete process.env.HOSTED_MODE;

const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { SESSION_COOKIE } = await import("../src/auth.js");
const { workflowEngine } = await import("../src/workflow-runtime.js");
const { social, addUrlMedia } = await import("../src/social-service.js");
const { TEMPLATES, HOUSE_TOKENS } = await import("../../web/src/components/design/designTemplates.ts");

registerProvider({
  id: "anon", label: "Anon", models: ["anon-1"], available: () => true,
  async runTurn() { return { content: [{ type: "text", text: "1. Trier les devis reçus\n2. Comparer les prix\n3. Proposer le moins cher" }], stopReason: "end", model: "anon-1", usage: { inputTokens: 10, outputTokens: 20, cachedTokens: 0 } }; },
} as never);

let cookie = "";
const out: Record<string, unknown> = {};
async function call(method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", origin: process.env.PUBLIC_URL!, host: "bots.example.test", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set?.startsWith(`${SESSION_COOKIE}=`)) cookie = set.split(";")[0]!;
  const json = await res.json().catch(() => null) as any;
  if (res.status >= 300) throw new Error(`${method} ${url} → ${res.status} ${JSON.stringify(json)}`);
  return json;
}
const keep = async (url: string) => { out[url] = await call("GET", url); return out[url] as any; };

const me = (await call("POST", "/auth/signup", { email: "lea@example.com", name: "Léa", password: "password123", acceptTerms: true })).user.id as string;
let botId = (q.get<{ id: string }>("SELECT id FROM bots WHERE user_id = ? AND kind = 'agent' LIMIT 1", me))?.id;
if (!botId) botId = (await call("POST", "/bots", { name: "Juno", model: "anon:anon-1" })).bot?.id ?? q.get<{ id: string }>("SELECT id FROM bots WHERE user_id = ? AND kind = 'agent' LIMIT 1", me)!.id;

// Workflow Studio: three templates, one run waiting for the owner's approval, one finished run, one activated workflow.
const wf: string[] = [];
for (const templateId of ["daily-post", "manual-check", "weekly-watch"]) wf.push((await call("POST", "/workflow-drafts/from-template", { templateId, botId })).item.draft.id);
await call("POST", `/workflow-drafts/${wf[1]}/run`, { payload: { request: "trouver un fournisseur d’emballages" } });
await workflowEngine.drain();
const ap = (await call("GET", "/workflow-approvals")).approvals[0];
await call("POST", `/workflow-approvals/${ap.id}`, { approve: true, payloadHash: ap.payloadHash });
await workflowEngine.drain();
await call("POST", `/workflow-drafts/${wf[1]}/run`, { payload: { request: "relancer les clients de la semaine" } });
await workflowEngine.drain();
await call("POST", `/workflow-drafts/${wf[2]}/activate`).catch(() => null);
for (const u of ["/workflow-drafts", "/workflow-studio/overview", "/workflow-studio/apps", "/workflow-runs", "/workflow-approvals"]) await keep(u);
for (const id of wf) { await keep(`/workflow-drafts/${id}`); await keep(`/workflow-drafts/${id}/activation`); await keep(`/workflow-drafts/${id}/history`); await keep(`/workflow-runs?workflowId=${id}`); }
for (const r of (out["/workflow-runs"] as any).runs) await keep(`/workflow-runs/${r.id}`);

// Social Studio: three sample accounts (fake credentials: the gallery never publishes), a campaign, posts at each stage.
const acc = [
  social.accounts.upsert(me, "instagram", { externalId: "ig_demo", handle: "@sklubs.demo", displayName: "SKLUBS", creds: { token: "demo" } }),
  social.accounts.upsert(me, "linkedin", { externalId: "li_demo", handle: "SKLUBS", displayName: "SKLUBS", creds: { token: "demo" } }),
  social.accounts.upsert(me, "bluesky", { externalId: "bs_demo", handle: "sklubs.bsky.social", displayName: "SKLUBS", creds: { token: "demo" } }),
];
const camp = (await call("POST", "/social/campaigns", { name: "Lancement boîtes recyclées", goal: "Faire connaître la nouvelle gamme", color: "lavender" })).id;
// Pictures from the app's own landing set (the gallery serves them from its own origin).
const pic = (name: string) => addUrlMedia(me, `${process.env.PUBLIC_URL}/${name}`);
const m1 = pic("landing/video/reseaux.jpg"), m2 = pic("landing/video/commande.jpg");
const day = (d: number, h: number) => { const t = new Date(); t.setDate(t.getDate() + d); t.setHours(h, 0, 0, 0); return t.toISOString(); };
const posts = [
  { title: "Teaser de la gamme", text: "Nos nouvelles boîtes en carton recyclé arrivent lundi. Plus légères, plus solides. 🌿", media: [{ id: m1.id, alt: "Boîtes en carton recyclé sur fond lavande" }], scheduledAt: day(1, 9), accounts: [acc[0]!.id, acc[2]!.id], campaignId: camp },
  { title: "Coulisses de l’atelier", text: "Une journée avec l’équipe qui plie, colle et contrôle chaque boîte.", media: [{ id: m2.id, alt: "L’atelier, fond menthe" }], scheduledAt: day(3, 18), accounts: [acc[0]!.id], campaignId: camp },
  { title: "Article LinkedIn : pourquoi le recyclé", text: "Trois raisons de passer aux emballages recyclés en 2027, chiffres à l’appui.", scheduledAt: day(5, 10), accounts: [acc[1]!.id], campaignId: camp },
  { title: "Idée : sondage clients", text: "Quelle taille de boîte vous manque ? Répondez en commentaire.", accounts: [acc[2]!.id] },
];
const ids: string[] = [];
for (const p of posts) ids.push((await call("POST", "/social/posts", p)).post.id);
await call("POST", `/social/posts/${ids[0]}/request-approval`);
await call("POST", `/social/posts/${ids[2]}/request-approval`);
for (const u of ["/social/overview", "/social/posts", "/social/campaigns"]) await keep(u);
for (const id of ids) await keep(`/social/posts/${id}`);

// Design Studio: three designs from the house templates (texts as the French dialog fills them).
const tx = { title: "Boîtes en carton recyclé", subtitle: "La nouvelle gamme SKLUBS", body: "Plus légères, plus solides, 100 % recyclables.", cta: "Découvrir", brand: "SKLUBS", slide: (n: number) => `Diapositive ${n}` };
for (const [tid, title] of [["poster", "Affiche lancement"], ...TEMPLATES.filter((t) => t.id !== "poster").slice(0, 2).map((t) => [t.id, `Maquette ${t.key}`])] as [string, string][]) {
  const t = TEMPLATES.find((x) => x.id === tid)!;
  await call("POST", "/design/docs", { title, studio: t.studio, systemId: "sklubot", doc: t.build(HOUSE_TOKENS, tx) });
}
const docs = (await keep("/design/docs")).docs as { id: string }[];
for (const d of docs) { await keep(`/design/docs/${d.id}`); await keep(`/design/docs/${d.id}/versions`); await keep(`/design/docs/${d.id}/proposals`); }
const systems = (await call("GET", "/design/systems")).systems as unknown[];
out["/design/systems"] = { systems: systems.slice(0, 14) };
await keep("/design/image/status");
await keep("/design/attribution");

const target = new URL("../../web/src/dev/studioFixtures.json", import.meta.url);
writeFileSync(target, JSON.stringify({ generatedAt: Date.now(), userId: me, botId, answers: out }));
console.log(`${Object.keys(out).length} answers → ${target.pathname}`);
process.exit(0);
