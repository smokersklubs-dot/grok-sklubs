import type { KeyboardEvent } from "react";
import { useT } from "../i18n";
import { cardKeyAction, isTyping, keyHintOf } from "../lib/cardKeys";
import type { Card } from "../types";

/**
 * « À valider » — the same keys on every waiting card, in the chat and in the list (rules: lib/cardKeys.ts):
 * Entrée allows once (never what cannot be undone, a payment, or a card that needs a code), Échap refuses or skips,
 * 1…9 picks a simple question's answer. The card becomes focusable (a click on it, or Tab) and says its keys.
 */
export interface CardKeyHandlers { accept?: () => void; refuse?: () => void; option?: (index: number) => void }

export function useCardKeys(card: Card, act: CardKeyHandlers, opts: { needsCode?: boolean; disabled?: boolean; label?: string } = {}) {
  const hint = opts.disabled ? null : keyHintOf(card, opts.needsCode);
  if (!hint) return {};
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const a = cardKeyAction(card, e, { typing: isTyping(e.target), needsCode: opts.needsCode });
    if (!a) return;
    const run = a.kind === "accept" ? act.accept : a.kind === "refuse" ? act.refuse : act.option ? () => act.option!(a.index) : undefined;
    if (!run) return;
    e.preventDefault();
    e.stopPropagation();
    run();
  };
  const keys = hint === "cardKeys.both" ? "Enter Escape" : hint === "cardKeys.refuseOnly" ? "Escape" : "1 2 3 4 5 6 7 8 9 Escape";
  return { tabIndex: 0, role: "group", "aria-label": opts.label, "aria-keyshortcuts": keys, onKeyDown, "data-card-keys": hint };
}

/** The small line that says which keys work on this card (shown while the card has the focus or the pointer). */
export function CardKeyHint({ card, needsCode, disabled }: { card: Card; needsCode?: boolean; disabled?: boolean }) {
  const t = useT();
  const hint = disabled ? null : keyHintOf(card, needsCode);
  return hint ? <p className="card-keys">{t(hint)}</p> : null;
}
