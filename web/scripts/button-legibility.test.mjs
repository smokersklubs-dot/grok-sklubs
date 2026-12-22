// The colours a button really gets once every stylesheet has had its say. check-contrast.mjs compares the tokens two by
// two; it cannot see a later sheet that takes a button's background away and leaves its white text (the red buttons,
// 21 December 2026). Real Chromium, the app's own sheets in main.tsx's order, both themes, at rest and under the mouse.
//
//   cd web && node --experimental-strip-types --no-warnings --test scripts/button-legibility.test.mjs
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { mustRun } from "./require-env.mjs";

let chromium;
try { ({ chromium } = await import("playwright")); } catch { /* optional outside CI */ }
const skip = mustRun("SKLUBOT_REQUIRE_BROWSER", !chromium && "Playwright is not installed");

const src = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
// main.tsx imports App (the screens and their sheets) first, then these: at equal strength, a page sheet comes last.
const sheets = [
  ...readdirSync(new URL("../src/components/", import.meta.url)).filter((f) => f.endsWith(".css")).sort().map((f) => `components/${f}`),
  ...[...src("main.tsx").matchAll(/^import "\.\/(styles\/[\w-]+\.css)";$/gm)].map((m) => m[1]),
];

/** What each button must look like: `solid` is the token its background is made of (a hover may shade it). */
const BUTTONS = [
  { name: "rouge", classes: "btn btn-danger", solid: "--danger" },
  { name: "rouge, petit", classes: "btn btn-small btn-danger", solid: "--danger" },
  { name: "armé", classes: "btn is-armed", solid: "--danger" },
  { name: "armé, discret", classes: "btn btn-small btn-ghost is-armed", solid: "--danger" },
  { name: "armé, discret rouge", classes: "btn btn-small btn-ghost-danger is-armed", solid: "--danger" },
  { name: "armé, principal", classes: "btn btn-primary is-armed", solid: "--danger" },
  { name: "normal", classes: "btn", solid: "--surface" },
  { name: "principal", classes: "btn btn-primary", solid: "--ink" },
  { name: "discret", classes: "btn btn-ghost" },
  { name: "discret rouge", classes: "btn btn-ghost-danger" },
  // Google's own colours (GoogleLogin.css), the first way in on the sign-in page: dark in the light theme, light in the dark one.
  { name: "Google, principal", classes: "btn btn-block google-btn is-primary" },
  { name: "Google", classes: "btn btn-block google-btn" },
];
// Some screens are dark in both themes: the bot's screen, the picture viewer, the video studio. Their buttons and fields
// are light on dark (`light`: a light button with dark text, or how light its darkest channel is), never the page's white ones.
const NORMAL = { name: "normal", classes: "btn" }, SMALL = { name: "petit", classes: "btn btn-small" };
const MAIN = { name: "principal", classes: "btn btn-primary", light: true }, QUIET = { name: "discret", classes: "btn btn-ghost" };
const FIELD = { name: "champ", field: true };
const DARK = [
  { box: "viewer", list: [NORMAL, SMALL, MAIN, QUIET, { name: "rouge", classes: "btn btn-danger", solid: "--danger" }, FIELD] },
  { box: "lightbox", list: [NORMAL, SMALL] },
  { box: "studio-workspace", list: [NORMAL, SMALL, MAIN, FIELD] },
  { box: "studio-workspace studio-room", list: [NORMAL, SMALL, MAIN, FIELD] },
  { box: "studio-workspace studio-room", inner: "studio-lib-voice", list: [{ name: "arrêter l'enregistrement", classes: "btn is-danger", light: 150 }] },
  { box: "studio-bin-drop", list: [{ name: "importer", classes: "btn btn-primary studio-file-pick", light: true }] },
  { box: "modal studio-export-dialog", list: [NORMAL, MAIN] },
  { box: "studio-help studio-keep", list: [NORMAL, MAIN] },
  { box: "studio-home", list: [MAIN] },
];
const one = (b, id) => (b.field ? `<input class="input" id="${id}" value="https://exemple.fr">` : `<button type="button" id="${id}" class="${b.classes}">Supprimer mon compte</button>`);
const body = `<main style="display:flex;flex-wrap:wrap;gap:12px;padding:20px;background:var(--surface)">${BUTTONS.map((b, i) => one(b, `b${i}`)).join("")}</main>
${DARK.map((d, n) => `<div id="d${n}" style="background:#121115" hidden><div class="${d.box}"><div class="${d.inner ?? ""}">${d.list.map((b, i) => one(b, `d${n}-${i}`)).join("")}</div></div></div>`).join("\n")}`;

