import { useEffect, useId, useState } from "react";
import { api, enc, errText } from "../api";
import { useT, type Key } from "../i18n";
import { useStore } from "../store";
import { ErrorNote, Loading } from "./ui";
import { CallLog } from "./TelephonyLog";
import { useLinkCode } from "./SecurityLot1";
import "./TelephonySettings.css";

/**
 * Settings → Telephony (server telephony/routes.ts, docs/TELEPHONIE.md): what is account-wide for the telephony channels
 * — the rules for calls and SMS (hours, caps, spend cap, recording, the owner's own number), the do-not-call list and the
 * calls and messages log. The numbers and the WhatsApp Business account themselves are channels of each bot (Bot
 * settings → Channels, TelephonyChannels.tsx): this page lists which bot has which line.
 */
interface Rules {
  ownerNumber: string; ownerNumberShown: string; timezone: string; days: number[]; start: string; end: string;
  maxCallsPerDay: number; maxSmsPerDay: number; maxCallMinutes: number; monthlyCapCents: number; costPerMinuteCents: number; costPerSmsCents: number;
  recording: "off" | "announce"; inbound: "assistant" | "message"; transfer: boolean; approvalCalls: boolean; approvalCallDelayMin: number; ownerSmsCommands: boolean;
}
export interface TelView {
  lines: { botId: string; botName: string; number: string; sms: boolean; voice: boolean }[];
  rules: Rules; dnc: { number: string; note: string; createdAt: number }[];
}

export function TelephonySection({ initial }: { initial?: TelView }) {
  const t = useT();
  const [v, setV] = useState<TelView | null>(initial ?? null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (initial) return; let dead = false; api<TelView>("GET", "/telephony").then((x) => !dead && setV(x), (e) => !dead && setError(errText(e))); return () => { dead = true; }; }, [initial]);
  /** Every change goes through here: the server answers with the whole view. */
  const act = async (method: "PUT" | "POST" | "DELETE", url: string, body?: unknown): Promise<boolean> => {
    setError(null);
    try { setV(await api<TelView>(method, url, body)); return true; } catch (e) { setError(errText(e)); return false; }
  };
  return (
    <div className="tel">
      <h2>{t("settings.section.telephony")}</h2>
      <p className="muted small">{t("tel.intro")}</p>
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
      {!v ? <Loading /> : <>
        <Lines v={v} />
        <RulesForm v={v} act={act} />
        <DoNotCall v={v} act={act} />
        <CallLog />
      </>}
    </div>
  );
}

type Act = (method: "PUT" | "POST" | "DELETE", url: string, body?: unknown) => Promise<boolean>;

