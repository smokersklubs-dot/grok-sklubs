import { useState, type ReactNode } from "react";
import { useT } from "../i18n";
import { CopyButton, IconButton } from "./ui";

/** Small pieces shared by the channel cards (BotChannels.tsx, TelephonyChannels.tsx). */

/* ---------- A secret input (token, password), never shown back ---------- */

export function Secret({ id, label, value, onChange, placeholder, hint }: { id: string; label: string; value: string; onChange: (v: string) => void; placeholder?: string; hint?: ReactNode }) {
  const t = useT();
  const [reveal, setReveal] = useState(false);
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>{label}</label>
      <div className="input-affix">
        <input id={id} className="input" type={reveal ? "text" : "password"} value={value} maxLength={300} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} autoComplete="off" autoCapitalize="off" spellCheck={false} data-1p-ignore="" data-lpignore="true" />
        <IconButton icon={reveal ? "eyeOff" : "eye"} size={16} label={t(reveal ? "telegram.hideToken" : "telegram.showToken")} active={reveal} onClick={() => setReveal((v) => !v)} />
      </div>
      {hint && <p className="field-hint">{hint}</p>}
    </div>
  );
}

export function State({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <div className="status-row">
      <span className={`dot-inline ${ok ? "dot-ok" : "dot-pulse"}`} />
      <span role="status">{children}</span>
    </div>
  );
}

export function LinkCode({ code, hint }: { code: string; hint: string }) {
  const t = useT();
  return (
    <div className="field">
      <span className="field-label">{t("channels.link.label")}</span>
      <div className="hook">
        <code className="truncate">{code}</code>
        <CopyButton text={code} label={t("telegram.copyCode")} />
      </div>
      <p className="field-hint">{hint}</p>
    </div>
  );
}
