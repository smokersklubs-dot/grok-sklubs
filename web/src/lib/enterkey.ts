/**
 * « Entrée envoie » or « Ctrl+Entrée envoie »: a real setting (sweep reports, Hermes / OpenClaw), kept on this device.
 *   - "auto" (the default): Enter sends with a keyboard; on a touch screen's keyboard (a phone, a tablet) Enter makes a
 *     new line and the round Send button sends — the habit of chat apps on phones, and no message goes out by mistake.
 *   - "enter": Enter sends, Shift+Enter makes a new line (everywhere).
 *   - "ctrl": Ctrl+Enter (⌘+Enter on a Mac) sends, Enter makes a new line.
 * Ctrl/⌘+Enter always sends, whatever the setting. Our own code.
 */
import { create } from "zustand";

export type EnterMode = "auto" | "enter" | "ctrl";
export const ENTER_MODES: EnterMode[] = ["auto", "enter", "ctrl"];
const KEY = "sklubot.enterKey";

export interface KeyLike { key: string; shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean }

/** Whether this key press sends the message (true) or is left to the box (a new line, or anything else). */
export function enterSends(e: KeyLike, mode: EnterMode, touch: boolean): boolean {
  if (e.key !== "Enter") return false;
  if (e.ctrlKey || e.metaKey) return true;
  if (e.shiftKey || e.altKey) return false;
  if (mode === "ctrl") return false;
  if (mode === "auto" && touch) return false;
  return true;
}

/** A touch screen's keyboard: the main pointer is a finger and no mouse or trackpad is there. */
export function touchKeyboard(): boolean {
  try { return matchMedia("(pointer: coarse)").matches && !matchMedia("(any-pointer: fine)").matches; } catch { return false; }
}

export function parseEnterMode(v: string | null): EnterMode {
  return v === "enter" || v === "ctrl" ? v : "auto";
}

const read = (): EnterMode => { try { return parseEnterMode(localStorage.getItem(KEY)); } catch { return "auto"; } };
export const useEnterMode = create<{ mode: EnterMode; set: (m: EnterMode) => void }>((set) => ({
  mode: typeof localStorage === "undefined" ? "auto" : read(),
  set: (mode) => { try { if (mode === "auto") localStorage.removeItem(KEY); else localStorage.setItem(KEY, mode); } catch { /* not kept */ } set({ mode }); },
}));
