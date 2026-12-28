/**
 * « Mode Simple » for the whole interface (sweep reports: one switch, per device), first only in Settings (L145).
 * One switch (« Mode simple », at the top of the Settings navigation) hides the advanced parts everywhere: in Settings the
 * advanced sections, in a bot's settings the advanced tabs (SIMPLE_BOT_TABS), in the chat's « + » menu the studio /
 * web workspace / online meeting / work-site entries (simpleComposer), in the sidebar the command centre, and the
 * « déboguer ce tour » message action (CSS, `html[data-simple="1"] .adv-only`). Nothing is switched off and nothing is
 * deleted: the search (Ctrl+K, and the Settings filter) still finds everything, an open tab or section stays shown.
 *
 * 28/12/2026 (owner: the conversation display is overloaded, set it up like the big models): Simple mode now also
 * covers the conversation itself — the clean display (lib/cleanchat.ts, components/SimpleMode.css): text first,
 * resolved cards and sources folded to one expandable line, system notices/events discreet, message actions on
 * hover / long press (never permanent on touch), metadata on demand, composer gauge/chips discreet. It is the
 * default (simpleByDefault): only an explicit « off » on this device (stored « 0 ») brings the full display back.
 *
 * L145 « mode Simple » (pure part tested in scripts/simplemode.test.mjs): Settings shows only the everyday sections;
 * the advanced ones (computer, devices, vault, rules, permissions, keys…) step aside. Nothing is switched off: a search
 * in Settings still finds every section, and the section open now always stays listed. Remembered on this device.
 * Ideas only (Nightly Labs, Noah: « mode simple »): our own code.
 */
import { create } from "zustand";
import { simpleByDefault } from "./cleanchat.ts";

/** The everyday sections kept in Simple mode. */
export const SIMPLE_SECTIONS = new Set(["general", "profile", "notifications", "voice", "today", "team", "memory", "pages", "models", "connectors", "account", "usage", "doctor", "subscription"]);

/** Whether a section is listed: always outside Simple mode, when searched for, when open, or when it is an everyday one. */
export function listedInSimple(id: string, simple: boolean, searching: boolean, current: string): boolean {
  return !simple || searching || id === current || SIMPLE_SECTIONS.has(id);
}

/** A bot's settings tabs kept in Simple mode (the others: local tools, reach, channels, API keys, security). */
export const SIMPLE_BOT_TABS = new Set(["general", "skills", "memories", "identity", "routines", "telegram", "email", "sharing"]);
export function tabInSimple(id: string, simple: boolean, current: string): boolean {
  return !simple || id === current || SIMPLE_BOT_TABS.has(id);
}

/** The chat « + » menu entries kept in Simple mode: attach, a meeting recording, goal mode, a new conversation, apps. */
export const SIMPLE_COMPOSER = new Set(["attach", "meeting", "goal", "new", "connectors", "poll"]);
export const composerInSimple = (entry: string, simple: boolean) => !simple || SIMPLE_COMPOSER.has(entry);

/** The page's mark that the CSS reads (`html[data-simple="1"] .adv-only { display: none }`). */
export function markDocument(on: boolean) {
  try { if (on) document.documentElement.dataset.simple = "1"; else delete document.documentElement.dataset.simple; } catch { /* no page (tests) */ }
}

const KEY = "sklubot.simpleMode";
const read = () => { try { return simpleByDefault(localStorage.getItem(KEY)); } catch { return true; } };
export const useSimpleMode = create<{ simple: boolean; set: (on: boolean) => void; syncFromAccount: (on: boolean | undefined) => void }>((set, get) => {
  const first = typeof localStorage === "undefined" ? true : read();
  markDocument(first);
  const apply = (on: boolean) => { try { localStorage.setItem(KEY, on ? "1" : "0"); } catch { /* not kept */ } markDocument(on); set({ simple: on }); };
  return {
    simple: first,
    // Hard test 3: the choice follows the account (PUT /prefs), so a new browser — or a language change, which
    // re-reads the account — never silently brings Simple mode back. The device copy stays as the pre-login value.
    set: (on) => { apply(on); void fetch("/api/prefs", { method: "PUT", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ simpleMode: on }) }).catch(() => undefined); }, // fetch, not api.ts: this module is unit-tested in node
    syncFromAccount: (on) => { if (typeof on === "boolean" && on !== get().simple) apply(on); },
  };
});
