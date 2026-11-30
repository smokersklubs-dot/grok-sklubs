import { useEffect, useId, useState } from "react";
import { api, enc, errText } from "../api";
import { useT, type Key } from "../i18n";
import type { Bot } from "../types";
import { Icon, Spinner } from "./Icon";
import { ErrorNote } from "./ui";
import "./RoutineDelivery.css";

/**
 * « Nouvelle routine » (server newwork.ts, CopilotKit l. 94): four plain questions; the server says whether that is a
 * routine, a goal or a check-in (the owner can change the choice), and « Créer » hands it to the bot in its chat.
 */
type Kind = "routine" | "goal" | "checkin";
interface Answers { what: string; start: "" | "time" | "event" | "now"; does: "" | "act" | "warn"; until: "" | "always" | "done" }
const QUESTIONS = [
  { key: "start", options: ["time", "event", "now"] },
  { key: "does", options: ["act", "warn"] },
  { key: "until", options: ["always", "done"] },
] as const;

export function NewWork({ bot, onDone, startOpen, startWhat }: { bot: Bot; onDone: (note: string) => void; startOpen?: boolean; /** Gallery: a description already typed. */ startWhat?: string }) {
  const t = useT();
  const uid = useId();
  const [open, setOpen] = useState(!!startOpen);
  const [a, setA] = useState<Answers>({ what: startWhat ?? "", start: startWhat ? "time" : "", does: "", until: "" });
  const [pick, setPick] = useState<{ kind: Kind; reason: string } | null>(null);
  const [chosen, setChosen] = useState<Kind | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const payload = { what: a.what, ...(a.start ? { start: a.start } : {}), ...(a.does ? { does: a.does } : {}), ...(a.until ? { until: a.until } : {}) };
  useEffect(() => {
    if (!open || a.what.trim().length < 3) { setPick(null); return; }
    let dead = false;
    const timer = window.setTimeout(() => {
      api<{ kind: Kind; reason: string }>("POST", `/bots/${enc(bot.id)}/new-work/preview`, payload).then((p) => { if (!dead) { setPick(p); setChosen(null); } }, () => undefined);
    }, 300);
    return () => { dead = true; window.clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, bot.id, a.what, a.start, a.does, a.until]);
  const kind = chosen ?? pick?.kind ?? null;
  const create = async () => {
    if (!kind) return;
    setBusy(true); setError(null);
    try {
      await api("POST", `/bots/${enc(bot.id)}/new-work`, { ...payload, kind });
      setA({ what: "", start: "", does: "", until: "" }); setPick(null); setChosen(null); setOpen(false);
      onDone(t("newWork.created", { name: bot.name }));
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  if (!open) return <div className="row-end"><button type="button" className="btn btn-small btn-primary" onClick={() => setOpen(true)}><Icon name="plus" size={13} /> {t("newWork.open")}</button></div>;
  return (
    <form className="new-work" onSubmit={(e) => { e.preventDefault(); if (!busy) void create(); }}>
      <h3><Icon name="clock" size={15} /> {t("newWork.title")}</h3>
      <p className="small muted">{t("newWork.intro")}</p>
      <div className="field">
        <label className="field-label" htmlFor={`${uid}w`}>{t("newWork.what")}</label>
        <textarea id={`${uid}w`} className="input" value={a.what} maxLength={2000} placeholder={t("newWork.whatPlaceholder")} onChange={(e) => setA({ ...a, what: e.target.value })} />
      </div>
      {QUESTIONS.map((q) => (
        <fieldset key={q.key} className="new-work-q">
          <legend>{t(`newWork.${q.key}` as Key)}</legend>
          <div className="new-work-opts">
            {q.options.map((o) => (
              <label key={o}>
                <input type="radio" name={`${uid}${q.key}`} value={o} checked={a[q.key] === o} onChange={() => setA({ ...a, [q.key]: o })} />
                {t(`newWork.${q.key}.${o}` as Key)}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      {pick && kind && (
        <div className="new-work-pick" role="status">
          <span>{t("newWork.pick")}</span>
          <strong>{t(`newWork.kind.${kind}` as Key)}</strong>
          <span className="small muted">{chosen ? t("newWork.yourChoice") : pick.reason}</span>
          <label className="small" htmlFor={`${uid}k`}>{t("newWork.change")}</label>
          <select id={`${uid}k`} className="input" value={kind} onChange={(e) => setChosen(e.target.value as Kind)}>
            {(["routine", "goal", "checkin"] as const).map((k) => <option key={k} value={k}>{t(`newWork.kind.${k}` as Key)}</option>)}
          </select>
        </div>
      )}
      <ErrorNote>{error}</ErrorNote>
      <div className="row-end">
        <button type="button" className="btn btn-small" onClick={() => setOpen(false)}>{t("common.cancel")}</button>
        <span className="spacer" />
        <button type="submit" className="btn btn-small btn-primary" disabled={busy || !kind || a.what.trim().length < 3}>{busy ? <><Spinner size={12} /> {t("newWork.creating")}</> : t("newWork.create")}</button>
      </div>
    </form>
  );
}
