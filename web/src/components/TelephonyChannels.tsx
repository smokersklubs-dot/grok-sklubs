import { useId, useState, type FormEvent } from "react";
import { useT, type Key } from "../i18n";
import type { BotChannels } from "../types";
import type { Act } from "./BotChannels";
import { LinkCode, Secret, State } from "./ChannelBits";
import { Icon } from "./Icon";
import { ConfirmButton, CopyButton } from "./ui";
import "./BotChannels.css";

/**
 * Bot settings → "Canaux", telephony (server telephony/twiliochannel.ts, telephony/whatsappcloud.ts, docs/TELEPHONIE.md):
 * the bot's own Twilio number for SMS and/or phone calls, and WhatsApp Business through Meta's official Cloud API —
 * shown apart from the linked-device WhatsApp card, which stays as it is. Secrets go in, never come back. The account-wide
 * rules (hours, caps, do-not-call list) and the log are in Settings → Telephony.
 */

/** An address the owner pastes in the provider's console, with a copy button. */
function Hook({ label, value }: { label: string; value: string }) {
  const t = useT();
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <div className="hook"><code className="truncate">{value}</code><CopyButton text={value} label={t("channels.copyHook", { what: label })} /></div>
    </div>
  );
}

/* ---------- SMS and calls (Twilio) ---------- */

