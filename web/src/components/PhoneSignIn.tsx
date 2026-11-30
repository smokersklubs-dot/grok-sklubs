/**
 * Settings → Security: « Connecter mon téléphone » (a QR code the Sklubot app scans: a one-time code valid 2 minutes,
 * never the password) with the phones signed in that way (sign one out), and « Code par e-mail » — a floor second factor
 * next to the two-factor app and passkeys. Server: server/src/qrsignin.ts, server/src/flooremail.ts.
 */
import { useEffect, useState } from "react";
import { api, errText } from "../api";
import { useT } from "../i18n";
import { relTime } from "../lib/format";
import { Icon } from "./Icon";
import { ConfirmButton, ErrorNote, Toggle } from "./ui";
import "./Passkeys.css";

interface QrDevice { id: string; at: number; family: string; active: boolean; current: boolean }
interface QrCode { code: string; link: string; svg: string; server: string; expiresAt: number }

export function PhoneQrSignIn() {
  const t = useT();
  const [qr, setQr] = useState<QrCode | null>(null);
  const [devices, setDevices] = useState<QrDevice[]>([]);
  const [left, setLeft] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const load = () => void api<{ devices: QrDevice[] }>("GET", "/account/qr-sign-in").then((r) => setDevices(Array.isArray(r?.devices) ? r.devices : []), () => undefined);
  useEffect(load, []);
  useEffect(() => {
    if (!qr) return;
    const tick = () => { const s = Math.max(0, Math.round((qr.expiresAt - Date.now()) / 1000)); setLeft(s); if (s === 0) { setQr(null); load(); } };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [qr]);
  const show = async () => {
    setError(null);
    try { setQr(await api<QrCode>("POST", "/account/qr-sign-in")); } catch (e) { setError(errText(e)); }
  };
  const signOut = async (id: string) => {
    setError(null);
    try { const r = await api<{ devices: QrDevice[] }>("DELETE", `/account/qr-sign-ins/${encodeURIComponent(id)}`); setDevices(Array.isArray(r?.devices) ? r.devices : []); } catch (e) { setError(errText(e)); }
  };
  return (
    <div className="pk-block qr-signin">
      <h4 className="pk-heading"><Icon name="smartphone" size={15} /> {t("qr.heading")}</h4>
      <p className="muted small">{t("qr.hint")}</p>
      {qr ? (
        <div className="qr-box">
          <img className="qr-image" src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(qr.svg)}`} alt={t("qr.alt")} width={200} height={200} />
          <div className="qr-side">
            <p className="small" role="status">{t("qr.expires", { s: String(left) })}</p>
            <p className="muted small">{t("qr.server", { server: qr.server })}</p>
            <button type="button" className="btn btn-small" onClick={() => { setQr(null); load(); }}>{t("qr.done")}</button>
          </div>
        </div>
      ) : (
        <button type="button" className="btn btn-small btn-primary" onClick={() => void show()}><Icon name="smartphone" size={14} /> {t("qr.show")}</button>
      )}
      {devices.length > 0 && (
        <ul className="list pk-list">
          {devices.map((d) => (
            <li key={d.id} className="list-row is-card pk-row">
              <Icon name="smartphone" size={18} />
              <div className="list-row-text">
                <span className="list-row-title"><span className="truncate">{d.family}</span>
                  <span className={`chip ${d.current ? "state-working" : ""}`}>{t(d.current ? "newdev.current" : d.active ? "newdev.active" : "newdev.ended")}</span>
                </span>
                <span className="list-row-sub">{relTime(d.at)} · {t("qr.via")}</span>
              </div>
              {d.active && !d.current && <ConfirmButton className="btn btn-small btn-danger" label={t("qr.signOut")} confirmLabel={t("qr.signOutConfirm")} onConfirm={() => signOut(d.id)} />}
            </li>
          ))}
        </ul>
      )}
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
    </div>
  );
}

interface FloorEmail { chosen: boolean; on: boolean; mail: boolean; confirmed: boolean }
let floorEmailOnce: Promise<FloorEmail | null> | null = null;
export const loadFloorEmail = () => (floorEmailOnce ??= api<FloorEmail>("GET", "/security/floor-email").catch(() => null));

/** The « Code par e-mail » switch. `onChange(on)`: whether it now counts as a factor. */
export function FloorEmailSetting({ onChange }: { onChange?: (on: boolean) => void }) {
  const t = useT();
  const [v, setV] = useState<FloorEmail | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { void loadFloorEmail().then((r) => { const ok = r && typeof r.chosen === "boolean" ? r : null; setV(ok); if (ok) onChange?.(ok.on); }); }, []);
  if (!v) return null;
  const save = async (on: boolean) => {
    setError(null);
    try { const r = await api<FloorEmail>("PUT", "/security/floor-email", { on }); floorEmailOnce = Promise.resolve(r); setV(r); onChange?.(r.on); } catch (e) { setError(errText(e)); }
  };
  return (
    <div className="action-row">
      <div><p className="action-title">{t("floorEmail.title")}</p><p className="muted small">{t(!v.mail ? "floorEmail.noMail" : !v.confirmed ? "floorEmail.confirm" : "floorEmail.hint")}</p>
        <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote></div>
      <Toggle checked={v.chosen} disabled={!v.chosen && (!v.mail || !v.confirmed)} label={t("floorEmail.title")} onChange={(next) => void save(next)} />
    </div>
  );
}

/** On a floor card: « M'envoyer un code par e-mail »; the code typed then goes as "em:123456". */
export function FloorEmailButton({ purpose, onCode }: { purpose: string; onCode: (sent: boolean) => void }) {
  const t = useT();
  const [on, setOn] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { void loadFloorEmail().then((r) => setOn(!!r?.on)); }, []);
  if (!on) return null;
  const send = async () => {
    setError(null);
    try { await api("POST", "/security/floor-email/send", { purpose }); setSent(true); onCode(true); } catch (e) { setError(errText(e)); }
  };
  return (
    <div className="floor-passkey">
      <button type="button" className="btn btn-small" onClick={() => void send()}><Icon name="mail" size={14} /> {t(sent ? "floorEmail.resend" : "floorEmail.send")}</button>
      {sent && <span className="muted small" role="status">{t("floorEmail.sent")}</span>}
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
    </div>
  );
}
