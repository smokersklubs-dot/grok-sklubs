import { useEffect, useId, useState } from "react";
import { api, errText } from "../api";
import { useT, type Key } from "../i18n";
import { relTime } from "../lib/format";
import { useStore } from "../store";
import { ErrorNote, Loading } from "./ui";

/** Settings → Telephony: the log of calls and messages (GET /telephony/log, server telephony/phonestore.ts). */
interface LogEntry { id: string; botId: string | null; channel: "call" | "sms" | "whatsapp_cloud"; direction: "in" | "out"; kind: string; peer: string; line: string; purpose: string; status: string; summary: string; durationS: number; costCents: number; createdAt: number }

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
                  <span className="chip">{e.channel === "call" ? t(e.kind === "approval" ? "tel.kindApproval" : "tel.kindCall") : e.channel === "sms" ? "SMS" : "WhatsApp Business"}</span>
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
