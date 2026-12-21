// The studio companion's pure parts (web/src/lib/studioCompanion.ts): the format guessed from a brief, the messages it
// sends to the bot, the advice it shows and the studio's own fixes.
import assert from "node:assert/strict";
import { test } from "node:test";
import { adviceFor, applyQualityFix, briefMessage, editMessage, inferAspect, MAX_REQUEST, QUICK } from "../src/lib/studioCompanion.ts";
import { en } from "../src/i18n/en.ts";
import { fr } from "../src/i18n/fr.ts";

// A small translation function over the real dictionaries: {name} placeholders and the plural form {count|one|other}.
let dict = fr;
const setLocale = async lang => { dict = lang === "fr" ? fr : en; };
const t = (key, params = {}) => String(dict[key] ?? key).replace(/\{(\w+)(?:\|([^|}]*)\|([^}]*))?\}/g, (_, name, one, other) =>
  one === undefined ? String(params[name] ?? "") : Number(params[name]) === 1 ? one : other);

const scene = (seconds, text = "x") => ({ text, seconds, style: "editorial", media: "" });
const film = (scenes, extra = {}) => ({ title: "Test", aspect: "vertical", scenes, audio: "", offset: 0, muted: false, ...extra });

test("the format follows the platform named in the brief, vertical by default", () => {
  assert.equal(inferAspect("Une vidéo TikTok de 30 s"), "vertical");
  assert.equal(inferAspect("un Reel pour ma boutique"), "vertical");
  assert.equal(inferAspect("Présentation YouTube de la collection"), "wide");
  assert.equal(inferAspect("a landscape trailer"), "wide");
  assert.equal(inferAspect("Publication carrée pour le feed"), "square");
  assert.equal(inferAspect("Fais-moi quelque chose de beau"), "vertical");
  assert.equal(inferAspect(""), "vertical");
  assert.equal(inferAspect("shorter intro please"), "vertical", "a word that only contains « short » is not a platform");
});

test("the messages name the project and carry the request, never invent anything", async () => {
  await setLocale("fr");
  const brief = briefMessage(t, { title: "Collection", name: "artifact-video-1234", brief: "  30 s pour TikTok ", files: 2 });
  assert.match(brief, /« Collection » \(artifact-video-1234\)/);
  assert.match(brief, /30 s pour TikTok/);
  assert.match(brief, /N'invente aucun chiffre/);
  const edit = editMessage(t, { title: "Collection", name: "artifact-video-1234", request: "Raccourcis le début" });
  assert.match(edit, /artifact-video-1234/);
  assert.match(edit, /Raccourcis le début/);
  assert.ok(MAX_REQUEST >= 200 && MAX_REQUEST <= 1000);
});

test("every quick request has a label and a request in French and English", async () => {
  for (const lang of ["fr", "en"]) {
    await setLocale(lang);
    for (const id of QUICK) {
      for (const key of [`studio.companion.quick.${id}`, `studio.companion.quick.${id}.ask`]) {
        const text = t(key);
        assert.ok(text && text !== key, `${lang} ${key}`);
      }
    }
  }
});

test("advice: a long shot is flagged with its place and a request for the bot", async () => {
  await setLocale("fr");
  const list = adviceFor(t, film([scene(3), scene(11, "long")]));
  const long = list.find(a => a.kind === "longShot");
  assert.ok(long, JSON.stringify(list));
  assert.equal(long.time, 3);
  assert.match(long.text, /plan 2 dure 11 s/);
  assert.ok(long.ask && !long.fix);
  assert.equal(adviceFor(t, film([scene(3), scene(4)])).some(a => a.kind === "longShot"), false);
  assert.equal(adviceFor(t, film(Array.from({ length: 12 }, () => scene(12)))).length <= 3, true, "at most three at a time");
  assert.equal(adviceFor(t, film([{ ...scene(20), media: "uploads/a.mp4" }])).some(a => a.kind === "longShot"), false, "a video clip may run long");
});

test("advice: the quality check's own problems come with a fix the studio does alone", async () => {
  await setLocale("fr");
  const list = adviceFor(t, film([scene(3)]), 10);
  const platform = list.find(a => a.kind === "loudness");
  assert.ok(platform && platform.fix === "platform");
  assert.equal(list.at(-1).kind, "loudness", "the quiet advice comes last");
});

test("fixes: a platform follows the shape, captions need words, camera moves keep the film valid", () => {
  assert.equal(applyQualityFix(film([scene(3)]), "platform").platform, "tiktok");
  assert.equal(applyQualityFix(film([scene(3)], { aspect: "wide" }), "platform").platform, "youtube");
  assert.equal(applyQualityFix(film([scene(3)], { aspect: "square" }), "platform").platform, "square");
  const plain = film([scene(3)]);
  assert.deepEqual(applyQualityFix(plain, "animatedCaptions"), plain, "no words, nothing to restyle");
  const words = film([scene(3)], { words: [{ text: "a", start: 0, end: 1 }] });
  assert.equal(applyQualityFix(words, "animatedCaptions").wordStyle.look, "highlight");
  const moved = applyQualityFix(film([{ ...scene(3), media: "uploads/a.png", style: "capture" }]), "cameraMoves");
  assert.equal(moved.scenes.length, 1);
});

test("advice: a film of one or two shots is never called a slideshow", async () => {
  await setLocale("fr");
  const still = { ...scene(4), media: "uploads/a.png", style: "capture" };
  assert.equal(adviceFor(t, film([still]), 10).some(a => a.kind === "slideshow"), false);
});
