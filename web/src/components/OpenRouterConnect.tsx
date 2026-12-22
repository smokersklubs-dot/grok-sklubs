/**
 * « Se connecter avec OpenRouter » (server openrouteroauth.ts, freemodels.ts): one click opens OpenRouter's own page in a
 * new window; the person signs in there (Sklubot never sees the password) and OpenRouter hands the server a key for
 * their own account — sealed on the server, never sent to this page. Then their bots use their own free requests, and
 * their own credit for paid models if they buy some. Without it, a free account uses its share of the service's free
 * models (shared and limited, not guaranteed forever).
 */
import { useEffect, useRef, useState } from "react";
import { api, errText } from "../api";
import { useT } from "../i18n";
import { FreeServiceAccept } from "./FreeService";
import { Icon } from "./Icon";
import { ErrorNote } from "./ui";
import "../styles/openrouterconnect.css";

interface Status {
  connected: boolean; viaSignIn: boolean;
  own: { freeRequests: { used: number; limit: number; remaining: number } | null; creditUsd: number | null; refused?: boolean } | null;
  shared: { eligible: boolean; available: boolean; accepted: boolean; usedToday: number; cap: number; poolRemaining: number | null };
  links: { credits: string; keys: string; privacy: string };
}

/** Listens for the sign-in window's answer (BroadcastChannel, or postMessage to its opener). */
function onSignedIn(fn: (ok: boolean) => void): () => void {
  let ch: BroadcastChannel | null = null;
  try { ch = new BroadcastChannel("sklubot-openrouter"); ch.onmessage = (e) => fn(!!e.data?.ok); } catch { /* old browser: the message below */ }
  const msg = (e: MessageEvent) => { if (e.origin === window.location.origin && e.data?.type === "sklubot-openrouter") fn(!!e.data.ok); };
  window.addEventListener("message", msg);
  return () => { ch?.close(); window.removeEventListener("message", msg); };
}