/** Which bot has which line (connected in each bot's Channels tab). */
function Lines({ v }: { v: TelView }) {
  const t = useT();
  const id = useId();
  const openBot = useStore((s) => s.openBotSettings);
  return (
    <section className="tel-block" aria-labelledby={`${id}-lines`}>
      <h3 id={`${id}-lines`}>{t("tel.lines")}</h3>
      <p className="muted small">{t("tel.linesText")}</p>
      {v.lines.length === 0 ? <p className="muted small">{t("tel.noLine")}</p> : (
        <ul className="tel-list">
          {v.lines.map((l) => (
            <li key={l.botId} className="tel-row">
              <span className="tel-number">{l.number}</span>
              <span className="tel-chips">{l.voice && <span className="chip">{t("tel.voice")}</span>}{l.sms && <span className="chip">SMS</span>}</span>
              <span className="muted small">{l.botName}</span>
              <span className="tel-actions"><button type="button" className="btn btn-small" onClick={() => openBot(l.botId, "channels")}>{t("tel.openChannels")}</button></span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const DAYS = [1, 2, 3, 4, 5, 6, 7];

function RulesForm({ v, act }: { v: TelView; act: Act }) {
  const t = useT();
  const id = useId();
  const [r, setR] = useState<Rules>(v.rules);
  const [saved, setSaved] = useState(false);
  useEffect(() => setR(v.rules), [v.rules]);
  const num = (k: keyof Rules, scale = 1) => (e: React.ChangeEvent<HTMLInputElement>) => setR((x) => ({ ...x, [k]: Math.round(Number(e.target.value) * scale) }));
  const flag = (k: "transfer" | "approvalCalls" | "ownerSmsCommands") => (e: React.ChangeEvent<HTMLInputElement>) => setR((x) => ({ ...x, [k]: e.target.checked }));
  const link = useLinkCode(r.ownerNumber !== v.rules.ownerNumber);
  const save = async () => { setSaved(false); const { ownerNumberShown: _s, ...rest } = r; if (await act("PUT", "/telephony/rules", { ...rest, ...link.body })) setSaved(true); link.clear(); };
  return (
    <section className="tel-block" aria-labelledby={`${id}-rules`}>
      <h3 id={`${id}-rules`}>{t("tel.rules")}</h3>
      <p className="muted small">{t("tel.rulesText")}</p>
      <form className="tel-form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <label className="field"><span className="field-label">{t("tel.ownerNumber")}</span>
          <input className="input" type="tel" inputMode="tel" placeholder={v.rules.ownerNumberShown || "+33612345678"} value={r.ownerNumber} onChange={(e) => setR((x) => ({ ...x, ownerNumber: e.target.value }))} />
          <span className="field-hint">{t("tel.ownerNumberHint")}</span>
        </label>
        {link.field}
        <fieldset className="tel-days"><legend className="field-label">{t("tel.days")}</legend>
          {DAYS.map((d) => (
            <label key={d} className="check-row small"><input type="checkbox" checked={r.days.includes(d)} onChange={(e) => setR((x) => ({ ...x, days: e.target.checked ? [...x.days, d].sort() : x.days.filter((y) => y !== d) }))} /><span>{t(`tel.day${d}` as Key)}</span></label>
          ))}
        </fieldset>
        <div className="tel-grid">
          <label className="field"><span className="field-label">{t("tel.start")}</span><input className="input" type="time" value={r.start} onChange={(e) => setR((x) => ({ ...x, start: e.target.value }))} /></label>
          <label className="field"><span className="field-label">{t("tel.end")}</span><input className="input" type="time" value={r.end} onChange={(e) => setR((x) => ({ ...x, end: e.target.value }))} /></label>
          <label className="field"><span className="field-label">{t("tel.timezone")}</span><input className="input" spellCheck={false} value={r.timezone} onChange={(e) => setR((x) => ({ ...x, timezone: e.target.value }))} /></label>
        </div>
        <p className="field-hint">{t("tel.hoursHint")}</p>
        <div className="tel-grid">
          <label className="field"><span className="field-label">{t("tel.maxCalls")}</span><input className="input" type="number" min={0} max={200} value={r.maxCallsPerDay} onChange={num("maxCallsPerDay")} /></label>
          <label className="field"><span className="field-label">{t("tel.maxSms")}</span><input className="input" type="number" min={0} max={500} value={r.maxSmsPerDay} onChange={num("maxSmsPerDay")} /></label>
          <label className="field"><span className="field-label">{t("tel.maxMinutes")}</span><input className="input" type="number" min={1} max={60} value={r.maxCallMinutes} onChange={num("maxCallMinutes")} /></label>
          <label className="field"><span className="field-label">{t("tel.monthlyCap")}</span><input className="input" type="number" min={0} step="0.5" value={r.monthlyCapCents / 100} onChange={num("monthlyCapCents", 100)} /></label>
          <label className="field"><span className="field-label">{t("tel.costMinute")}</span><input className="input" type="number" min={0} step="0.01" value={r.costPerMinuteCents / 100} onChange={num("costPerMinuteCents", 100)} /></label>
          <label className="field"><span className="field-label">{t("tel.costSms")}</span><input className="input" type="number" min={0} step="0.01" value={r.costPerSmsCents / 100} onChange={num("costPerSmsCents", 100)} /></label>
        </div>
        <p className="field-hint">{t("tel.capHint")}</p>
        <div className="tel-grid">
          <label className="field"><span className="field-label">{t("tel.recording")}</span>
            <select className="input" value={r.recording} onChange={(e) => setR((x) => ({ ...x, recording: e.target.value === "announce" ? "announce" : "off" }))}>
              <option value="off">{t("tel.recordingOff")}</option><option value="announce">{t("tel.recordingAnnounce")}</option>
            </select>
          </label>
          <label className="field"><span className="field-label">{t("tel.inbound")}</span>
            <select className="input" value={r.inbound} onChange={(e) => setR((x) => ({ ...x, inbound: e.target.value === "message" ? "message" : "assistant" }))}>
              <option value="assistant">{t("tel.inboundAssistant")}</option><option value="message">{t("tel.inboundMessage")}</option>
            </select>
          </label>
        </div>
        <label className="check-row small"><input type="checkbox" checked={r.transfer} onChange={flag("transfer")} /><span>{t("tel.transfer")}</span></label>
        <label className="check-row small"><input type="checkbox" checked={r.approvalCalls} onChange={flag("approvalCalls")} /><span>{t("tel.approvalCalls")}</span></label>
        {r.approvalCalls && <label className="field tel-indent"><span className="field-label">{t("tel.approvalDelay")}</span><input className="input tel-short" type="number" min={0} max={120} value={r.approvalCallDelayMin} onChange={num("approvalCallDelayMin")} /></label>}
        <label className="check-row small"><input type="checkbox" checked={r.ownerSmsCommands} onChange={flag("ownerSmsCommands")} /><span>{t("tel.ownerSms")}</span></label>
        <div className="tel-actions">
          <button type="submit" className="btn btn-primary btn-small">{t("common.save")}</button>
          {saved && <span className="provider-check is-ok" role="status">{t("remind.saved")}</span>}
        </div>
      </form>
    </section>
  );
}

function DoNotCall({ v, act }: { v: TelView; act: Act }) {
  const t = useT();
  const id = useId();
  const [n, setN] = useState("");
  const [note, setNote] = useState("");
  return (
    <section className="tel-block" aria-labelledby={`${id}-dnc`}>
      <h3 id={`${id}-dnc`}>{t("tel.dnc")}</h3>
      <p className="muted small">{t("tel.dncText")}</p>
      <form className="tel-inline" onSubmit={(e) => { e.preventDefault(); void act("POST", "/telephony/dnc", { number: n, note }).then((ok) => { if (ok) { setN(""); setNote(""); } }); }}>
        <label className="field"><span className="field-label">{t("tel.dncNumber")}</span><input className="input" type="tel" inputMode="tel" placeholder="+33612345678" value={n} onChange={(e) => setN(e.target.value)} /></label>
        <label className="field"><span className="field-label">{t("tel.dncNote")}</span><input className="input" value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} /></label>
        <button type="submit" className="btn btn-small" disabled={!n.trim()}>{t("tel.dncAdd")}</button>
      </form>
      {v.dnc.length > 0 && (
        <ul className="tel-list">
          {v.dnc.map((d) => (
            <li key={d.number} className="tel-row"><span className="tel-number">{d.number}</span><span className="muted small">{d.note}</span>
              <button type="button" className="btn btn-small btn-ghost" onClick={() => void act("DELETE", `/telephony/dnc/${enc(d.number)}`)}>{t("tel.dncRemove")}</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
