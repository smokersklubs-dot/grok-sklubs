/**
 * Social Studio — the networks and the accounts. SO01/SO02: a network the server has a shared app for connects in ONE
 * click through the network's own sign-in page; the technical facts and the « own developer app » option are folded
 * away under « Avancé ». Networks that use a token, an app password or a webhook show only their few fields.
 * A network with no app at all says « pas encore activé ». Connected accounts show their handle, scopes and state, and can be disconnected
 * (future posts on that account are cancelled; the token is revoked at the network where its API allows it).
 */
import { useEffect, useRef, useState } from "react";
import { useStore } from "../../store";
import { connectionCard, connectAccount } from "./connectionCard";
import { errText } from "../../api";
import { useSocialApi } from "./socialApi";
import { useT, type Key } from "../../i18n";
import { Icon } from "../Icon";
import { NetworkLogo } from "./SocialBits";
import { GUIDE_URL, type Account, type NetworkInfo, type Overview } from "./socialApi";

function Setup({ n, overview, onDone }: { n: NetworkInfo; overview: Overview; onDone: (notice: string) => void }) {
  const t = useT();
  const api=useSocialApi();
  const owner=useStore(s=>s.user?.id);
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const saveKeys = async () => {
    setBusy(true); setError("");
    try { await api("PUT", `/social/apps/${n.id}`, keys); setKeys({}); if (useStore.getState().user?.id === owner) onDone(t("social.notice.appSaved")); } catch { setError(t("api.generic")); } finally { setBusy(false); }
  };
  const connect = async () => {
    setBusy(true); setError("");
    try {
      const r = await connectAccount(n, overview.remoteEnabled, owner, () => useStore.getState().user?.id, api, fields, url => window.location.assign(url));
      if (r.kind === "connected") { setFields({}); onDone(t("social.notice.connected", { n: r.count })); }
    } catch { setError(t("api.generic")); } finally { setBusy(false); }
  };
  const anchor = n.id.replace(/_/g, "-");
  const oauth = n.auth === "oauth2";
  const facts = (
      <dl className="sx-setup-facts">
        <dt>{t("social.setup.api")}</dt><dd>{n.api.version} · <a href={n.api.docs[0]} target="_blank" rel="noopener noreferrer">{t("social.setup.docs")}</a></dd>
        {n.scopes.length > 0 && <><dt>{t("social.setup.scopes")}</dt><dd className="sx-scopes">{n.scopes.map((s) => <code key={s}>{s}</code>)}{n.pkce && <span className="status-chip is-info">PKCE</span>}</dd></>}
        <dt>{t("social.setup.rate")}</dt><dd>{t("social.setup.rateValue", { n: n.rate.perDay })}</dd>
        {oauth && <><dt>{t("social.setup.redirect")}</dt><dd><code className="sx-copy">{overview.redirectUri}</code></dd></>}
      </dl>
  );
  const ownApp = n.appFields.length > 0 && (
        <form className="sx-setup-form" onSubmit={(e) => { e.preventDefault(); void saveKeys(); }}>
          <p className="sx-setup-step">{t("social.setup.step1")}</p>
          {n.appFields.map((f) => (
            <label key={f.key} className="sx-field"><span>{t(`social.field.${f.key}` as Key)}{f.required ? " *" : ""}</span>
              <input className="input" type={f.secret ? "password" : "text"} autoComplete="off" placeholder={n.appKeys[f.key] || f.placeholder} value={keys[f.key] ?? ""} onChange={(e) => setKeys((k) => ({ ...k, [f.key]: e.target.value }))} /></label>
          ))}
          <button type="submit" className="btn btn-small" disabled={busy}>{t("social.setup.saveKeys")}</button>
        </form>
  );
  return (
    <div className="sx-setup">
      {oauth && (n.appConfigured ? (
        <div className="sx-oneclick">
          <p className="muted small">{t("social.connect.oneClick", { network: n.label })}</p>
        </div>
      ) : <p className="sx-warn"><Icon name="clock" size={14} />{t("social.connect.notEnabled")}</p>)}
      {!oauth && <p className="sx-setup-what">{t(`social.net.${n.id}` as Key)}</p>}
      {n.note && <p className="sx-warn"><Icon name="alert" size={14} />{t(`social.note.${n.note}` as Key)}</p>}
      {n.connectFields.length > 0 && (
        <form className="sx-setup-form" onSubmit={(e) => { e.preventDefault(); void connect(); }}>
          {n.connectFields.map((f) => f.key === "fromBot" ? (
            <label key={f.key} className="sx-field"><span>{t("social.field.fromBot")}</span>
              <select className="input" value={fields.fromBot ?? ""} onChange={(e) => setFields((x) => ({ ...x, fromBot: e.target.value }))}>
                <option value="">{overview.telegramBots.length ? "—" : t("social.field.noTelegramBot")}</option>
                {overview.telegramBots.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select></label>
          ) : (
            <label key={f.key} className="sx-field"><span>{t(`social.field.${f.key}` as Key)}{f.required ? " *" : ""}</span>
              {f.kind === "textarea" ? <textarea className="input" rows={2} required={f.required} placeholder={f.placeholder} value={fields[f.key] ?? ""} onChange={(e) => setFields((x) => ({ ...x, [f.key]: e.target.value }))} />
                : <input className="input" type={f.secret ? "password" : f.kind === "url" ? "url" : "text"} required={f.required} autoComplete="off" placeholder={f.placeholder} value={fields[f.key] ?? ""} onChange={(e) => setFields((x) => ({ ...x, [f.key]: e.target.value }))} />}
            </label>
          ))}
          <button type="submit" className="btn btn-small btn-primary" disabled={busy || !n.appConfigured}><Icon name="plug" size={14} />{t("social.account.connect")}</button>
        </form>
      )}
      {error && <p className="sx-error" role="alert">{error}</p>}
      <details className="sx-advanced">
        <summary>{t(oauth ? "social.connect.advanced" : "social.connect.details")}</summary>
        {oauth && <p className="sx-setup-what">{t(`social.net.${n.id}` as Key)}</p>}
        {facts}
        {ownApp}
        <a className="sx-guide" href={`${GUIDE_URL}#${anchor}`} target="_blank" rel="noopener noreferrer"><Icon name="book" size={14} />{t("social.setup.guide")}</a>
      </details>
    </div>
  );
}

export function SocialAccounts({ overview, onChanged }: { overview: Overview; onChanged: (notice: string) => void }) {
  const t = useT();
  const api=useSocialApi();
  const owner=useStore(s=>s.user?.id);
  const [open, setOpen] = useState<string>("");
  const [error, setError] = useState("");
  const [connecting, setConnecting] = useState(false);
  const connectInFlight = useRef(false);
  useEffect(() => {
    const restored = (event: PageTransitionEvent) => { if (event.persisted) { connectInFlight.current = false; setConnecting(false); } };
    window.addEventListener("pageshow", restored);
    return () => window.removeEventListener("pageshow", restored);
  }, []);
  const connectOAuth = async (n: NetworkInfo) => {
    if (connectInFlight.current || !connectionCard(n, overview).directOAuth) return;
    connectInFlight.current = true;
    setConnecting(true); setError("");
    let redirected = false;
    try {
      const result = await connectAccount(n, overview.remoteEnabled, owner, () => useStore.getState().user?.id, api, {}, url => window.location.assign(url));
      redirected = result.kind === "redirect";
    } catch { setError(t("api.generic")); }
    finally { if (!redirected) { connectInFlight.current = false; setConnecting(false); } }
  };
  const disconnect = async (a: Account) => {
    if(!overview.remoteEnabled)return;
    if (!window.confirm(t("social.confirm.disconnect", { handle: a.handle }))) return;
    try { const r = await api<{ cancelled: number }>("DELETE", `/social/accounts/${a.id}`); onChanged(t("social.notice.disconnected", { n: r.cancelled })); } catch (e) { setError(errText(e)); }
  };
  return (
    <section className="home-section" aria-labelledby="sx-acc-title">
      <div className="home-section-head"><h2 id="sx-acc-title"><Icon name="plug" size={18} />{t("social.accounts.title")}</h2></div>
      <p className="dest-note"><Icon name="lock" size={14} />{t("social.accounts.rule")}</p>
      {error && <p className="sx-error" role="alert">{error}</p>}
      <ul className="sx-net-grid">
        {overview.networks.map((n) => {
          const { accounts: accts, active, needsReauth, ready, directOAuth } = connectionCard(n, overview);
          return (
            <li key={n.id} className={`sx-net${overview.remoteEnabled && active && !needsReauth ? " is-connected" : ""}${open === n.id ? " is-open" : ""}`}>
              <div className="sx-net-head">
                <NetworkLogo id={n.id} size={36} />
                <div className="sx-net-name"><strong>{n.label}</strong>
                  <small>{!overview.remoteEnabled ? t("social.accounts.notEnabled") : active ? t("social.accounts.count", { n: active }) : needsReauth ? t("social.account.reauth") : ready ? t("social.accounts.ready") : t("social.accounts.notEnabled")}</small></div>
                <span className={`status-chip ${!overview.remoteEnabled || needsReauth ? "is-warn" : active ? "is-ok" : ready ? "is-info" : "is-warn"}`}>
                  {!overview.remoteEnabled ? t("social.accounts.notEnabled") : needsReauth ? t("social.account.reauth") : active ? t("social.accounts.connected") : ready ? t("social.accounts.notConnected") : t("social.accounts.notEnabled")}
                </span>
              </div>
              {accts.map((a) => (
                <div key={a.id} className="sx-acct">
                  <span className="sx-acct-handle">{a.handle}</span>
                  {a.status !== "connected" && <span className="status-chip is-warn" title={a.lastError ?? ""}>{t("social.account.reauth")}</span>}
                  <span className="sx-scopes">{a.scopes.slice(0, 4).map((s) => <code key={s}>{s}</code>)}</span>
                  <button type="button" className="btn btn-small btn-ghost" disabled={!overview.remoteEnabled} onClick={() => void disconnect(a)} aria-label={t("social.account.disconnectOf", { handle: a.handle })}><Icon name="logout" size={14} /></button>
                </div>
              ))}
              {directOAuth && <button type="button" className="btn btn-small btn-primary sx-net-toggle" disabled={connecting} onClick={() => void connectOAuth(n)}>
                <Icon name="plug" size={14} />{needsReauth ? t("social.account.reauth") : active ? t("social.account.add") : t("social.account.signIn", { network: n.label })}
              </button>}
              <button type="button" className="btn btn-small sx-net-toggle" disabled={!overview.remoteEnabled} aria-expanded={open === n.id} onClick={() => setOpen(open === n.id ? "" : n.id)}>
                {directOAuth ? t("social.connect.details") : accts.length ? t("social.account.add") : ready ? t("social.account.connect") : t("social.connect.details")}<Icon name="chevronDown" size={14} />
              </button>
              {overview.remoteEnabled && open === n.id && <Setup n={n} overview={overview} onDone={(notice) => { onChanged(notice); }} />}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