export function TwilioCard({ view, act }: { view: BotChannels; act: Act }) {
  const t = useT();
  const uid = useId();
  const s = view.twilio;
  const [f, setF] = useState({ accountSid: "", username: "", secret: "", authToken: "", number: "" });
  const [sms, setSms] = useState(true);
  const [voice, setVoice] = useState(true);
  const [busy, setBusy] = useState(false);
  if (!s) return null;
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const connect = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    if (await act("PUT", "/channels/twilio", { ...f, username: f.username || undefined, authToken: f.authToken || undefined, sms, voice })) setF({ accountSid: "", username: "", secret: "", authToken: "", number: "" });
    setBusy(false);
  };
  return (
    <section className="channels-section channels-card" aria-labelledby={`${uid}h`}>
      <h3 className="pane-heading" id={`${uid}h`}><Icon name="phone" size={16} /> {t("channels.twilio.title")}</h3>
      {!s.connected ? (
        <>
          <p className="muted small">{t("channels.twilio.intro")}</p>
          <p className="small channels-note"><Icon name="lock" size={13} /> {t("channels.twilio.warning")}</p>
          <ol className="steps-guide">
            <li>{t("channels.twilio.step1")}</li>
            <li>{t("channels.twilio.step2")}</li>
            <li>{t("channels.twilio.step3")}</li>
          </ol>
          <form className="editor" onSubmit={connect} autoComplete="off">
            <div className="channels-grid">
              <div className="field">
                <label className="field-label" htmlFor={`${uid}a`}>Account SID</label>
                <input id={`${uid}a`} className="input" value={f.accountSid} maxLength={40} onChange={(e) => set("accountSid")(e.target.value)} placeholder="AC…" autoCapitalize="off" spellCheck={false} />
              </div>
              <div className="field">
                <label className="field-label" htmlFor={`${uid}n`}>{t("channels.twilio.number")}</label>
                <input id={`${uid}n`} className="input" type="tel" inputMode="tel" value={f.number} maxLength={24} onChange={(e) => set("number")(e.target.value)} placeholder="+33100000000" spellCheck={false} />
              </div>
            </div>
            <Secret id={`${uid}s`} label={t("channels.twilio.secret")} value={f.secret} onChange={set("secret")} hint={t("channels.twilio.secretHint")} />
            <details className="channels-details">
              <summary>{t("channels.twilio.apiKey")}</summary>
              <div className="field">
                <label className="field-label" htmlFor={`${uid}k`}>{t("channels.twilio.keySid")}</label>
                <input id={`${uid}k`} className="input" value={f.username} maxLength={40} onChange={(e) => set("username")(e.target.value)} placeholder="SK…" autoCapitalize="off" spellCheck={false} />
              </div>
              <Secret id={`${uid}t`} label="Auth Token" value={f.authToken} onChange={set("authToken")} hint={t("channels.twilio.authTokenHint")} />
            </details>
            <fieldset className="channels-uses">
              <legend className="field-label">{t("channels.twilio.uses")}</legend>
              <label className="check-row small"><input type="checkbox" checked={sms} onChange={(e) => setSms(e.target.checked)} /><span>{t("channels.twilio.useSms")}</span></label>
              <label className="check-row small"><input type="checkbox" checked={voice} onChange={(e) => setVoice(e.target.checked)} /><span>{t("channels.twilio.useVoice")}</span></label>
            </fieldset>
            <div className="row-end"><button type="submit" className="btn btn-primary btn-small" disabled={busy || !f.accountSid.trim() || !f.number.trim() || !f.secret.trim() || (!sms && !voice)}>{t(busy ? "common.connecting" : "channels.connect")}</button></div>
          </form>
        </>
      ) : (
        <>
          <State ok={s.webhooksSet && (!s.sms || s.linked)}>{t(!s.webhooksSet ? "channels.twilio.hooksToSet" : s.sms && !s.linked ? "channels.twilio.waiting" : "channels.twilio.ready")}</State>
          <p className="small muted truncate">{t("channels.twilio.account", { number: s.number ?? "", uses: [s.sms ? "SMS" : "", s.voice ? t("channels.twilio.calls") : ""].filter(Boolean).join(" · ") })}</p>
          {s.linkCode && s.sms && <LinkCode code={s.linkCode} hint={t("channels.twilio.linkHint", { number: s.number ?? "" })} />}
          {!s.webhooksSet && (
            <>
              <p className="small channels-note"><Icon name="info" size={13} /> {t("channels.twilio.hooksText")}</p>
              {(["voice", "sms", "status"] as const).map((k) => <Hook key={k} label={t(`channels.twilio.hook.${k}` as Key)} value={s.webhooks[k]} />)}
            </>
          )}
          <p className="small muted">{t("channels.twilio.rulesHint")}</p>
          {s.error && <p className="small channels-error">{t("channels.lastError", { error: s.error })}</p>}
          <div className="row-end"><ConfirmButton className="btn btn-small btn-ghost-danger" label={t("channels.disconnect")} confirmLabel={t("channels.disconnectConfirm")} busyLabel={t("telegram.disconnecting")} onConfirm={async () => { await act("DELETE", "/channels/twilio"); }} /></div>
        </>
      )}
    </section>
  );
}

/* ---------- WhatsApp Business (Meta's official Cloud API) ---------- */

