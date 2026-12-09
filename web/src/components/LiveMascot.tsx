import { useRef, useState, type CSSProperties } from "react";
import { useT, type Key } from "../i18n";
import type { CommandCard } from "../types";
import { BotAvatar } from "./Avatar";
import "../styles/mascot.css";

/**
 * A live mascot of the X-Field pages: the agent's own plush companion (Character.tsx — its animated loops, its touch
 * reactions; never a generic avatar), its mood from its real state (the store's live state drives the character; the
 * command card's state — working, waiting, paused, error — adds the ring dot and a small posture: a bob while it works,
 * a lean while it waits, a shiver on error, still when paused), and on hover, focus or tap a small speech bubble with
 * what it does now. A button: it opens the agent (or what `onOpen` says); on a touch screen the first tap shows the bubble. Motion stops under reduced motion (mascot.css).
 */
export function LiveMascot({ card, size = 56, now, onOpen, named = true, index = 0 }: { card: CommandCard; size?: number; now?: string; onOpen?: () => void; named?: boolean; index?: number }) {
  const t = useT();
  const [tapped, setTapped] = useState(false);
  const touch = useRef(false);
  // A finger has no hover: the first tap shows the bubble (and the companion reacts), the second opens the agent.
  const click = () => {
    if (touch.current && !tapped) { setTapped(true); return; }
    setTapped(false);
    onOpen?.();
  };
  const state = t(`command.state.${card.state}` as Key);
  const bubble = now || state;
  const avatar = { id: card.botId, shape: card.shape, color: card.color, name: card.name, primary: card.primary, character: card.character };
  return (
    <button type="button" className={`xf-mascot is-${card.state} ${tapped ? "is-bubbled" : ""}`} style={{ "--i": index, "--m": `${size}px` } as CSSProperties}
      onPointerDown={(e) => { touch.current = e.pointerType === "touch"; }} onClick={click} onBlur={() => setTapped(false)}
      aria-label={`${card.name}, ${state}${now ? ` — ${now}` : ""}`}>
      <span className="xf-mascot-bubble" aria-hidden="true">{bubble}</span>
      <span className="xf-mascot-body" aria-hidden="true">
        <BotAvatar bot={avatar} size={size} interactive />
        <span className={`xf-mascot-dot is-${card.state}`} />
      </span>
      {named && <span className="xf-mascot-name" aria-hidden="true">{card.name}</span>}
    </button>
  );
}
