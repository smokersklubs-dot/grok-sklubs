import { useEffect, useId, useState } from "react";
import { api, errText } from "../api";
import { useT, type Key } from "../i18n";
import { relTime } from "../lib/format";
import { useStore } from "../store";
import { ConfirmButton, CopyButton, ErrorNote, Loading } from "./ui";

/**
 * Settings → Telephony, second half: WhatsApp through Meta's official WhatsApp Business Cloud API (server
 * telephony/whatsapp.ts: verify token + X-Hub-Signature-256, 24-hour window, the owner's notification template) and the
 * log of calls and messages (GET /telephony/log).
 */
export interface WhatsAppView {
  connected: boolean; phoneNumberId: string; wabaId: string; displayNumber: string; botId: string | null; ownerNumber: string;
  templateName: string; templateLang: string; notify: boolean; hasToken: boolean; hasAppSecret: boolean; webhookUrl: string; verifyToken: string;
}
type Act = (method: "PUT" | "POST" | "DELETE", url: string, body?: unknown) => Promise<boolean>;

export function WhatsAppSettings({ view, act }: { view: WhatsAppView; act: Act }) {
  const t = useT();
  const id = useId();
  const bots = useStore((s) => s.bots);
  const own = Object.values(bots).filter((b) => b.kind === "agent" && !b.access).sort((a, b) => a.name.localeCompare(b.name));
  const blank = (w: WhatsAppView) => ({ phoneNumberId: w.phoneNumberId, wabaId: w.wabaId, displayNumber: w.displayNumber, token: "", appSecret: "", ownerNumber: w.ownerNumber, botId: w.botId ?? "", templateName: w.templateName, templateLang: w.templateLang, notify: w.notify });
  const [f, setF] = useState(blank(view));
  const [busy, setBusy] = useState(false);
  useEffect(() => setF(blank(view)), [view]);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const save = async () => { setBusy(true); await act("PUT", "/telephony/whatsapp", { ...f, token: f.token || undefined, appSecret: f.appSecret || undefined, botId: f.botId || null }); setBusy(false); };
  return (
    <section className="tel-block" aria-labelledby={`${id}-wa`}>
      <h3 id={`${id}-wa`}>WhatsApp</h3>
      <p className="muted small">{t("tel.waText")}</p>
      <form className="tel-form" autoComplete="off" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="tel-grid">
          <label className="field"><span className="field-label">Phone number ID</span><input className="input" spellCheck={false} inputMode="numeric" value={f.phoneNumberId} onChange={set("phoneNumberId")} /></label>
          <label className="field"><span className="field-label">WhatsApp Business Account ID</span><input className="input" spellCheck={false} inputMode="numeric" value={f.wabaId} onChange={set("wabaId")} /></label>
          <label className="field"><span className="field-label">{t("tel.waDisplay")}</span><input className="input" type="tel" value={f.displayNumber} onChange={set("displayNumber")} /></label>
        </div>
        <label className="field"><span className="field-label">{t("tel.waToken")}</span>
          <input className="input" type="password" spellCheck={false} placeholder={view.hasToken ? t("remind.secretSaved") : "EAA…"} value={f.token} onChange={set("token")} data-1p-ignore="" data-lpignore="true" />
          <span className="field-hint">{t("tel.waTokenHint")}</span>
        </label>
        <label className="field"><span className="field-label">{t("tel.waSecret")}</span>
          <input className="input" type="password" spellCheck={false} placeholder={view.hasAppSecret ? t("remind.secretSaved") : ""} value={f.appSecret} onChange={set("appSecret")} data-1p-ignore="" data-lpignore="true" />
          <span className="field-hint">{t("tel.waSecretHint")}</span>
        </label>
        <div className="tel-grid">
          <label className="field"><span className="field-label">{t("tel.waOwner")}</span><input className="input" type="tel" inputMode="tel" placeholder="+33612345678" value={f.ownerNumber} onChange={set("ownerNumber")} /></label>
          <label className="field"><span className="field-label">{t("tel.waBot")}</span>
            <select className="input" value={f.botId} onChange={set("botId")}>
              <option value="">{t("tel.noBot")}</option>
              {own.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
        </div>
        <div className="tel-grid">
          <label className="field"><span className="field-label">{t("tel.waTemplate")}</span><input className="input" spellCheck={false} placeholder="sklubot_notification" value={f.templateName} onChange={set("templateName")} /></label>
          <label className="field"><span className="field-label">{t("tel.waTemplateLang")}</span><input className="input tel-short" spellCheck={false} placeholder="fr" value={f.templateLang} onChange={set("templateLang")} /></label>
        </div>
        <p className="field-hint">{t("tel.waTemplateHint")}</p>
        <label className="check-row small"><input type="checkbox" checked={f.notify} onChange={(e) => setF((x) => ({ ...x, notify: e.target.checked }))} /><span>{t("tel.waNotify")}</span></label>
        <div className="tel-actions">
          <button type="submit" className="btn btn-primary btn-small" disabled={busy}>{busy ? t("common.saving") : t("common.save")}</button>
          {view.connected && <ConfirmButton className="btn btn-small btn-ghost" label={t("tel.disconnect")} onConfirm={async () => { await act("DELETE", "/telephony/whatsapp"); }} />}
        </div>
      </form>
      {view.connected && (
        <div className="tel-hooks">
          <p className="muted small">{t("tel.waHook")}</p>
          <div className="tel-hook"><span className="field-label">Callback URL</span><code>{view.webhookUrl}</code><CopyButton text={view.webhookUrl} /></div>
          <div className="tel-hook"><span className="field-label">Verify token</span><code>{view.verifyToken}</code><CopyButton text={view.verifyToken} /></div>
        </div>
      )}
    </section>
  );
}

interface LogEntry { id: string; botId: string | null; channel: "call" | "sms" | "whatsapp"; direction: "in" | "out"; kind: string; peer: string; line: string; purpose: string; status: string; summary: string; durationS: number; costCents: number; createdAt: number }

const STATUS: Record<string, Key> = {
  completed: "tel.st.completed", "in-progress": "tel.st.live", ringing: "tel.st.ringing", dialing: "tel.st.dialing", refused: "tel.st.refused", failed: "tel.st.failed",
  "no-answer": "tel.st.noAnswer", busy: "tel.st.busy", canceled: "tel.st.failed", unanswered: "tel.st.noAnswer", sent: "tel.st.sent", sending: "tel.st.dialing", received: "tel.st.received",
};

export function CallLog() {
  const t = useT();
  const id = useId();
  const bots = useStore((s) => s.bots);
  const [log, setLog] = useState<LogEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => api<{ log: LogEntry[] }>("GET", "/telephony/log?limit=60").then((r) => setLog(r.log), (e) => setError(errText(e)));
  useEffect(() => { void load(); }, []);
  const duration = (s: number) => (s < 60 ? `${s} s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`);
  return (
    <section className="tel-block" aria-labelledby={`${id}-log`}>
      <div className="tel-head"><h3 id={`${id}-log`}>{t("tel.log")}</h3><button type="button" className="btn btn-small btn-ghost" onClick={() => void load()}>{t("tel.refresh")}</button></div>
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
      {!log ? <Loading /> : log.length === 0 ? <p className="muted small">{t("tel.logEmpty")}</p> : (
        <ul className="tel-log">
          {log.map((e) => (
            <li key={e.id} className={`tel-log-row is-${e.direction}`}>
              <span className="tel-log-icon" aria-hidden="true">{e.channel === "call" ? (e.direction === "in" ? "📞" : "☎️") : e.channel === "sms" ? "💬" : "🟢"}</span>
              <div className="tel-log-main">
                <div className="tel-log-top">
                  <strong>{t(e.direction === "in" ? "tel.from" : "tel.to", { peer: e.peer })}</strong>
                  <span className="chip">{e.channel === "call" ? t(e.kind === "approval" ? "tel.kindApproval" : "tel.kindCall") : e.channel === "sms" ? "SMS" : "WhatsApp"}</span>
                  <span className="muted small">{t(STATUS[e.status] ?? "tel.st.other")}</span>
                </div>
                {(e.summary || e.purpose) && <p className="small tel-log-text">{e.summary || e.purpose}</p>}
                <p className="muted small">
                  {relTime(e.createdAt)}{e.botId && bots[e.botId] ? ` · ${bots[e.botId].name}` : ""}{e.durationS ? ` · ${duration(e.durationS)}` : ""}{e.costCents ? ` · ≈ ${(e.costCents / 100).toFixed(2)}` : ""}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
