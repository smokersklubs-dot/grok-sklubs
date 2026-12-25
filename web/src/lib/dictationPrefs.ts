/**
 * Mode dictée settings, kept on this device (like « Entrée envoie », lib/enterkey.ts):
 *  - autoSend: send the message as soon as the dictation ends (off by default: the text waits in the box);
 *  - silenceMs: how long a silence ends the dictation by itself (0 by default = only the button stops it, like a
 *    recorder; 1,5 s, 2 s or 3 s in Settings).
 */
import { create } from "zustand";

export const DICTATION_SILENCES = [1500, 2000, 3000, 0] as const;
const KEY = "sklubot.dictation";
interface Prefs { autoSend: boolean; silenceMs: number }
const DEFAULTS: Prefs = { autoSend: false, silenceMs: 0 };

export function parseDictationPrefs(raw: string | null): Prefs {
  try {
    const v = JSON.parse(raw ?? "{}") as Partial<Prefs>;
    return {
      autoSend: v.autoSend === true,
      silenceMs: (DICTATION_SILENCES as readonly number[]).includes(Number(v.silenceMs)) ? Number(v.silenceMs) : DEFAULTS.silenceMs,
    };
  } catch { return { ...DEFAULTS }; }
}
const read = (): Prefs => { try { return parseDictationPrefs(localStorage.getItem(KEY)); } catch { return { ...DEFAULTS }; } };

export const useDictationPrefs = create<Prefs & { set: (p: Partial<Prefs>) => void }>((set, get) => ({
  ...(typeof localStorage === "undefined" ? DEFAULTS : read()),
  set: (p) => {
    const next = { autoSend: p.autoSend ?? get().autoSend, silenceMs: p.silenceMs ?? get().silenceMs };
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* not kept */ }
    set(next);
  },
}));
