/**
 * Social Studio — SO15 (docs/cleanroom/13-postiz-social-studio.md): reusable signatures, and RSS / Atom feeds whose new
 * articles become DRAFTS. Nothing here publishes or asks for approval: each draft goes through the usual review.
 */
import { useCallback, useEffect, useState } from "react";
import { errText } from "../../api";
import { intlLocale, useT } from "../../i18n";
import { Icon } from "../Icon";
import { EmptyState, NetworkLogo } from "./SocialBits";
import { useSocialApi, type Overview } from "./socialApi";
import { askConfirm } from "../AskDialog";

export interface Signature { id: string; name: string; text: string; isDefault: boolean; updatedAt: number }
export interface Feed { id: string; name: string; url: string; accounts: string[]; template: string; signatureId: string | null; enabled: boolean; lastCheckedAt: number | null; lastError: string | null; drafts: number; createdAt: number }
export const DEFAULT_TEMPLATE = "{title}\n\n{summary}\n\n{link}";

/** The owner's signatures, for the feeds tab and the composer. */
export function useSignatures() {
  const api = useSocialApi();
  const [list, setList] = useState<Signature[]>([]);
  const reload = useCallback(async () => { try { setList((await api<{ signatures: Signature[] }>("GET", "/social/signatures")).signatures); } catch { /* shown where it is edited */ } }, [api]);
  useEffect(() => { void reload(); }, [reload]);
  return { signatures: list, reload };
}