export function WhatsappCloudCard({ view, act }: { view: BotChannels; act: Act }) {
  const t = useT();
  const uid = useId();
  const s = view.whatsappCloud;
  const [f, setF] = useState({ phoneNumberId: "", wabaId: "", token: "", appSecret: "", templateName: "", templateLang: "" });
  const [busy, setBusy] = useState(false);
  if (!s) return null;
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const connect = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    if (await act("PUT", "/channels/whatsapp-cloud", f)) setF({ phoneNumberId: "", wabaId: "", token: "", appSecret: "", templateName: "", templateLang: "" });
    setBusy(false);
  };
  return (
    <section className="channels-section channels-card" aria-labelledby={`${uid}h`}>
      <h3 className="pane-heading" id={`${uid}h`}><Icon name="chat" size={16} /> {t("channels.wacloud.title")}</h3>
      {!s.connected ? (
        <>
          <p className="muted small">{t("channels.wacloud.intro")}</p>
          <p className="small channels-note"><Icon name="lock" size={13} /> {t("channels.wacloud.warning")}</p>
          <ol className="steps-guide">
            <li>{t("channels.wacloud.step1")}</li>
            <li>{t("channels.wacloud.step2")}</li>
            <li>{t("channels.wacloud.step3")}</li>
          </ol>
          <form className="editor" onSubmit={connect} autoComplete="off">
            <div className="channels-grid">
              <div className="field">
                <label className="field-label" htmlFor={`${uid}p`}>Phone number ID</label>
                <input id={`${uid}p`} className="input" inputMode="numeric" value={f.phoneNumberId} maxLength={24} onChange={(e) => set("phoneNumberId")(e.target.value)} spellCheck={false} />
              </div>
              <div className="field">
                <label className="field-label" htmlFor={`${uid}w`}>{t("channels.wacloud.waba")}</label>
                <input id={`${uid}w`} className="input" inputMode="numeric" value={f.wabaId} maxLength={24} onChange={(e) => set("wabaId")(e.target.value)} spellCheck={false} />
              </div>
            </div>
            <Secret id={`${uid}t`} label={t("channels.wacloud.token")} value={f.token} onChange={set("token")} placeholder="EAA…" hint={t("channels.wacloud.tokenHint")} />
            <Secret id={`${uid}s`} label={t("channels.wacloud.secret")} value={f.appSecret} onChange={set("appSecret")} hint={t("channels.wacloud.secretHint")} />
            <div className="channels-grid">
              <div className="field">
                <label className="field-label" htmlFor={`${uid}m`}>{t("channels.wacloud.template")}</label>
                <input id={`${uid}m`} className="input" value={f.templateName} maxLength={80} onChange={(e) => set("templateName")(e.target.value)} placeholder="sklubot_notification" autoCapitalize="off" spellCheck={false} />
              </div>
              <div className="field">
                <label className="field-label" htmlFor={`${uid}l`}>{t("channels.wacloud.templateLang")}</label>
                <input id={`${uid}l`} className="input channels-port" value={f.templateLang} maxLength={8} onChange={(e) => set("templateLang")(e.target.value)} placeholder="fr" autoCapitalize="off" spellCheck={false} />
              </div>
            </div>
            <p className="field-hint">{t("channels.wacloud.templateHint")}</p>
            <div className="row-end"><button type="submit" className="btn btn-primary btn-small" disabled={busy || !f.phoneNumberId.trim() || !f.token.trim() || !f.appSecret.trim()}>{t(busy ? "common.connecting" : "channels.connect")}</button></div>
          </form>
        </>
      ) : (
        <>
          <State ok={s.verified && s.linked}>{t(!s.verified ? "channels.wacloud.toVerify" : !s.linked ? "channels.wacloud.waiting" : "channels.wacloud.linked")}</State>
          <p className="small muted truncate">{t("channels.wacloud.account", { number: s.displayNumber ?? s.phoneNumberId ?? "" })}</p>
          {!s.verified && <p className="small channels-note"><Icon name="info" size={13} /> {t("channels.wacloud.hookText")}</p>}
          {s.callbackUrl && <Hook label="Callback URL" value={s.callbackUrl} />}
          {s.verifyToken && <Hook label="Verify token" value={s.verifyToken} />}
          {s.linkCode && <LinkCode code={s.linkCode} hint={t("channels.wacloud.linkHint", { number: s.displayNumber ?? "" })} />}
          <p className="small muted">{t(s.templateName ? "channels.wacloud.templateSet" : "channels.wacloud.noTemplate", { name: s.templateName, lang: s.templateLang })}</p>
          {s.error && <p className="small channels-error">{t("channels.lastError", { error: s.error })}</p>}
          <div className="row-end"><ConfirmButton className="btn btn-small btn-ghost-danger" label={t("channels.disconnect")} confirmLabel={t("channels.disconnectConfirm")} busyLabel={t("telegram.disconnecting")} onConfirm={async () => { await act("DELETE", "/channels/whatsapp-cloud"); }} /></div>
        </>
      )}
    </section>
  );
}
