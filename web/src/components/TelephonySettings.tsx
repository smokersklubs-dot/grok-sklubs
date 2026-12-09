import { useEffect, useId, useState } from "react";
import { api, enc, errText } from "../api";
import { useT, type Key } from "../i18n";
import { useStore } from "../store";
import { ConfirmButton, CopyButton, ErrorNote, Loading } from "./ui";
import { CallLog, WhatsAppSettings, type WhatsAppView } from "./TelephonyWhatsApp";
import "./TelephonySettings.css";

/**
 * Settings → Telephony (server telephony/routes.ts, docs/TELEPHONIE.md): the owner's Twilio account (secrets kept
 * sealed on the server, never shown again), the numbers given to bots, the rules for calls and SMS (hours, caps, spend
 * cap, recording, do-not-call list), WhatsApp through Meta's official Cloud API, and the calls and messages log.
 */
interface Rules {
  ownerNumber: string; ownerNumberShown: string; timezone: string; days: number[]; start: string; end: string;
  maxCallsPerDay: number; maxSmsPerDay: number; maxCallMinutes: number; monthlyCapCents: number; costPerMinuteCents: number; costPerSmsCents: number;
  recording: "off" | "announce"; inbound: "assistant" | "message"; transfer: boolean; approvalCalls: boolean; approvalCallDelayMin: number; ownerSmsCommands: boolean;
}
interface PhoneNumber { id: string; botId: string | null; number: string; providerSid: string; voice: boolean; sms: boolean }
export interface TelView {
  twilio: { connected: boolean; accountSid: string; username: string; hasSecret: boolean; hasAuthToken: boolean; fromReminder: boolean };
  numbers: PhoneNumber[]; rules: Rules; dnc: { number: string; note: string; createdAt: number }[]; whatsapp: WhatsAppView;
  webhooks: { voice: string; sms: string; status: string };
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
        <TwilioAccount v={v} act={act} />
        {v.twilio.connected && <Numbers v={v} act={act} onError={setError} />}
        <RulesForm v={v} act={act} />
        <DoNotCall v={v} act={act} />
        <WhatsAppSettings view={v.whatsapp} act={act} />
        <CallLog />
      </>}
    </div>
  );
}

type Act = (method: "PUT" | "POST" | "DELETE", url: string, body?: unknown) => Promise<boolean>;

function TwilioAccount({ v, act }: { v: TelView; act: Act }) {
  const t = useT();
  const id = useId();
  const [f, setF] = useState({ accountSid: v.twilio.accountSid, username: v.twilio.username === v.twilio.accountSid ? "" : v.twilio.username, secret: "", authToken: "" });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const save = async () => { setBusy(true); if (await act("PUT", "/telephony/twilio", { ...f, secret: f.secret || undefined, authToken: f.authToken || undefined })) setF((x) => ({ ...x, secret: "", authToken: "" })); setBusy(false); };
  return (
    <section className="tel-block" aria-labelledby={`${id}-tw`}>
      <h3 id={`${id}-tw`}>{t("tel.twilio")}</h3>
      <p className="muted small">{t(v.twilio.connected ? (v.twilio.fromReminder ? "tel.twilioFromReminder" : "tel.twilioConnected") : "tel.twilioText")}</p>
      <form className="tel-form" autoComplete="off" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <label className="field"><span className="field-label">Account SID</span>
          <input className="input" spellCheck={false} placeholder="AC…" value={f.accountSid} onChange={set("accountSid")} />
        </label>
        <label className="field"><span className="field-label">{t("tel.keySid")}</span>
          <input className="input" spellCheck={false} placeholder="SK…" value={f.username} onChange={set("username")} />
          <span className="field-hint">{t("tel.keySidHint")}</span>
        </label>
        <label className="field"><span className="field-label">{t("tel.secret")}</span>
          <input className="input" type="password" spellCheck={false} placeholder={v.twilio.hasSecret ? t("remind.secretSaved") : ""} value={f.secret} onChange={set("secret")} data-1p-ignore="" data-lpignore="true" />
        </label>
        {f.username.startsWith("SK") && (
          <label className="field"><span className="field-label">Auth Token</span>
            <input className="input" type="password" spellCheck={false} placeholder={v.twilio.hasAuthToken ? t("remind.secretSaved") : ""} value={f.authToken} onChange={set("authToken")} data-1p-ignore="" data-lpignore="true" />
            <span className="field-hint">{t("tel.authTokenHint")}</span>
          </label>
        )}
        <div className="tel-actions">
          <button type="submit" className="btn btn-primary btn-small" disabled={busy}>{busy ? t("common.saving") : t("common.save")}</button>
          {v.twilio.connected && !v.twilio.fromReminder && <ConfirmButton className="btn btn-small btn-ghost" label={t("tel.disconnect")} onConfirm={async () => { await act("DELETE", "/telephony/twilio"); }} />}
        </div>
      </form>
    </section>
  );
}

