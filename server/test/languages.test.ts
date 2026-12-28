import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// The languages (server/src/clientshared/locales.ts, server/src/lang/, docs/LANGUES.md): one list for every surface,
// the account language accepts every language, a missing text falls back to English (never a raw key), Spanish
// server texts and e-mails, the bots' prompts name the account language.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-languages-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.PUBLIC_URL = "https://sklubot.example";
process.env.TRUST_PROXY = "1";
process.env.OPEN_SIGNUP = "1";
for (const k of ["ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "SMTP_HOST"]) delete process.env[k];

const locales = await import("../src/clientshared/locales.js");
const lang = await import("../src/lang/index.js");
const { es } = await import("../src/lang/es.js");
const { tr } = await import("../src/i18n.js");

test("one list of languages; tags and Accept-Language map to them; unknown ones read as English", () => {
  assert.deepEqual([...locales.LOCALES], ["fr", "en", "es", "de", "it", "pt", "zh", "ja", "ar", "hi"]);
  assert.equal(locales.localeFromTag("es-MX"), "es");
  assert.equal(locales.localeFromTag("pt_BR"), "pt");
  assert.equal(locales.localeFromTag("zh-Hans-CN"), "zh");
  assert.equal(locales.localeFromTag("ko-KR,de;q=0.8"), "de");
  assert.equal(locales.localeFromTag("ko"), null);
  assert.equal(lang.pickLocale(undefined, "es-ES,es;q=0.9,en;q=0.8"), "es");
  assert.equal(lang.pickLocale("it", "fr"), "it");
  assert.equal(lang.pickLocale("xx", "ko"), "en");
  assert.equal(lang.asLocale("de"), "de");
  assert.equal(lang.asLocale("klingon"), "en");
  assert.equal(locales.languageName("es"), "Spanish");
  assert.equal(locales.languageName("zh"), "Simplified Chinese");
  assert.equal(locales.languageName(undefined), "English");
  assert.equal(locales.pluralForm("zh", 1), "other");
  assert.equal(locales.pluralForm("fr", 0), "one");
  assert.equal(locales.pluralForm("es", 0), "other");
});

test("Japanese, Arabic and Hindi: tags, Accept-Language, names, plural forms, writing direction", () => {
  assert.equal(locales.localeFromTag("ja-JP"), "ja");
  assert.equal(locales.localeFromTag("ar-EG"), "ar");
  assert.equal(locales.localeFromTag("ar_SA"), "ar");
  assert.equal(locales.localeFromTag("hi-IN"), "hi");
  assert.equal(lang.pickLocale(undefined, "ko-KR,ja;q=0.9,en;q=0.8"), "ja");
  assert.equal(lang.pickLocale(undefined, "ar-MA,fr;q=0.8"), "ar");
  assert.equal(lang.pickLocale(undefined, "hi-IN,en-IN;q=0.9"), "hi");
  assert.equal(lang.asLocale("hi"), "hi");
  assert.equal(locales.LOCALE_LABELS.ja, "日本語");
  assert.equal(locales.LOCALE_LABELS.ar, "العربية");
  assert.equal(locales.LOCALE_LABELS.hi, "हिन्दी");
  assert.equal(locales.languageName("ar"), "Arabic");
  assert.equal(lang.intlOf("hi"), "hi-IN");
  assert.equal(lang.colon("ja"), "：");
  // Japanese has no plural; Hindi counts 0 and 1 as singular (like Intl); Arabic's one/other pair is for 1 and the rest.
  assert.equal(locales.pluralForm("ja", 1), "other");
  assert.equal(locales.pluralForm("hi", 0), "one");
  assert.equal(locales.pluralForm("hi", 2), "other");
  assert.equal(locales.pluralForm("ar", 1), "one");
  assert.equal(locales.pluralForm("ar", 3), "other");
  assert.ok(locales.NO_PLURAL.includes("ja"));
  // Arabic's six categories, the same as Intl.PluralRules("ar").
  const ar = new Intl.PluralRules("ar");
  for (const n of [0, 1, 2, 3, 10, 11, 99, 100, 101, 102, 103, 111, 1000, 1.5]) assert.equal(locales.arabicPlural(n), ar.select(n), `n=${n}`);
  assert.equal(locales.textDir("ar"), "rtl");
  for (const l of ["fr", "en", "ja", "hi", "zh", undefined, "xx"]) assert.equal(locales.textDir(l), "ltr");
});

test("Japanese, Arabic and Hindi server texts and e-mails", async () => {
  const { ja } = await import("../src/lang/ja.js");
  const { ar } = await import("../src/lang/ar.js");
  const { hi } = await import("../src/lang/hi.js");
  for (const [code, dict] of [["ja", ja], ["ar", ar], ["hi", hi]] as const) {
    assert.ok(Object.keys(dict).length > 2500, `${code}: server texts translated`);
    assert.equal(tr(code, "Backup failed"), dict["Backup failed"]);
    assert.notEqual(tr(code, "Backup failed"), "Backup failed");
  }
  // The HTML e-mail: Arabic is written right to left, its button in Arabic; Japanese and Hindi stay left to right.
  const { linkMailHtml } = await import("../src/accountmail.js");
  const arMail = linkMailHtml("مرحبًا\nhttps://sklubot.example/x", "https://sklubot.example/x", "signIn", "ar");
  assert.match(arMail, /<html lang="ar" dir="rtl">/);
  assert.match(arMail, /تسجيل الدخول/);
  assert.match(linkMailHtml("こんにちは\nhttps://sklubot.example/x", "https://sklubot.example/x", "signIn", "ja"), /<html lang="ja" dir="ltr">[\s\S]*ログイン/);
  assert.match(linkMailHtml("नमस्ते\nhttps://sklubot.example/x", "https://sklubot.example/x", "reset", "hi"), /<html lang="hi" dir="ltr">[\s\S]*पासवर्ड चुनें/);
});

test("server texts: French from its map, Spanish from lang/es.ts, English for a missing text or a language without a file", () => {
  assert.equal(tr("fr", "Backup failed"), "Sauvegarde en échec");
  assert.equal(tr("es", "Backup failed"), es["Backup failed"]);
  assert.notEqual(tr("es", "Backup failed"), "Backup failed");
  assert.equal(tr("es", "{bot} is paused", { bot: "Lía" }), "Lía está en pausa");
  // Portuguese (Brazil) and Simplified Chinese have their file too (lang/pt.ts, lang/zh.ts).
  assert.equal(tr("pt", "{bot} is paused", { bot: "Lia" }), "Lia está pausado");
  assert.equal(tr("zh", "Backup failed"), "备份失败");
  // A text nobody translated: the English text, filled in.
  assert.equal(tr("es", "A text no dictionary has: {x}", { x: "1" }), "A text no dictionary has: 1");
  assert.equal(lang.localize("zh", "A text no dictionary has", { "A text no dictionary has": "x" }), "A text no dictionary has");
  assert.equal(lang.byLocale("es", { en: "a", fr: "b", es: "c" }), "c");
  assert.equal(lang.byLocale("it", { en: "a", fr: "b" }), "a");
});

test("every Spanish server text keeps the placeholders of its English key", () => {
  const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
  const bad = Object.entries(es).filter(([en, t]) => vars(en) !== vars(t)).map(([en]) => en);
  assert.deepEqual(bad, []);
  assert.ok(Object.keys(es).length > 1500, "the Spanish server dictionary is filled");
});

const { api } = await import("../src/routes.js");
const { users } = await import("../src/store.js");
type Res = { status: number; json: any; text: string; cookie: string };
let ip = 0;
async function call(method: string, url: string, o: { body?: unknown; cookie?: string; lang?: string } = {}): Promise<Res> {
  const headers: Record<string, string> = { "content-type": "application/json", "x-forwarded-for": `198.51.100.${++ip}`, origin: "https://sklubot.example", host: "sklubot.example" };
  if (o.cookie) headers.cookie = o.cookie;
  if (o.lang) headers["accept-language"] = o.lang;
  const res = await api.request(url, { method, headers, body: o.body === undefined ? undefined : JSON.stringify(o.body) });
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  const set = res.headers.getSetCookie().map((s) => s.split(";")[0]).find((s) => s.startsWith("sklubot_session=") && s.length > 20) ?? "";
  return { status: res.status, json, text, cookie: set };
}

test("the account language accepts Spanish (and the other languages), refuses unknown values, and survives a reload", async () => {
  const su = await call("POST", "/auth/signup", { body: { email: "ana@example.test", password: "ana-password-1", name: "Ana", locale: "es" } });
  assert.equal(su.status, 200, su.text);
  assert.equal(su.json.user.locale, "es");
  const id = su.json.user.id as string;
  assert.equal(users.localeOf(id), "es");
  const de = await call("PUT", "/prefs", { cookie: su.cookie, body: { locale: "de" } });
  assert.equal(de.status, 200, de.text);
  assert.equal(de.json.user.locale, "de");
  const bad = await call("PUT", "/prefs", { cookie: su.cookie, body: { locale: "xx" } });
  assert.equal(bad.json.user.locale, "de", "an unknown language changes nothing");
  await call("PUT", "/prefs", { cookie: su.cookie, body: { locale: "es" } });
  assert.equal(users.byId(id)?.locale, "es");
});

test("an error before sign-in follows the browser language: Spanish for es-*, English for a language without a file", async () => {
  const es1 = await call("POST", "/auth/email-link", { lang: "es-MX,es;q=0.9", body: { email: "not-an-address" } });
  assert.equal(es1.status, 400);
  assert.equal(es1.json.error, "Introduce una dirección de correo válida.");
  const ko = await call("POST", "/auth/email-link", { lang: "ko-KR", body: { email: "not-an-address" } });
  assert.equal(ko.json.error, "Enter a valid email address.");
  for (const [tag, code] of [["ja-JP", "ja"], ["ar-EG,ar;q=0.9", "ar"], ["hi-IN", "hi"]] as const) {
    const r = await call("POST", "/auth/email-link", { lang: tag, body: { email: "not-an-address" } });
    assert.equal(r.json.error, tr(code, "Enter a valid email address."));
    assert.notEqual(r.json.error, "Enter a valid email address.", `${code}: translated`);
  }
  const fr = await call("POST", "/auth/email-link", { body: { email: "not-an-address", locale: "fr" } });
  assert.equal(fr.json.error, "Indique une adresse e-mail valide.");
});

test("the bot's prompt asks for the account language when the conversation has none yet (Spanish, Chinese…)", async () => {
  const { languageLine } = await import("../src/agent/nodguidance.js");
  assert.match(languageLine({ id: "no-such-bot", generation: 0 }, "es"), /none yet: use Spanish/);
  assert.match(languageLine({ id: "no-such-bot", generation: 0 }, "zh"), /none yet: use Simplified Chinese/);
  assert.match(languageLine({ id: "no-such-bot", generation: 0 }, "fr"), /none yet: use French/);
});

test("every API refusal written as fail(status, \"…\") has its text in every language (no English left to customers)", async () => {
  const { readFileSync, readdirSync, statSync } = await import("node:fs");
  const { trPlain } = await import("../src/i18n.js");
  const src = path.join(import.meta.dirname, "..", "src");
  const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = path.join(d, f); return statSync(p).isDirectory() ? walk(p) : p.endsWith(".ts") ? [p] : []; });
  const left: string[] = [];
  for (const file of walk(src)) {
    for (const m of readFileSync(file, "utf8").matchAll(/fail\((\d{3}), "((?:[^"\\]|\\.)*)"\)/g)) {
      const en = JSON.parse(`"${m[2]}"`) as string;
      if (en === "…") continue; // apierrors.ts: the ellipsis of a cut message, not a refusal
      for (const l of ["fr", "es", "de", "it", "pt", "zh", "ja", "ar", "hi"] as const) if (trPlain(l, en) === en) left.push(`${l} ${path.relative(src, file)}: ${en}`);
    }
  }
  assert.deepEqual(left, []);
});