/** The button alone (also under the « part gratuite » card in the chat). */
export function OpenRouterSignInButton({ small = false, primary = true, onDone }: { small?: boolean; primary?: boolean; onDone?: () => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const popup = useRef<Window | null>(null);
  const attempt = useRef(0);
  useEffect(() => onSignedIn((ok) => { attempt.current++; popup.current = null; setBusy(false); if (ok) onDone?.(); }), [onDone]);
  useEffect(() => () => { attempt.current++; }, []);
  useEffect(() => {
    if (!busy) return;
    const timer = window.setInterval(() => {
      if (popup.current?.closed) { attempt.current++; popup.current = null; setBusy(false); }
    }, 500);
    return () => window.clearInterval(timer);
  }, [busy]);
  const start = async () => {
    if (busy) return;
    const request = ++attempt.current;
    setBusy(true); setError(null);
    // The window opens at once (a popup opened after an await is blocked), then goes to OpenRouter's page.
    const w = window.open("about:blank", "sklubot-openrouter", "popup,width=520,height=760");
    popup.current = w;
    try {
      const r = await api<{ url: string }>("POST", "/openrouter/oauth/start", {});
      if (request !== attempt.current) return;
      // A deliberately closed popup is a cancellation, not permission to navigate away from Sklubot.
      if (w) { if (!w.closed) w.location.href = r.url; else { popup.current = null; setBusy(false); } }
      else window.location.assign(r.url);
    } catch (e) {
      if (request !== attempt.current) return;
      w?.close(); popup.current = null; setError(errText(e)); setBusy(false);
    }
  };
  return (
    <>
      <button type="button" className={`btn ${primary ? "btn-primary" : ""} ${small ? "btn-small notice-action" : ""} orc-signin`} disabled={busy} onClick={() => void start()}>
        <Icon name="key" size={small ? 13 : 15} /> {busy ? t("orFree.waiting") : t("orFree.signIn")}
      </button>
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
    </>
  );
}

/** Settings → Models, onboarding, « Mes comptes IA »: the sign-in, or what the connected account has left; disconnect. */
export function OpenRouterFreePanel({ onChanged, onUseShared }: { onChanged?: () => void; onUseShared?: () => void }) {
  const t = useT();
  const [st, setSt] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [revoke, setRevoke] = useState<string | null>(null);
  const load = () => api<Status>("GET", "/openrouter/status").then(setSt, (e) => setError(errText(e)));
  useEffect(() => { void load(); }, []);
  const done = () => { setRevoke(null); void load(); onChanged?.(); };
  const disconnect = async () => {
    try { const r = await api<{ revokeUrl: string }>("DELETE", "/openrouter"); setRevoke(r.revokeUrl); setAsking(false); void load(); onChanged?.(); }
    catch (e) { setError(errText(e)); }
  };
  if (!st) return error ? <ErrorNote>{error}</ErrorNote> : null;
  const f = st.own?.freeRequests;
  return (
    <section className="orc" aria-label={t("orFree.title")}>
      {st.connected ? (
        <>
          <p className="orc-ok" role="status"><Icon name="check" size={14} /> {t(st.viaSignIn ? "orFree.connected" : "orFree.connectedKey")}</p>
          <ul className="orc-facts">
            <li>{f ? t("orFree.ownFree", { left: f.remaining, limit: f.limit }) : t("orFree.ownFreeUnknown")}</li>
            {st.own?.creditUsd !== null && st.own?.creditUsd !== undefined && <li>{t("orFree.credit", { usd: st.own.creditUsd.toFixed(2) })}</li>}
            {st.own?.refused && <li className="orc-bad">{t("orFree.refused")}</li>}
          </ul>
          <div className="orc-actions">
            <a className="btn btn-small btn-primary" href={st.links.credits} target="_blank" rel="noopener noreferrer"><Icon name="bolt" size={13} /> {t("orFree.buy")} <Icon name="external" size={12} /></a>
            {!asking && <button type="button" className="btn btn-small btn-ghost" onClick={() => setAsking(true)}>{t("orFree.disconnect")}</button>}
          </div>
          {asking && (
            <div className="orc-confirm" role="alertdialog" aria-label={t("orFree.disconnect")}>
              <p className="small">{t("orFree.disconnectWhat")}</p>
              <div className="orc-actions">
                <button type="button" className="btn btn-small btn-danger" onClick={() => void disconnect()}>{t("orFree.disconnectYes")}</button>
                <button type="button" className="btn btn-small btn-ghost" onClick={() => setAsking(false)}>{t("orFree.cancel")}</button>
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="orc-actions">
            {st.shared.available && st.shared.accepted && onUseShared && <button type="button" className="btn btn-primary" onClick={onUseShared}>{t("orFree.startWithoutKey")}</button>}
            <OpenRouterSignInButton onDone={done} primary={!(st.shared.available && st.shared.accepted && onUseShared)} />
          </div>
          <p className="muted small">{t("orFree.why")}</p>
          {/* The service's free models need the account's agreement first (in Settings → Models: the switch above). */}
          {st.shared.available && !st.shared.accepted && onUseShared && <FreeServiceAccept names={["OpenRouter"]} onDone={onUseShared} />}
          {st.shared.eligible && st.shared.accepted && (
            <p className={`small orc-share ${st.shared.available ? "" : "is-out"}`}>
              <Icon name="info" size={13} /> {st.shared.available ? t("orFree.share", { used: st.shared.usedToday, cap: st.shared.cap }) : t("orFree.shareOut")}
            </p>
          )}
          {revoke && <p className="small orc-revoke">{t("orFree.revoke")} <a href={revoke} target="_blank" rel="noopener noreferrer">openrouter.ai <Icon name="external" size={12} /></a></p>}
        </>
      )}
      <p className="muted small orc-honest">{t("orFree.honest")}</p>
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
    </section>
  );
}