function Numbers({ v, act, onError }: { v: TelView; act: Act; onError: (e: string) => void }) {
  const t = useT();
  const id = useId();
  const bots = useStore((s) => s.bots);
  const own = Object.values(bots).filter((b) => b.kind === "agent" && !b.access).sort((a, b) => a.name.localeCompare(b.name));
  const [twilio, setTwilio] = useState<{ sid: string; number: string; name: string; voice: boolean; sms: boolean }[] | null>(null);
  const [manual, setManual] = useState("");
  const [country, setCountry] = useState("FR");
  const [offers, setOffers] = useState<{ number: string; locality: string }[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const load = async () => { try { setTwilio((await api<{ numbers: NonNullable<typeof twilio> }>("GET", "/telephony/twilio/numbers")).numbers); } catch (e) { onError(errText(e)); } };
  const search = async () => { try { setOffers((await api<{ numbers: NonNullable<typeof offers> }>("GET", `/telephony/twilio/available?country=${enc(country)}`)).numbers); } catch (e) { onError(errText(e)); } };
  const hooks = async (n: PhoneNumber) => { setNote(null); try { await api("POST", `/telephony/numbers/${enc(n.id)}/webhooks`); setNote(t("tel.webhooksSet", { number: n.number })); } catch (e) { onError(errText(e)); } };
  const listed = new Set(v.numbers.map((n) => n.number));
  return (
    <section className="tel-block" aria-labelledby={`${id}-nums`}>
      <h3 id={`${id}-nums`}>{t("tel.numbers")}</h3>
      <p className="muted small">{t("tel.numbersText")}</p>
      {v.numbers.length === 0 ? <p className="muted small">{t("tel.noNumber")}</p> : (
        <ul className="tel-list">
          {v.numbers.map((n) => (
            <li key={n.id} className="tel-row">
              <span className="tel-number">{n.number}</span>
              <span className="tel-chips">{n.voice && <span className="chip">{t("tel.voice")}</span>}{n.sms && <span className="chip">SMS</span>}</span>
              <label className="tel-bot"><span className="sr-only">{t("tel.botFor", { number: n.number })}</span>
                <select className="input" value={n.botId ?? ""} onChange={(e) => void act("PUT", `/telephony/numbers/${enc(n.id)}`, { botId: e.target.value || null })}>
                  <option value="">{t("tel.noBot")}</option>
                  {own.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </label>
              <span className="tel-actions">
                {n.providerSid && <button type="button" className="btn btn-small" onClick={() => void hooks(n)}>{t("tel.setWebhooks")}</button>}
                <ConfirmButton className="btn btn-small btn-ghost" label={t("tel.removeNumber")} onConfirm={async () => { await act("DELETE", `/telephony/numbers/${enc(n.id)}`); }} />
              </span>
            </li>
          ))}
        </ul>
      )}
      {note && <p className="provider-check is-ok" role="status">{note}</p>}
      <div className="tel-actions">
        <button type="button" className="btn btn-small" onClick={() => void load()}>{t("tel.loadNumbers")}</button>
      </div>
      {twilio && (twilio.length === 0 ? <p className="muted small">{t("tel.noTwilioNumber")}</p> : (
        <ul className="tel-list">
          {twilio.map((n) => (
            <li key={n.sid} className="tel-row">
              <span className="tel-number">{n.number}</span><span className="muted small">{n.name}</span>
              {listed.has(n.number) ? <span className="chip">{t("tel.inList")}</span>
                : <button type="button" className="btn btn-small" onClick={() => void act("POST", "/telephony/numbers", { number: n.number, sid: n.sid, voice: n.voice, sms: n.sms })}>{t("tel.addNumber")}</button>}
            </li>
          ))}
        </ul>
      ))}
      <form className="tel-inline" onSubmit={(e) => { e.preventDefault(); void act("POST", "/telephony/numbers", { number: manual }).then((ok) => ok && setManual("")); }}>
        <label className="field"><span className="field-label">{t("tel.manual")}</span>
          <input className="input" type="tel" inputMode="tel" placeholder="+33100000000" value={manual} onChange={(e) => setManual(e.target.value)} />
        </label>
        <button type="submit" className="btn btn-small" disabled={!manual.trim()}>{t("tel.addNumber")}</button>
      </form>
      <details className="tel-buy">
        <summary>{t("tel.buy")}</summary>
        <p className="muted small">{t("tel.buyText")}</p>
        <form className="tel-inline" onSubmit={(e) => { e.preventDefault(); void search(); }}>
          <label className="field"><span className="field-label">{t("tel.country")}</span>
            <input className="input tel-short" maxLength={2} value={country} onChange={(e) => setCountry(e.target.value.toUpperCase())} />
          </label>
          <button type="submit" className="btn btn-small">{t("tel.search")}</button>
        </form>
        {offers && (offers.length === 0 ? <p className="muted small">{t("tel.noOffer")}</p> : (
          <ul className="tel-list">
            {offers.map((o) => (
              <li key={o.number} className="tel-row">
                <span className="tel-number">{o.number}</span><span className="muted small">{o.locality}</span>
                <ConfirmButton className="btn btn-small" label={t("tel.buyOne")} confirmLabel={t("tel.buyConfirm")} onConfirm={async () => { if (await act("POST", "/telephony/twilio/buy", { number: o.number, confirm: true })) setOffers(null); }} />
              </li>
            ))}
          </ul>
        ))}
      </details>
      <div className="tel-hooks">
        <p className="muted small">{t("tel.webhooksText")}</p>
        {(["voice", "sms", "status"] as const).map((k) => (
          <div key={k} className="tel-hook"><span className="field-label">{t(`tel.hook.${k}` as Key)}</span><code>{v.webhooks[k]}</code><CopyButton text={v.webhooks[k]} /></div>
        ))}
      </div>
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
  const save = async () => { setSaved(false); const { ownerNumberShown: _s, ...rest } = r; if (await act("PUT", "/telephony/rules", rest)) setSaved(true); };
  return (
    <section className="tel-block" aria-labelledby={`${id}-rules`}>
      <h3 id={`${id}-rules`}>{t("tel.rules")}</h3>
      <p className="muted small">{t("tel.rulesText")}</p>
      <form className="tel-form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <label className="field"><span className="field-label">{t("tel.ownerNumber")}</span>
          <input className="input" type="tel" inputMode="tel" placeholder={v.rules.ownerNumberShown || "+33612345678"} value={r.ownerNumber} onChange={(e) => setR((x) => ({ ...x, ownerNumber: e.target.value }))} />
          <span className="field-hint">{t("tel.ownerNumberHint")}</span>
        </label>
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
