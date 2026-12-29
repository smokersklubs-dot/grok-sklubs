import { useEffect, useRef, useState } from "react";
import { api, enc, errText } from "../api";
import { useT } from "../i18n";
import { useStore } from "../store";
import type { Bot } from "../types";
import { Icon } from "./Icon";
import "./VoicePlus.css";

export const EFFORTS = ["low", "medium", "high", "xhigh"] as const;
const choices = ["", "auto", ...EFFORTS] as const;
type Level = (typeof choices)[number];
const asLevel = (v: string): Level => choices.find((e) => e === v) ?? "";

/** One conversation, one persisted choice. The range is only a UI for the native effort contract. */
export function ComposerReasoning({ bot }: { bot: Bot }) {
  const t = useT();
  const [chosen, setChosen] = useState<Level>("");
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const active = useRef(false);
  const saved = useRef<Level>("");
  const desired = useRef<Level>("");
  const writing = useRef(false);
  const endpoint = `/bots/${enc(bot.id)}/conversations`;
  useEffect(() => {
    active.current = true;
    let live = true;
    setReady(false);
    setFailed(false);
    api<{ conversations: { generation: number; effort?: string }[] }>("GET", endpoint)
      .then((r) => {
        if (!live) return;
        const level = asLevel(r.conversations.find((c) => c.generation === bot.generation)?.effort ?? "");
        saved.current = desired.current = level;
        setChosen(level);
        setReady(true);
      }, () => { if (live) setFailed(true); });
    return () => { live = false; active.current = false; };
  }, [endpoint, bot.generation, attempt]);

  // Serialize saves: rapid dragging never lets an older network response overwrite the latest selection.
  const pick = async (value: Level) => {
    desired.current = value;
    setChosen(value);
    if (writing.current) return;
    writing.current = true;
    setSaving(true);
    try {
      while (active.current && saved.current !== desired.current) {
        const next = desired.current;
        await api("PATCH", `${endpoint}/${bot.generation}`, { effort: next });
        saved.current = next;
      }
    } catch (e) {
      if (active.current) {
        desired.current = saved.current;
        setChosen(saved.current);
        useStore.getState().showToast(errText(e));
      }
    } finally {
      writing.current = false;
      if (active.current) setSaving(false);
    }
  };
  const levelLabel = (level: Level) => level === "auto" ? t("modes.auto") : level ? t(`effort.${level}.title`) : t("reason.inherit");
  const shown = levelLabel(chosen);
  return (
    <div className="composer-power" aria-busy={saving}>
      <div className="composer-power-label">
        <Icon name="bulb" size={14} />
        <span>{t("reason.label")} : <strong>{shown}</strong></span>
        {saving && <span role="status">{t("reason.saving")}</span>}
        {failed && <button type="button" className="link" onClick={() => retry((n) => n + 1)}>{t("common.tryAgain")}</button>}
      </div>
      <input type="range" min={0} max={choices.length - 1} step={1} value={choices.indexOf(chosen)}
        disabled={!ready} aria-label={t("reason.title")} aria-valuetext={shown}
        onChange={(e) => void pick(choices[Number(e.target.value)] ?? "")} />
      <div className="composer-power-ticks" aria-hidden="true">
        {choices.map((e) => <span key={e}>{levelLabel(e)}</span>)}
      </div>
    </div>
  );
}