/** In the page: the contrast of an element's text with what is really painted behind it (translucent layers included). */
function measured(id) {
  const el = document.getElementById(id);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const g = canvas.getContext("2d", { willReadFrequently: true });
  const paint = (c) => { g.fillStyle = c; g.fillRect(0, 0, 1, 1); };
  const read = () => [...g.getImageData(0, 0, 1, 1).data].slice(0, 3);
  const lum = (rgb) => {
    const [r, gr, b] = rgb.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * gr + 0.0722 * b;
  };
  const token = (name) => {
    const probe = document.body.appendChild(document.createElement("i"));
    probe.style.color = `var(${name})`;
    paint(getComputedStyle(probe).color);
    probe.remove();
    return read();
  };
  const tokens = Object.fromEntries(["--danger", "--surface", "--ink"].map((n) => [n, token(n)]));
  paint("#fff");
  const layers = [];
  for (let e = el; e; e = e.parentElement) layers.unshift(getComputedStyle(e).backgroundColor);
  layers.forEach(paint);
  const back = read();
  paint(getComputedStyle(el).color);
  const text = read();
  const [hi, lo] = [lum(back), lum(text)].sort((a, b) => b - a);
  return { back, text, tokens, contrast: (hi + 0.05) / (lo + 0.05) };
}
const distance = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));

let browser;
before(async () => { if (!skip) browser = await chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE }); });
after(async () => { await browser?.close(); });

async function open(theme) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, colorScheme: theme });
  const css = sheets.map((s) => src(s).replace(/@import[^;]+;/g, "")).join("\n");
  await page.setContent(`<!doctype html><html lang="fr" data-theme="${theme}"><head><style>${css}
    *, *::before, *::after { transition: none !important; animation: none !important; } [hidden] { display: none !important; }</style></head><body>${body}</body></html>`);
  return page;
}

for (const theme of ["light", "dark"]) {
  test(`buttons are readable, and the red ones are red (${theme})`, { skip, timeout: 60_000 }, async () => {
    const page = await open(theme);
    const wrong = [];
    for (const [i, b] of BUTTONS.entries()) {
      for (const state of ["repos", "survol"]) {
        await (state === "survol" ? page.hover(`#b${i}`) : page.mouse.move(0, 719));
        const m = await page.evaluate(measured, `b${i}`);
        if (m.contrast < 4.5) wrong.push(`${b.name} (${state}) : contraste ${m.contrast.toFixed(2)}`);
        if (b.solid && distance(m.back, m.tokens[b.solid]) > 40) wrong.push(`${b.name} (${state}) : fond ${m.back} au lieu de ${b.solid} ${m.tokens[b.solid]}`);
      }
    }
    await page.close();
    assert.deepEqual(wrong, []);
  });

  test(`the screens that are always dark keep light-on-dark buttons and fields (${theme})`, { skip, timeout: 60_000 }, async () => {
    const page = await open(theme);
    const wrong = [];
    for (const [n, d] of DARK.entries()) {
      await page.evaluate((shown) => { for (const e of document.querySelectorAll("[id^=d]:not([id*='-'])")) e.hidden = e.id !== shown; }, `d${n}`);
      for (const [i, b] of d.list.entries()) {
        for (const state of ["repos", "survol"]) {
          await (state === "survol" ? page.hover(`#d${n}-${i}`) : page.mouse.move(0, 0));
          const m = await page.evaluate(measured, `d${n}-${i}`);
          const name = `${d.box}, ${b.name} (${state})`;
          if (m.contrast < 4.5) wrong.push(`${name} : contraste ${m.contrast.toFixed(2)}`);
          if (b.solid ? distance(m.back, m.tokens[b.solid]) > 40 : b.light ? Math.min(...m.back) < (b.light === true ? 200 : b.light) : Math.max(...m.back) > 90) wrong.push(`${name} : fond ${m.back}`);
        }
      }
    }
    await page.close();
    assert.deepEqual(wrong, []);
  });
}