export function SocialFeeds({ overview, onChanged }: { overview: Overview; onChanged: (n: string) => void }) {
  const t = useT();
  const api = useSocialApi();
  const loc = intlLocale();
  const { signatures, reload: reloadSigs } = useSignatures();
  const [feeds, setFeeds] = useState<Feed[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [sig, setSig] = useState<{ id: string | null; name: string; text: string; isDefault: boolean }>({ id: null, name: "", text: "", isDefault: false });
  const [form, setForm] = useState({ url: "", name: "", accounts: [] as string[], template: DEFAULT_TEMPLATE, signatureId: "" });
  const accounts = overview.accounts.filter((a) => a.status !== "revoked");

  const loadFeeds = useCallback(async () => { try { setFeeds((await api<{ feeds: Feed[] }>("GET", "/social/feeds")).feeds); } catch (e) { setError(errText(e)); } }, [api]);
  useEffect(() => { void loadFeeds(); }, [loadFeeds]);
  const act = async (key: string, fn: () => Promise<unknown>, notice: string) => {
    setBusy(key); setError("");
    try { await fn(); onChanged(notice); await Promise.all([loadFeeds(), reloadSigs()]); } catch (e) { setError(errText(e)); } finally { setBusy(""); }
  };

  const saveSig = () => act("sig", () => api(sig.id ? "PUT" : "POST", sig.id ? `/social/signatures/${sig.id}` : "/social/signatures", { name: sig.name, text: sig.text, isDefault: sig.isDefault }), t("social.sig.saved"))
    .then(() => setSig({ id: null, name: "", text: "", isDefault: false }));
  const addFeed = () => act("feed", async () => {
    const r = await api<{ found: number }>("POST", "/social/feeds", { ...form, signatureId: form.signatureId || null });
    setForm({ url: "", name: "", accounts: [], template: DEFAULT_TEMPLATE, signatureId: "" });
    return r;
  }, t("social.feed.added"));
  const check = async (f: Feed) => {
    setBusy("check" + f.id); setError("");
    try {
      const r = await api<{ drafts: string[]; pending: number }>("POST", `/social/feeds/${f.id}/check`);
      onChanged(r.drafts.length ? t("social.feed.checked", { n: r.drafts.length }) : t("social.feed.nothingNew"));
      await loadFeeds();
    } catch (e) { setError(errText(e)); await loadFeeds(); } finally { setBusy(""); }
  };
  const when = (ms: number | null) => (ms ? new Date(ms).toLocaleString(loc, { dateStyle: "short", timeStyle: "short" }) : t("social.feed.never"));

  return (
    <div className="sx-feeds">
      {error && <p className="sx-error" role="alert"><Icon name="alert" size={14} />{error}</p>}

      <section className="home-section" aria-labelledby="sx-feeds-title">
        <div className="home-section-head"><h2 id="sx-feeds-title"><Icon name="refresh" size={18} />{t("social.feed.title")}</h2></div>
        <p className="muted small">{t("social.feed.intro")}</p>
        <form className="sx-feed-form" onSubmit={(e) => { e.preventDefault(); void addFeed(); }}>
          <div className="sx-fields-2">
            <label className="sx-field"><span>{t("social.feed.url")}</span>
              <input className="input" type="url" required placeholder="https://…/feed" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} /></label>
            <label className="sx-field"><span>{t("social.feed.name")}</span>
              <input className="input" maxLength={80} placeholder={t("social.feed.nameHint")} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          </div>
          <fieldset className="sx-feed-accounts"><legend>{t("social.feed.accounts")}</legend>
            {accounts.length === 0 ? <p className="muted small">{t("social.feed.noAccount")}</p> : accounts.map((a) => (
              <label key={a.id} className="sx-feed-account">
                <input type="checkbox" checked={form.accounts.includes(a.id)} onChange={(e) => setForm({ ...form, accounts: e.target.checked ? [...form.accounts, a.id] : form.accounts.filter((x) => x !== a.id) })} />
                <NetworkLogo id={a.network} size={18} /><span>{a.handle}</span>
              </label>
            ))}
          </fieldset>
          <div className="sx-fields-2">
            <label className="sx-field"><span>{t("social.feed.template")}</span>
              <textarea className="input" rows={5} maxLength={2000} value={form.template} onChange={(e) => setForm({ ...form, template: e.target.value })} />
              <small className="muted">{t("social.feed.templateHint")}</small></label>
            <label className="sx-field"><span>{t("social.feed.signature")}</span>
              <select className="input" value={form.signatureId} onChange={(e) => setForm({ ...form, signatureId: e.target.value })}>
                <option value="">{t("social.feed.noSignature")}</option>
                {signatures.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select></label>
          </div>
          <button type="submit" className="btn btn-small btn-primary" disabled={busy === "feed"}><Icon name="plus" size={14} />{t(busy === "feed" ? "social.feed.reading" : "social.feed.add")}</button>
        </form>

        {feeds && feeds.length === 0 && <EmptyState icon="publish" title={t("social.feed.empty")} text={t("social.feed.emptyText")} />}
        {feeds && feeds.length > 0 && (
          <ul className="sx-feed-list">
            {feeds.map((f) => (
              <li key={f.id} className={f.enabled ? undefined : "is-paused"}>
                <div className="sx-feed-main">
                  <strong>{f.name}</strong>
                  <a className="muted small sx-feed-url" href={f.url} target="_blank" rel="noreferrer noopener">{f.url}</a>
                  <small className="muted">
                    {t("social.feed.lastRead", { when: when(f.lastCheckedAt) })} · {t("social.feed.draftCount", { n: f.drafts })}
                    {f.accounts.length > 0 && <> · {accounts.filter((a) => f.accounts.includes(a.id)).map((a) => a.handle).join(", ")}</>}
                  </small>
                  {f.lastError && <small className="sx-feed-error"><Icon name="alert" size={12} />{f.lastError}</small>}
                </div>
                <div className="sx-feed-actions">
                  <button type="button" className="btn btn-small" disabled={!!busy} onClick={() => void check(f)}><Icon name="refresh" size={14} />{t("social.feed.check")}</button>
                  <button type="button" className="btn btn-small" aria-pressed={!f.enabled} onClick={() => void act("toggle" + f.id, () => api("PUT", `/social/feeds/${f.id}`, { enabled: !f.enabled }), t(f.enabled ? "social.feed.paused" : "social.feed.resumed"))}>
                    <Icon name={f.enabled ? "pause" : "play"} size={14} />{t(f.enabled ? "social.feed.pause" : "social.feed.resume")}</button>
                  <button type="button" className="btn btn-small" aria-label={t("social.feed.remove", { name: f.name })} onClick={() => { void askConfirm(t("social.feed.confirmRemove", { name: f.name })).then((ok) => { if (ok) void act("rm" + f.id, () => api("DELETE", `/social/feeds/${f.id}`), t("social.feed.removed")); }); }}><Icon name="trash" size={14} /></button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="home-section" aria-labelledby="sx-sigs-title">
        <div className="home-section-head"><h2 id="sx-sigs-title"><Icon name="edit" size={18} />{t("social.sig.title")}</h2></div>
        <p className="muted small">{t("social.sig.intro")}</p>
        <form className="sx-feed-form" onSubmit={(e) => { e.preventDefault(); void saveSig(); }}>
          <div className="sx-fields-2">
            <label className="sx-field"><span>{t("social.sig.name")}</span>
              <input className="input" required maxLength={80} value={sig.name} onChange={(e) => setSig({ ...sig, name: e.target.value })} /></label>
            <label className="sx-field"><span>{t("social.sig.text")}</span>
              <textarea className="input" required rows={3} maxLength={2000} value={sig.text} onChange={(e) => setSig({ ...sig, text: e.target.value })} /></label>
          </div>
          <label className="sx-check"><input type="checkbox" checked={sig.isDefault} onChange={(e) => setSig({ ...sig, isDefault: e.target.checked })} />{t("social.sig.default")}</label>
          <div className="sx-feed-actions">
            <button type="submit" className="btn btn-small btn-primary" disabled={busy === "sig"}><Icon name={sig.id ? "check" : "plus"} size={14} />{t(sig.id ? "social.sig.update" : "social.sig.create")}</button>
            {sig.id && <button type="button" className="btn btn-small" onClick={() => setSig({ id: null, name: "", text: "", isDefault: false })}>{t("common.cancel")}</button>}
          </div>
        </form>
        {signatures.length === 0 ? <EmptyState icon="report" title={t("social.sig.empty")} /> : (
          <ul className="sx-feed-list">
            {signatures.map((s) => (
              <li key={s.id}>
                <div className="sx-feed-main">
                  <strong>{s.name}{s.isDefault && <span className="status-chip">{t("social.sig.isDefault")}</span>}</strong>
                  <small className="muted sx-sig-text">{s.text}</small>
                </div>
                <div className="sx-feed-actions">
                  <button type="button" className="btn btn-small" onClick={() => setSig({ id: s.id, name: s.name, text: s.text, isDefault: s.isDefault })}><Icon name="edit" size={14} />{t("social.sig.edit")}</button>
                  <button type="button" className="btn btn-small" aria-label={t("social.sig.remove", { name: s.name })} onClick={() => { void askConfirm(t("social.sig.confirmRemove", { name: s.name })).then((ok) => { if (ok) void act("rmsig", () => api("DELETE", `/social/signatures/${s.id}`), t("social.sig.removed")); }); }}><Icon name="trash" size={14} /></button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
