import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api, enc, errText } from "../api";
import { useT } from "../i18n";
import { prettyModel } from "../lib/engines";
import { parseFavs, toggleFav } from "../lib/modelfavs";
import { useStore } from "../store";
import type { Bot, Live } from "../types";
import type { PromptView } from "../types";
import { Gloss } from "./Gloss";
import { Icon } from "./Icon";
import { ConversationModelPicker } from "./ConversationModelPicker";
import "./Comfort7.css";
import { OPEN_MODEL_MENU } from "../lib/slashbuiltins";
import { SubscriptionAccountMeta } from "./SubscriptionAccountMeta";
import { ComposerReasoning } from "./ComposerReasoning"; // L150 reasoning per conversation
import { ComposerMemory } from "./ComposerMemory"; import { memoryState, NO_LEARN_EVENT } from "../lib/memoryindicator"; // V1-081 kept or not

/**
 * Above the composer (backlog A-FAIRE L150 / L138): the model of this conversation, changed in two clicks (the bot's own
 * model stays its default), and how full the conversation's context is, with « Compacter » one tap away in the bot's
 * memory settings. Both read from the server; nothing is guessed: an unknown value shows « — », never 0 %.
 * V1-081: whether the bot keeps something of this conversation (ComposerMemory.tsx), from the same reading.
 */
const FAVS_KEY = "sklubot.models.favs";

export const CONVERSATION_MODEL_EVENT = "sklubot:conversation-model";