test("every hosted-mode text written as hm(locale, \"…\") has its text in every language, the suspended account's refusal included", async () => {
  const { readFileSync, readdirSync, statSync } = await import("node:fs");
  const { hm } = await import("../src/hosted.js");
  const { suspendedText } = await import("../src/hostedroutes.js");
  const src = path.join(import.meta.dirname, "..", "src");
  const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = path.join(d, f); return statSync(p).isDirectory() ? walk(p) : p.endsWith(".ts") ? [p] : []; });
  const left: string[] = [];
  const others = ["fr", "es", "de", "it", "pt", "zh", "ja", "ar", "hi"] as const;
  for (const l of others) if (suspendedText(l) === suspendedText("en")) left.push(`${l} suspendedText`);
  for (const file of walk(src)) for (const m of readFileSync(file, "utf8").matchAll(/\bhm\([^,()"]+(?:\([^()]*\))?, "((?:[^"\\]|\\.)*)"/g)) {
    const en = JSON.parse(`"${m[1]}"`) as string;
    for (const l of others) if (hm(l, en) === hm("en", en)) left.push(`${l} ${path.relative(src, file)}: ${en}`);
  }
  assert.deepEqual(left, []);
});

test("Ollobu is rendered before interpolation, without renaming identifiers or unknown messages", async () => {
  const { DELETION_TEXT } = await import("../src/accountdeletion-text.js");
  const { nativeAlert } = await import("../src/nativepush-provider.js");
  for (const locale of locales.LOCALES) {
    const label = tr(locale, "Your Sklubot code: {code}", { code: "Sklubot-123" });
    assert.ok(label.includes("Ollobu"), locale);
    assert.ok(label.includes("Sklubot-123"), locale);
    assert.match(DELETION_TEXT[locale].title, /Ollobu/);
    for (const isTest of [false, true]) {
      const alert = nativeAlert(locale, isTest);
      assert.equal(alert.title, "Ollobu");
      assert.match(alert.body, /Ollobu/);
    }
    const raw = "Sklubot: https://example.test/Sklubot?item=Sklubot";
    assert.equal(lang.localize(locale, raw), raw);
  }
});
