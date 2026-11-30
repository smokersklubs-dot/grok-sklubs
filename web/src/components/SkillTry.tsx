/**
 * A skill's example request and prerequisites, in its row of Bot settings → Skills (server skillplus.ts):
 *  - « Essayer cette compétence »: puts the example request in the bot's message box (nothing is sent) and closes the
 *    settings, so the owner sees the skill at work (NIGHTLY-LABS sweep l.112);
 *  - what the skill needs (app:<name>, tool:<family>, computer): while one is missing the bot does not get the skill,
 *    and the row says what is missing (OPENCLAW sweep D5).
 */
import { useEffect, useState } from "react";
import { api, errText } from "../api";
import { useT } from "../i18n";
import { useStore } from "../store";
import type { Skill } from "../types";
import { Icon } from "./Icon";
import "./SkillTry.css";

interface Plus { example: string; requires: string[]; missing: string[] }
const cache = new Map<string, Promise<Record<string, Plus>>>();
const load = (botId: string, fresh = false) => {
  if (fresh || !cache.has(botId)) cache.set(botId, api<{ skills: Record<string, Plus> }>("GET", `/bots/${botId}/skills/plus`).then((r) => r.skills, () => ({})));
  return cache.get(botId)!;
};

export function SkillTry({ skill, botId }: { skill: Skill; botId: string }) {
  const t = useT();
  const [plus, setPlus] = useState<Plus | null>(null);
  const [editing, setEditing] = useState(false);
  const [example, setExample] = useState("");
  const [requires, setRequires] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { let live = true; void load(botId).then((all) => { if (live) setPlus(all[skill.id] ?? { example: "", requires: [], missing: [] }); }); return () => { live = false; }; }, [botId, skill.id]);
  if (!plus) return null;
  const tryIt = () => {
    const s = useStore.getState();
    s.setDraft(botId, plus.example);
    s.closeBotSettings();
    s.selectBot(botId);
  };
  const save = async () => {
    setError(null);
    try {
      const list = requires.split(/[,\n]+/).map((x) => x.trim()).filter(Boolean);
      const r = await api<{ plus: Plus }>("PUT", `/skills/${skill.id}/plus`, { example, requires: list });
      setPlus(r.plus); setEditing(false); void load(botId, true);
    } catch (e) { setError(errText(e)); }
  };
  return (
    <div className="skill-try">
      {plus.missing.length > 0 && <p className="skill-try-missing small" role="status"><Icon name="alert" size={13} /> {t("skill.missing", { list: plus.missing.join(", ") })}</p>}
      {!editing && (
        <div className="skill-try-row">
          {plus.example && <button type="button" className="btn btn-small" onClick={tryIt} title={plus.example}><Icon name="play" size={12} /> {t("skill.try")}</button>}
          <button type="button" className="btn btn-small btn-ghost" onClick={() => { setExample(plus.example); setRequires(plus.requires.join(", ")); setEditing(true); }}>{t(plus.example || plus.requires.length ? "skill.tryEdit" : "skill.tryAdd")}</button>
        </div>
      )}
      {editing && (
        <div className="skill-try-edit">
          <label className="field-label" htmlFor={`try-${skill.id}`}>{t("skill.example")}</label>
          <input id={`try-${skill.id}`} className="input" maxLength={300} value={example} onChange={(e) => setExample(e.target.value)} placeholder={t("skill.examplePlaceholder")} />
          <label className="field-label" htmlFor={`req-${skill.id}`}>{t("skill.requires")}</label>
          <input id={`req-${skill.id}`} className="input" value={requires} onChange={(e) => setRequires(e.target.value)} placeholder="app:Gmail, tool:web, computer" />
          <p className="field-hint">{t("skill.requiresHint")}</p>
          {error && <p className="notice-error" role="alert">{error}</p>}
          <div className="skill-try-row">
            <button type="button" className="btn btn-small btn-primary" onClick={() => void save()}>{t("common.save")}</button>
            <button type="button" className="btn btn-small btn-ghost" onClick={() => setEditing(false)}>{t("common.cancel")}</button>
          </div>
        </div>
      )}
    </div>
  );
}
