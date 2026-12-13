import { useMemo } from "react";
import { useT, type Key } from "../i18n";
import { welcomeFor } from "../lib/starters";
import { useStore } from "../store";
import { mergeStarterDraft } from "../lib/starterDraft";
import type { Bot } from "../types";
import { Icon } from "./Icon";
import "./Comfort7.css";

/**
 * L145 « Tour d'accueil »: in a new bot's empty chat, one question with 3 choices and four starter
 * requests fitted to its role (they go into the message box, to adjust before sending). All choices draft text; only explicit send runs a mission.
 */
export function BotWelcome({ bot }: { bot: Bot }) {
  const t = useT();
  const w = useMemo(() => welcomeFor(bot, (key) => t(key as Key)), [bot, t]);
  const draft = (prompt: string) => { const s = useStore.getState(); s.setDraft(bot.id, mergeStarterDraft(s.drafts[bot.id] ?? "", prompt)); s.focusComposer(); };
  return (
    <section className="welcome" aria-labelledby={`welcome-${bot.id}`}>
      <p className="welcome-q" id={`welcome-${bot.id}`}><Icon name="chat" size={15} /> {w.question}</p>
      <div className="welcome-choices">
        {w.choices.map((c) => (
          <button key={c.label} type="button" className="btn welcome-choice" onClick={() => draft(c.prompt)} title={c.prompt}>
            {c.label}
          </button>
        ))}
      </div>
      <p className="welcome-sub muted small">{t("c7.welcome.starters")}</p>
      <div className="ideas-grid welcome-starters">
        {w.starters.map((s) => (
          <button key={s.label} type="button" className="idea" onClick={() => draft(s.prompt)} title={s.prompt}>
            <span className="idea-title">{s.label}</span>
            <span className="idea-why muted small">{s.prompt}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
