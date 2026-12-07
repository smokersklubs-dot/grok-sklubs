/**
 * Audit 8: the app's own question box (components/AskDialog.tsx shows it), in place of `window.confirm` /
 * `window.prompt`. This part has no React, so plain modules (lib/reactArtifact.ts) and their tests can use it.
 */
export type Ask =
  | { kind: "confirm"; message: string; confirm?: string; danger?: boolean; resolve: (ok: boolean) => void }
  | { kind: "text"; message: string; initial: string; resolve: (text: string | null) => void };

let current: Ask | null = null;
export const currentAsk = () => current;
const listeners = new Set<() => void>();
export const setAsk = (next: Ask | null) => { current = next; listeners.forEach((l) => l()); };
export const subscribeAsk = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/** Asks a yes/no question; resolves true on « confirm ». A new question answers the previous one « no ». */
export function askConfirm(message: string, opts: { confirm?: string; danger?: boolean } = {}): Promise<boolean> {
  answerOpen();
  return new Promise((resolve) => setAsk({ kind: "confirm", message, ...opts, resolve }));
}

/** Asks for a short text; resolves the text (trimmed, maybe empty) or null when cancelled. */
export function askText(message: string, initial = ""): Promise<string | null> {
  answerOpen();
  return new Promise((resolve) => setAsk({ kind: "text", message, initial, resolve }));
}

export function answerOpen() {
  const open = current;
  if (!open) return;
  setAsk(null);
  if (open.kind === "confirm") open.resolve(false); else open.resolve(null);
}

