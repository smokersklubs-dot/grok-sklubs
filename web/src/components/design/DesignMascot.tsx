/**
 * Design Studio — the companion that assists in the studio (the free local assistant). The same animated companions as
 * the rest of the app (Character.tsx: breathing loop, eyes following the pointer, touch reactions); its mood follows
 * what happens: working while something is saved or computed, listening when something is selected, happy after an
 * accepted change, waiting when an answer is needed. A short line says what it can do, read by screen readers politely.
 */
import { Character, type CharacterState } from "../Character";

export const ASSISTANT_LOOK = { shape: "circle", color: "violet", name: "Muse", character: { type: "companion" as const, companion: "boule-violet" } };

export function DesignMascot({ mood, text, size = 56, look = ASSISTANT_LOOK }: { mood: CharacterState; text: string; size?: number; look?: typeof ASSISTANT_LOOK | { shape: string; color: string; name?: string; character?: unknown } }) {
  return (
    <div className="ds-mascot" data-mood={mood}>
      <Character bot={look as never} size={size} state={mood} interactive label={null} />
      <p className="ds-mascot-bubble" aria-live="polite">{text}</p>
    </div>
  );
}
