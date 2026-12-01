/**
 * Typing on the bot's screen with the phone's own keyboard (TouchScreen.tsx). The keyboard writes into a hidden text
 * field; after each `input` event (https://developer.mozilla.org/en-US/docs/Web/API/Element/input_event) the field's
 * new value is compared with the old one and the difference becomes remote keys: removed characters → Backspace, added
 * ones → typed text, a line break → Enter. Comparing values (rather than reading `keydown`) works with Android keyboards,
 * which send `key: "Unidentified"` (keyCode 229) while composing a word, and with autocorrect replacing a whole word.
 *
 * The field always starts with SENTINEL so that Backspace on an "empty" field still has something to delete (otherwise
 * Android sends no event at all). Between words (no composition under way, see `compositionend`,
 * https://developer.mozilla.org/en-US/docs/Web/API/Element/compositionend_event) the field is reset to SENTINEL.
 * Pure, unit-tested in web/scripts/touch-view.test.mjs.
 */

export const SENTINEL = "​​​​";

export type KeyOut = { kind: "text"; text: string } | { kind: "key"; key: "Backspace" | "Enter" };

/** The remote keys that turn `before` into `after`. */
export function diffInput(before: string, after: string): KeyOut[] {
  let p = 0;
  const max = Math.min(before.length, after.length);
  while (p < max && before[p] === after[p]) p++;
  const removed = before.length - p;
  const added = after.slice(p);
  const out: KeyOut[] = [];
  // Backspaces for what is gone; a sentinel character counts as one too (the user deleted past the start).
  for (let i = 0; i < removed; i++) out.push({ kind: "key", key: "Backspace" });
  let run = "";
  for (const ch of added.replace(/​/g, "")) {
    if (ch === "\n" || ch === "\r") {
      if (run) { out.push({ kind: "text", text: run }); run = ""; }
      out.push({ kind: "key", key: "Enter" });
    } else run += ch;
  }
  if (run) out.push({ kind: "text", text: run });
  return out;
}

/** The field needs resetting to SENTINEL (no composition under way and it lost its sentinel or grew long). */
export function needsReset(value: string, composing: boolean): boolean {
  if (composing) return false;
  return !value.startsWith(SENTINEL) || value.length > SENTINEL.length + 48 || /[\n\r]/.test(value);
}
