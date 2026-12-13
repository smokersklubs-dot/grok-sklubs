import { useEffect, useId, useRef, useState } from "react";
import { useT } from "../i18n";
import { useStore } from "../store";
import type { Bot } from "../types";
import { memorySetting, type MemoryState } from "../lib/memoryindicator";
import { Icon } from "./Icon";
import "./ComposerMemory.css";

/**
 * V1-081 « Historique retenu ou non », beside the composer: does this bot keep something of this conversation for later?
 * Read from the server (GET /bots/:id/prompt-view, already loaded by ComposerMeta), never guessed (lib/memoryindicator.ts).
 * The messages themselves always stay in the conversation's history; this is about the bot's memory.
 * Hover or keyboard focus shows the explanation; a click opens the right setting (one click). On a touch screen the first
 * tap shows the explanation, with the same button inside.
 */
const ICON = { on: "bookmark", reduced: "book", off: "eyeOff" } as const;
/** The « Ne rien retenir » row of the bot's memory tab (MemoryInsight.tsx NoLearnRow). */
export const NO_LEARN_ROW = "no-learn-row";

/** Brings a row of a settings window into view once that window has drawn it (it loads after the click). */
function reveal(id: string, tries = 30) {
  const el = document.getElementById(id);
  if (el) { el.scrollIntoView({ block: "center" }); return; }
  if (tries > 0) window.setTimeout(() => reveal(id, tries - 1), 100);
}

export function ComposerMemory({ bot, state }: { bot: Bot; state: MemoryState }) {
  const t = useT();
  const id = useId();
  const [open, setOpenRaw] = useState(false);
  const [end, setEnd] = useState(true); // the bubble opens towards the middle of the screen, never off its edge
  const wrap = useRef<HTMLSpanElement>(null);
  const setOpen = (v: boolean) => {
    if (v && wrap.current) { const r = wrap.current.getBoundingClientRect(); setEnd(r.left + r.width / 2 > window.innerWidth / 2); }
    setOpenRaw(v);
  };
  const touch = useRef(false), wasOpen = useRef(false);
  useEffect(() => setOpenRaw(false), [bot.id]);
  const go = () => {
    setOpen(false);
    const to = memorySetting(state);
    if (to.kind === "app") useStore.getState().openAppSettings(to.section);
    else { useStore.getState().openBotSettings(bot.id, to.tab); reveal(NO_LEARN_ROW); }
  };
  const label = t(`memind.${state}`);
  const text = t(`memind.${state}Text`, { name: bot.name });
  return (
    <span ref={wrap} className="composer-memory" data-state={state} onPointerEnter={(e) => { if (e.pointerType === "mouse") setOpen(true); }} onPointerLeave={(e) => { if (e.pointerType === "mouse") setOpen(false); }}>
      <button type="button" className="chip chip-button composer-memory-chip" aria-describedby={open ? id : undefined}
        aria-label={`${label}. ${t("memind.open")}`}
        onPointerDown={(e) => { touch.current = e.pointerType !== "mouse"; wasOpen.current = open; }}
        onClick={() => { if (touch.current && !wasOpen.current) { touch.current = false; setOpen(true); return; } go(); }}
        onFocus={() => setOpen(true)} onBlur={(e) => { if (!e.currentTarget.parentElement?.contains(e.relatedTarget as Node | null)) setOpen(false); }}
        onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}>
        <Icon name={ICON[state]} size={13} /><span className="composer-memory-label">{label}</span>
      </button>
      {open && (
        <span className={`composer-memory-tip${end ? " is-end" : ""}`}>
          <span id={id} className="composer-memory-text"><strong>{label}</strong> {text} <span className="muted">{t("memind.history")}</span></span>
          <button type="button" className="link small" onClick={go} onBlur={(e) => { if (!e.currentTarget.closest(".composer-memory")?.contains(e.relatedTarget as Node | null)) setOpen(false); }}>
            {t(state === "reduced" ? "memind.openAccount" : "memind.open")}
          </button>
        </span>
      )}
    </span>
  );
}
