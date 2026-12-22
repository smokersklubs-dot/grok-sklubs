// What the public pages promise, in the ten languages, against what the product really does today: no store where no app
// is published, calls with the customer's own Twilio number, one-click tools that really are, data on the server, demos
// called demos, and plans that say what this server has (server publicoffer.ts).
//
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as offer from "../../server/src/clientshared/publicPlans.ts";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "../src");
const LANGS = ["fr", "en", "es", "de", "it", "pt", "zh", "ja", "ar", "hi"];
const read = (p) => readFileSync(join(SRC, p), "utf8");
/** The apps that sign in by themselves, without a key or a developer console (server/src/catalog.ts). */
const ONE_CLICK_APPS = [...read("../../server/src/catalog.ts").matchAll(/name: "([^"]+)"[^\n]*oauthClient: "dynamic"/g)].map((m) => m[1]);
const dict = Object.fromEntries(LANGS.map((l) => [l, read(`i18n/${l}.ts`)]));
const text = (l, k) => { const m = dict[l].match(new RegExp(`^\\s*"${k.replaceAll(".", "\\.")}": "((?:[^"\\\\]|\\\\.)*)"`, "m")); assert.ok(m, `${l}: ${k}`); return m[1]; };
const each = (fn) => { for (const l of LANGS) fn(l, (k) => text(l, k)); };
const STORES = /App Store|Google Play/;
const ONE_CLICK = /clic|clique|click|Klick|一键|点一下|クリック|نقرة|क्लिक/i;

test("no app store is named where nothing is published: Safari on iPhone, the APK on Android", () => {
  each((l, t) => {
    assert.doesNotMatch(t("dlx.inst.m1"), STORES, l);
    assert.match(t("dlx.inst.m1"), /iPhone.*Safari.*Android.*APK/s, l);
    assert.match(t("lx.mob.l4"), /Android/, l);
    assert.doesNotMatch(t("lx.mob.l4"), /Dynamic Island|île dynamique|灵动岛|ダイナミックアイランド/, l);
  });
  for (const f of ["components/landing/Mobile.tsx", "components/download/Phone.tsx"]) {
    assert.doesNotMatch(read(f), STORES, f);
    assert.match(read(f), /iPhone \(Safari\)[\s\S]*Android \(APK\)/, f);
  }
});

test("phone calls say whose number it is, and promise no perfect score", () => {
  each((l, t) => {
    for (const k of ["lx.faq.a5", "lx.res.calls.p", "lx.bento.b3p"]) assert.match(t(k), /Twilio/, `${l} ${k}`);
    assert.doesNotMatch(t("lx.res.calls.a"), /100/, l);
  });
});

test("one click is said only of tools that connect in one click", () => {
  const listed = read("components/download/FirstMinutes.tsx").match(/const TOOLS = \[([^\]]*)\]/)[1].match(/"[^"]+"/g).map((s) => s.slice(1, -1));
  assert.ok(listed.length >= 4);
  assert.ok(ONE_CLICK_APPS.length > 5);
  for (const name of listed) assert.ok(ONE_CLICK_APPS.includes(name), `${name} connects in one click (server/src/catalog.ts)`);
  each((l, t) => {
    assert.doesNotMatch(t("lx.steps.s2p"), ONE_CLICK, l);
    assert.match(t("dlx.first.c2p"), /Gmail.*Composio|Composio.*Gmail/s, `${l}: the simple way for Gmail`);
  });
});

test("where the data goes: the server and the AI model, never « it stays with you »", () => {
  each((l, t) => {
    for (const k of ["lx.faq.a3", "dlx.faq.a4"]) assert.match(t(k), /IA|AI|KI|ذكاء/, `${l} ${k} names the AI model`);
    const stays = { fr: /chez toi|sur ta machine/, en: /stay|yours/, es: /se quedan|son tuyos/, de: /bleiben/, it: /restano/, pt: /ficam|são seus/, zh: /留在|属于你/, ja: /あなたのもの|残ります/, ar: /تبقى|يبقى/, hi: /आपका ही|आपकी ही|आपके ही|मशीन पर रहती/ }[l];
    for (const k of ["lx.hero.plat", "lx.cmp.r9", "lx.faq.a3", "lx.sec.c2", "dlx.first.c2p", "dlx.faq.a4"]) assert.doesNotMatch(t(k), stays, `${l} ${k}`);
  });
});

test("social posts are prepared for approval; nobody answers the comments", () => {
  const comments = /comment|coment|Komment|commenti|评论|コメント|التعليقات|कमेंट/i;
  each((l, t) => { for (const k of ["lx.res.social.p", "lx.job.social.do2"]) assert.doesNotMatch(t(k), comments, `${l} ${k}`); });
});

test("animated scenes are called a demonstration", () => {
  const live = /En direct|^Live$|En directo|In diretta|Ao vivo|直播|ライブ|مباشر|लाइव/;
  each((l, t) => assert.doesNotMatch(t("lx.vid.tag"), live, l));
  assert.equal(text("fr", "lx.vid.tag"), "Démonstration");
  assert.notEqual(text("fr", "lx.vid.grad"), "Pour de vrai.");
});

test("teams: no service nobody can be asked for; a contact when the operator gives one", () => {
  assert.doesNotMatch(text("fr", "lx.teams.p4"), /[Ff]ormation|[Ii]nstallation/);
  assert.doesNotMatch(text("en", "lx.teams.p4"), /training|[Ss]etup/);
  assert.match(read("components/landing/Teams.tsx"), /contact/);
  assert.match(read("components/Landing.tsx"), /lp\.foot\.contact/);
});

test("a paid plan opens to sign-up only when it can be paid; the trial's budget is told apart", () => {
  const free = { kind: "free", priceEur: 0, aiBudgetEur: 0 }, paid = { kind: "included", priceEur: 39, aiBudgetEur: 20 }, byok = { kind: "byok", priceEur: 15, aiBudgetEur: 0 };
  assert.deepEqual([free, paid, byok].map((p) => offer.planOpen(p, false)), [true, false, false]);
  assert.deepEqual([free, paid, byok].map((p) => offer.planOpen(p, true)), [true, true, true]);
  assert.equal(offer.trialPart(paid, 14, 2), 2);
  assert.equal(offer.trialPart(paid, 0, 2), null);
  assert.equal(offer.trialPart(paid, 14, 20), null);
  assert.equal(offer.trialPart(byok, 14, 2), null);
  const plans = read("components/landing/Plans.tsx");
  for (const k of ["planOpen(", "trialPart(", "freeModels", "media", "lp.price.soon", "lp.contact"]) assert.ok(plans.includes(k), k);
});

test("meetings are shown as coming while no public plan includes them", () => {
  assert.match(read("components/landing/Bento.tsx"), /lx\.bento\.b5s/);
  assert.match(read("components/Landing.tsx"), /meetings && planOpen\(/, "a plan nobody can take yet does not count");
  each((l, t) => assert.notEqual(t("lx.bento.b5s"), t("lx.bento.b5"), l));
});

test("the link preview says only what is true on every server: no free model promised there", () => {
  const html = read("../index.html");
  for (const name of ["description", "og:description"]) assert.doesNotMatch(html.match(new RegExp(`(?:name|property)="${name}" content="([^"]*)"`))[1], /OpenRouter|modèle IA gratuit/, name);
});