export function ComposerMeta({ bot, live }: { bot: Bot; live: Live }) {
  const t = useT();
  const [chosen, setChosenState] = useState<string>("");
  // The header (WorkContext) shows the model this conversation really uses, not only the bot's default (audit 16/12:
  // the header said « NVIDIA Nemotron » while the conversation ran on the private Qwen and never answered).
  const setChosen = (ref: string) => { setChosenState(ref); window.dispatchEvent(new CustomEvent(CONVERSATION_MODEL_EVENT, { detail: { botId: bot.id, ref } })); };
  // ComposerMeta is keyed by account bot and conversation generation.
  const alive = useRef(false);
  const modelSaved = useRef(false);
  const writes = useRef(Promise.resolve());
  const [percent, setPercent] = useState<number | null>(null);
  const [learn, setLearn] = useState<{ noLearn: boolean; autoLearn: boolean } | null>(null);
  const [menu, setMenu] = useState(false);
  // L150: starred models first (kept in this browser), and a model no longer offered shown greyed (lib/modelfavs.ts).
  const [favs, setFavs] = useState<string[]>(() => { try { return parseFavs(localStorage.getItem(FAVS_KEY)); } catch { return []; } });
  const star = (ref: string) => setFavs((f) => { const next = toggleFav(f, ref); try { localStorage.setItem(FAVS_KEY, JSON.stringify(next)); } catch { /* not kept */ } return next; });
  const running = live.running;
  useEffect(() => {
    let dead = false;
    alive.current = true;
    api<{ conversations: { generation: number; model: string; current: boolean }[] }>("GET", `/bots/${enc(bot.id)}/conversations`)
      .then((r) => {
        if (!dead && !modelSaved.current) setChosen(r?.conversations?.find((c) => c.current)?.model ?? "");
      }, () => { if (!dead && !modelSaved.current) setChosen(""); });
    return () => { dead = true; alive.current = false; };
  }, [bot.id, bot.generation]);
  useEffect(() => {
    if (running) return;
    let dead = false;
    api<PromptView>("GET", `/bots/${enc(bot.id)}/prompt-view`).then((r) => {
      if (dead) return;
      setPercent(Number.isFinite(r.context?.percent) ? r.context.percent : null);
      setLearn(typeof r.noLearn === "boolean" ? { noLearn: r.noLearn, autoLearn: r.autoLearn !== false } : null);
    }, () => { if (!dead) { setPercent(null); setLearn(null); } });
    return () => { dead = true; };
  }, [bot.id, bot.generation, running]);
  useEffect(() => {
    const on = (e: Event) => { const d = (e as CustomEvent<{ botId: string; noLearn: boolean }>).detail; if (d?.botId === bot.id) setLearn((l) => (l ? { ...l, noLearn: d.noLearn } : l)); };
    window.addEventListener(NO_LEARN_EVENT, on);
    return () => window.removeEventListener(NO_LEARN_EVENT, on);
  }, [bot.id]);
  // « /modele » typed in the box opens this menu (lib/slashbuiltins.ts).
  useEffect(() => {
    const on = (e: Event) => { if ((e as CustomEvent).detail === bot.id) setMenu(true); };
    window.addEventListener(OPEN_MODEL_MENU, on);
    return () => window.removeEventListener(OPEN_MODEL_MENU, on);
  }, [bot.id]);
  const pick = (ref: string) => {
    setMenu(false);
    // Serialize the actual PATCH requests. Filtering stale responses alone
    // would still let the server persist the earlier selection last.
    writes.current = writes.current.then(async () => {
      if (!alive.current) return;
      try {
        await api("PATCH", `/bots/${enc(bot.id)}/conversations/${bot.generation}`, { model: ref });
        if (!alive.current) return;
        modelSaved.current = true;
        setChosen(ref);
        useStore.getState().showToast(ref ? t("c7.model.set", { model: ref === "auto" ? t("modes.auto") : prettyModel(ref.split(":").slice(1).join(":")) }) : t("c7.model.reset"));
      } catch (e) { if (alive.current) useStore.getState().showToast(errText(e)); }
    });
  };
  const label = (ref: string) => { if (ref === "auto") return t("modes.auto"); const m = ref.split(":").slice(1).join(":") || ref; return m === "default" ? t("c7.model.default") : prettyModel(m); };
  const current = chosen || bot.model;
  const level = percent === null ? "unknown" : percent >= 80 ? "high" : percent >= 60 ? "mid" : "low";
  return (
    <div className="composer-meta">
      <div className="menu-wrap">
        <button type="button" className={`chip chip-button composer-model${chosen ? " is-chosen" : ""}`} aria-haspopup="dialog" aria-expanded={menu} onClick={() => setMenu(true)}
          title={t("c7.model.title")} aria-label={t("c7.model.aria", { model: current ? label(current) : t("c7.model.default") })}>
          <Icon name="brain" size={13} /> <span className="truncate">{current ? label(current) : t("c7.model.default")}</span>{chosen && <span className="composer-model-tag">{t("c7.model.thisChat")}</span>}
          <Icon name="chevronDown" size={12} />
        </button>
        {menu && createPortal(<ConversationModelPicker key={bot.id} botId={bot.id} defaultModel={bot.model} chosen={chosen}
          favorites={favs} onFavorite={star} onPick={(ref) => void pick(ref)} onClose={() => setMenu(false)} />, document.body)}
      </div>
      {bot.kind === "agent" && <ComposerReasoning bot={bot} />}
      {bot.kind === "agent" && <SubscriptionAccountMeta botId={bot.id} model={current} />}
      {learn && <ComposerMemory bot={bot} state={memoryState(learn.noLearn, learn.autoLearn)} />}
      <span className="composer-gauge" data-level={level}>
        <Gloss term="context" />
        <span className="gauge-bar" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent ?? undefined} aria-valuetext={percent === null ? t("c7.ctx.unknown") : `${percent} %`} aria-label={t("c7.ctx.label")}>
          <span style={{ width: `${Math.min(100, percent ?? 0)}%` }} />
        </span>
        <button type="button" className="link small" onClick={() => useStore.getState().openBotSettings(bot.id, "memories")} title={t("c7.ctx.open")} aria-label={t("c7.ctx.label") + " · " + (percent === null ? t("c7.ctx.unknown") : percent + " %") + ". " + t("c7.ctx.open")}>
          {percent === null ? "—" : `${percent} %`}
        </button>
      </span>
    </div>
  );
}
