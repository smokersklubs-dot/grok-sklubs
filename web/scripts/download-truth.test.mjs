// What the download page says of the apps, in the ten languages, against the apps really published: which macOS opens
// the Mac app, how an update arrives, how fast an Android alert is, and how a new customer gets into the Android app.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const LANGS = ["fr", "en", "es", "de", "it", "pt", "zh", "ja", "ar", "hi"];
const dict = Object.fromEntries(LANGS.map((l) => [l, read(`web/src/i18n/${l}.ts`)]));
const text = (l, k) => { const m = dict[l].match(new RegExp(`^\\s*"${k.replaceAll(".", "\\.")}": "((?:[^"\\\\]|\\\\.)*)"`, "m")); assert.ok(m, `${l}: ${k}`); return m[1]; };
const each = (fn) => { for (const l of LANGS) fn(l, (k) => text(l, k)); };

/** LSMinimumSystemVersion in Electron.app/Contents/Info.plist of this Electron (the app keeps it as it is). */
const MAC_MINIMUM = { electron: "45", macos: "13" };

test("the macOS announced is the one Electron needs: read it again when Electron changes", () => {
  const electron = JSON.parse(read("companion/package.json")).devDependencies.electron;
  assert.equal(electron.split(".")[0], MAC_MINIMUM.electron, "Electron changed: read LSMinimumSystemVersion in the new Electron.app, then update MAC_MINIMUM and the texts");
  const says = (where, s) => assert.deepEqual([where, s.match(/macOS (\d+)/)?.[1]], [where, MAC_MINIMUM.macos]);
  each((l, t) => { says(l, t("dl.mac")); assert.match(t("dl.mac"), /Intel.*Apple/, l); });
  says("companion/LISEZMOI.md", read("companion/LISEZMOI.md").match(/^\| macOS .*$/m)[0]);
  says("README.md", read("README.md").match(/^\| macOS .*$/m)[0]);
});

test("one Mac file for Intel and Apple Silicon: nobody is asked to choose", () => {
  const { mac } = JSON.parse(read("companion/package.json")).build;
  assert.ok(mac.target.every((x) => x.arch.join() === "universal"));
  each((l, t) => assert.doesNotMatch(t("dlx.faq.a2"), /M1|M2|M3|M4/, l));
});

test("no app updates itself: the desktop app opens the download page, on Android one comes back to it", () => {
  const alone = { fr: /toute seule/, en: /updates itself/, es: /se actualiza sola/, de: /aktualisiert sich selbst/, it: /si aggiorna da sola/, pt: /se atualiza sozinho/, zh: /自动更新/, ja: /自動でアップデート/, ar: /يحدّث التطبيق نفسه/, hi: /खुद अपडेट/ };
  each((l, t) => { assert.doesNotMatch(t("dlx.faq.a5"), alone[l], l); assert.match(t("dlx.faq.a5"), /Android/, l); });
});

test("the Android app closed: an alert can be late, and calls need the customer's own Twilio account", () => {
  // mobile/src/notify/index.ts: without Google's push, the closed app only checks from time to time.
  assert.match(read("mobile/src/notify/index.ts"), /minimumInterval: 15/);
  each((l, t) => {
    assert.match(t("dlx.phone.lead"), /Twilio/, l);
    assert.match(t("dlx.inst.m3"), /Android.*15|15.*Android/, l);
    assert.match(t("dlx.new.p4"), /Twilio/, l);
  });
  // No app rings when a bot wants to talk (the calls go through Twilio): the first sentence of the page does not say so.
  const taken = { fr: /recevoir leurs appels/, en: /take their calls/, es: /recibir sus llamadas/, de: /ihre Anrufe anzunehmen/, it: /ricevere le loro chiamate/, pt: /receber as ligações/, zh: /接听/, ja: /電話にも出/, ar: /تلقي مكالماتها/, hi: /कॉल उठाएँ/ };
  each((l, t) => assert.doesNotMatch(t("dlx.lead"), taken[l], l));
});

test("« Connecter mon téléphone »: the phone's camera reads the code, the app has no scanner of its own", () => {
  assert.doesNotMatch(read("mobile/package.json"), /expo-camera|barcode/);
  each((l, t) => assert.doesNotMatch(t("qr.hint"), /Sklubot|Ollobu/, l));
});

test("the Android app already published cannot create an account on a hosted server: the page says to do it here first", () => {
  const password = { fr: /mot de passe/, en: /password/, es: /contraseña/, de: /Passwort/, it: /password/, pt: /senha/, zh: /密码/, ja: /パスワード/, ar: /كلمة مرور/, hi: /पासवर्ड/ };
  each((l, t) => assert.match(t("dlx.inst.m2"), password[l], l));
});
