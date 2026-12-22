// Tâche 26 — accessibility of the V1 screens (shell, conversation, Applications): the defects fixed are pinned here so
// they do not come back. Source checks, like apps-knowledge.test.mjs; the in-browser audit stays check:a11y.
//
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../src/components/${p}`, import.meta.url), "utf8");

test("a labelled badge is not a bare span: aria-label needs a role (generic elements cannot be named)", () => {
  // ARIA 1.2: aria-label is prohibited on the generic role, and screen readers then read only « 3 ». The pattern of the
  // sidebar's thread dot (role="img" + aria-label) is used for every labelled badge of the shell and the conversation.
  for (const file of ["DestinationNav.tsx", "NativeDestinationNav.tsx", "Sidebar.tsx", "Transcript.tsx"]) {
    const src = read(file);
    const bare = [...src.matchAll(/<span\b[^>]*\baria-label=[^>]*>/g)].map((m) => m[0]).filter((tag) => !/\brole=/.test(tag));
    assert.deepEqual(bare, [], `${file}: span with aria-label and no role`);
  }
});

test("Applications: the avatars of the authorised agents say each agent's name (no name is written beside them)", () => {
  const src = read("AppsView.tsx");
  const line = src.split("\n").find((l) => l.includes("owner-app-avatars"));
  assert.ok(line, "the avatars row exists");
  assert.match(line, /role="group" aria-label=\{t\("ownerUI\.authorized"\)\}/);
  assert.doesNotMatch(line, /<BotAvatar[^>]*\bnamed\b/, "`named` would leave only the state (« au repos ») to hear");
});

test("non-modal panels give the focus back to their button when they close (bell, announcements, task lanes)", () => {
  const ui = read("ui.tsx");
  assert.match(ui, /export function useFocusReturn\(open: boolean, trigger/);
  assert.match(ui, /active === document\.body\) && button\?\.isConnected\) button\.focus/);
  for (const file of ["NotifyBell.tsx", "AnnouncementCard.tsx", "TaskLanes.tsx"]) {
    const src = read(file);
    assert.match(src, /useFocusReturn\(open, trigger\)/, file);
    assert.match(src, /<button ref=\{trigger\}/, file);
    // The hook runs before any early return (rules of hooks).
    const hook = src.indexOf("useFocusReturn(open, trigger)");
    const start = src.lastIndexOf("export function", hook);
    const early = src.indexOf("return null;", start);
    if (early > 0) assert.ok(hook < early, `${file}: useFocusReturn before the early return`);
  }
});

test("the dialogs of the V1 screens keep role, aria-modal, a name and the focus trap", () => {
  const ui = read("ui.tsx");
  assert.match(ui, /role="dialog" aria-modal="true" aria-labelledby=\{titleId\}/, "Modal");
  assert.match(ui, /if \(previous && document\.contains\(previous\)\) previous\.focus/, "Modal gives the focus back");
  const settings = read("AppSettings.tsx");
  assert.match(settings, /role="dialog" aria-modal="true" aria-label=\{t\("settings\.title"\)\}/);
  assert.match(settings, /useDialogFocus\(root\)/);
});

test("names and states only where screen readers accept them: the message field, the days of the agenda", () => {
  // aria-expanded is not allowed on a textbox: the list of suggestions is announced by aria-controls and aria-activedescendant.
  const field = read("Composer.tsx").match(/<textarea\b[\s\S]*?\n\s*\/>/g)?.find((tag) => tag.includes("aria-autocomplete"));
  assert.ok(field, "the message field");
  assert.doesNotMatch(field, /aria-expanded|role="combobox"/);
  for (const attr of ["aria-autocomplete", "aria-controls", "aria-activedescendant"]) assert.ok(field.includes(attr), attr);
  const bare = [...read("AgendaView.tsx").matchAll(/<div\b[^>]*\baria-label=[^>]*>/g)].map((m) => m[0]).filter((tag) => !/\brole=/.test(tag));
  assert.deepEqual(bare, [], "a day's column has a role, so that its name is read");
});

test("the small grey titles of the illustrations are readable on their two backgrounds", () => {
  const css = readFileSync(new URL("../src/styles/lx-base.css", import.meta.url), "utf8");
  const soft = css.match(/--lx-soft:\s*(#[0-9a-f]{6})/i)[1];
  const lum = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  for (const back of ["#faf7f3", css.match(/--lx-pearl2:\s*(#[0-9a-f]{6})/i)[1]]) {
    const ratio = (lum(back) + 0.05) / (lum(soft) + 0.05);
    assert.ok(ratio >= 4.5, `${soft} on ${back}: ${ratio.toFixed(2)}`);
  }
});
