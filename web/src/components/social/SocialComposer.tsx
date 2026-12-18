/**
 * Social Studio — the composer: one post for several accounts, a variant per network when needed, media from the
 * library, a time, a campaign; the previews check every network's limits live. Saving keeps a draft; « Demander la
 * validation » puts the exact content in the owner's approval inbox. Changing anything after that revokes the request
 * (the server does it; the composer says so before).
 */
import { useMemo, useState } from "react";
import { errText } from "../../api";
import { useSocialApi } from "./socialApi";
import { useT, type Key } from "../../i18n";
import { Icon } from "../Icon";
import { NetworkLogo, StatusPill } from "./SocialBits";
import { SocialMediaPicker } from "./SocialMediaPicker";
import { useSignatures } from "./SocialFeeds";
import { SocialPreviews, checksFor, type Draft } from "./SocialPreviews";
import { isoToLocal, localToIso, type Campaign, type Overview, type Post, type PostInput, type Variant } from "./socialApi";

const empty = (at?: Date): Draft => ({ title: "", text: "", link: "", firstComment: "", media: [], scheduledAt: at ? at.toISOString() : null, variants: {} });
const fromPost = (p: Post): Draft => ({ title: p.title, text: p.text, link: p.link, firstComment: p.firstComment, media: p.media, scheduledAt: p.scheduledAt, variants: Object.fromEntries(p.deliveries.map((d) => [d.accountId, d.variant])) });

export function SocialComposer({ overview, campaigns, post, day, onSaved, onClose }: {
  overview: Overview; campaigns: Campaign[]; post: Post | null; day: Date | null; onSaved: (p: Post | null, notice: string) => void; onClose: () => void;
}) {
  const t = useT();
  const api=useSocialApi();
  const [current, setCurrent] = useState<Post | null>(post);
  const [draft, setDraft] = useState<Draft>(() => (post ? fromPost(post) : empty(day ?? undefined)));
  const [chosen, setChosen] = useState<string[]>(() => post?.deliveries.map((d) => d.accountId) ?? []);
  const [campaignId, setCampaignId] = useState<string>(post?.campaignId ?? "");
  const [variantFor, setVariantFor] = useState<string>("");
  const [picker, setPicker] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  const { signatures } = useSignatures();
  const usable = overview.accounts.filter((a) => a.status !== "revoked");
  const chosenAccounts = usable.filter((a) => chosen.includes(a.id));
  const locked = current?.deliveries.some((d) => d.status === "publishing" || d.status === "published");
  const pending = current?.deliveries.some((d) => d.status === "awaiting_approval" || d.status === "scheduled");
  const blocking = useMemo(() => chosenAccounts.some((a) => { const n = overview.networks.find((x) => x.id === a.network); return n ? checksFor(draft, a, n).issues.some((i) => i.blocking) : true; }), [chosenAccounts, draft, overview.networks]);
  const set = (patch: Partial<Draft>) => { setDraft((d) => ({ ...d, ...patch })); setDirty(true); setError(""); };
  const setVariant = (id: string, patch: Variant) => set({ variants: { ...draft.variants, [id]: { ...draft.variants[id], ...patch } } });

  const input = (): PostInput => ({
    title: draft.title, text: draft.text, link: draft.link, firstComment: draft.firstComment, scheduledAt: draft.scheduledAt,
    media: draft.media.map((m) => ({ id: m.id, alt: m.alt })), campaignId: campaignId || null, accounts: chosen,
    variants: Object.fromEntries(chosen.map((id) => [id, draft.variants[id] ?? {}])),
  });
  const run = async (fn: () => Promise<Post | null>, notice: Key) => {
    if(busy)return false;
    setBusy(true); setError("");
    try { const p = await fn(); setCurrent(p); if (p) setDraft(fromPost(p)); setDirty(false); onSaved(p, t(notice)); return true; }
    catch (e) { setError(errText(e)); return false; } finally { setBusy(false); }
  };
  const save = () => run(async () => current
    ? (await api<{ post: Post }>("PUT", `/social/posts/${current.id}`, { ...input(), expectedRevision: current.revision })).post
    : (await api<{ post: Post }>("POST", "/social/posts", input())).post, "social.notice.saved");
  const ask = () => run(async () => {
    let p = current;
    if (!p || dirty) p = current ? (await api<{ post: Post }>("PUT", `/social/posts/${current.id}`, { ...input(), expectedRevision: current.revision })).post : (await api<{ post: Post }>("POST", "/social/posts", input())).post;
    return (await api<{ post: Post }>("POST", `/social/posts/${p.id}/request-approval`)).post;
  }, "social.notice.asked");
  const remove = () => { if (current && window.confirm(t("social.confirm.delete"))) void run(async () => { await api("DELETE", `/social/posts/${current.id}`); return null; }, "social.notice.deleted").then(ok=>{if(ok)onClose();}); };
  const cancel = () => current && run(async () => (await api<{ post: Post }>("POST", `/social/posts/${current.id}/cancel`)).post, "social.notice.cancelled");
  const reopen = () => current && run(async () => (await api<{ post: Post }>("POST", `/social/posts/${current.id}/reopen`)).post, "social.notice.reopened");
  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  const variantAccount = usable.find((a) => a.id === variantFor);
  const variantNet = variantAccount && overview.networks.find((n) => n.id === variantAccount.network);

  return (
    <section className="home-section sx-composer" aria-labelledby="sx-composer-title">
      <div className="home-section-head">
        <h2 id="sx-composer-title"><Icon name="edit" size={18} />{current ? t("social.composer.edit") : t("social.composer.new")}</h2>
        <div className="sx-row">
          {current && <StatusPill status={current.status} />}
          <button type="button" className="btn btn-small btn-ghost" onClick={() => { if (!dirty || window.confirm(t("social.confirm.discard"))) onClose(); }}>{t("common.close")}</button>
        </div>
      </div>
      {pending && dirty && <p className="sx-warn" role="status"><Icon name="alert" size={14} />{t("social.composer.revokes")}</p>}
      {locked && <p className="dest-note"><Icon name="lock" size={14} />{t("social.composer.locked")}</p>}
      <nav className="sx-composer-nav" aria-label={t("social.composer.sections")}>
        <button type="button" className="dest-tab" onClick={() => jump("sx-c-form")}><Icon name="edit" size={14} />{t("social.composer.nav.compose")}</button>
        <button type="button" className="dest-tab" disabled={!chosenAccounts.length} title={!chosenAccounts.length ? t("social.composer.adaptNone") : undefined} onClick={() => jump("sx-c-variants")}><Icon name="layers" size={14} />{t("social.composer.nav.variants")}</button>
        <button type="button" className="dest-tab" onClick={() => jump("sx-c-plan")}><Icon name="calendar" size={14} />{t("social.composer.nav.plan")}</button>
      </nav>
      <div className="sx-composer-grid">
        <div className="sx-composer-form" id="sx-c-form">
          <fieldset className="sx-accounts" disabled={locked}>
            <legend>{t("social.composer.accounts")}</legend>
            {usable.length === 0 && <p className="muted">{t("social.composer.noAccounts")}</p>}
            {usable.map((a) => (
              <label key={a.id} className={`sx-account-choice${chosen.includes(a.id) ? " is-on" : ""}${a.status !== "connected" ? " is-off" : ""}`}>
                <input type="checkbox" checked={chosen.includes(a.id)} onChange={(e) => { setChosen((c) => e.target.checked ? [...c, a.id] : c.filter((x) => x !== a.id)); setDirty(true); }} />
                <NetworkLogo id={a.network} size={22} />
                <span>{a.handle}</span>
                {a.status !== "connected" && <small className="status-chip is-warn">{t("social.account.reauth")}</small>}
              </label>
            ))}
          </fieldset>
          <label className="sx-field"><span>{t("social.composer.title")}</span>
            <input className="input" value={draft.title} maxLength={300} onChange={(e) => set({ title: e.target.value })} disabled={locked} /></label>
          <label className="sx-field"><span>{t("social.composer.text")}</span>
            <textarea className="input sx-text" rows={7} value={draft.text} onChange={(e) => set({ text: e.target.value })} disabled={locked} /></label>
          {signatures.length > 0 && !locked && (
            <label className="sx-sig-insert"><Icon name="edit" size={14} /><span className="sr-only">{t("social.sig.insert")}</span>
              <select className="input" value="" aria-label={t("social.sig.insert")} onChange={(e) => {
                const s = signatures.find((x) => x.id === e.target.value);
                if (s) set({ text: draft.text.trimEnd() ? `${draft.text.trimEnd()}\n\n${s.text}` : s.text });
              }}>
                <option value="">{t("social.sig.insert")}</option>
                {signatures.map((s) => <option key={s.id} value={s.id}>{s.name}{s.isDefault ? ` · ${t("social.sig.isDefault")}` : ""}</option>)}
              </select>
            </label>
          )}
          <div className="sx-fields-2" id="sx-c-plan">
            <label className="sx-field"><span>{t("social.composer.link")}</span>
              <input className="input" type="url" placeholder="https://…" value={draft.link} onChange={(e) => set({ link: e.target.value })} disabled={locked} /></label>
            <label className="sx-field"><span>{t("social.composer.when")}</span>
              <input className="input" type="datetime-local" value={isoToLocal(draft.scheduledAt)} onChange={(e) => set({ scheduledAt: localToIso(e.target.value) })} disabled={locked} />
              <small className="muted">{Intl.DateTimeFormat().resolvedOptions().timeZone}</small></label>
          </div>
          <label className="sx-field"><span>{t("social.composer.firstComment")}</span>
            <input className="input" value={draft.firstComment} onChange={(e) => set({ firstComment: e.target.value })} disabled={locked} /></label>
          <label className="sx-field"><span>{t("social.composer.campaign")}</span>
            <select className="input" value={campaignId} onChange={(e) => { setCampaignId(e.target.value); setDirty(true); }} disabled={locked}>
              <option value="">{t("social.composer.noCampaign")}</option>
              {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select></label>
          <div className="sx-media">
            <div className="sx-row"><strong>{t("social.composer.media")}</strong>
              <button type="button" className="btn btn-small" onClick={() => setPicker(true)} disabled={locked}><Icon name="image" size={14} />{t("social.composer.addMedia")}</button></div>
            {draft.media.map((m, i) => (
              <div key={m.id + i} className="sx-media-row">
                {m.kind === "image" ? <img src={m.url} alt="" /> : <span className="sx-picker-video"><Icon name="film" size={18} /></span>}
                <label className="sx-field"><span>{t("social.composer.alt", { name: m.name })}</span>
                  <input className="input" value={m.alt} maxLength={1500} onChange={(e) => set({ media: draft.media.map((x, k) => k === i ? { ...x, alt: e.target.value } : x) })} disabled={locked} /></label>
                <button type="button" className="btn btn-small btn-ghost" onClick={() => set({ media: draft.media.filter((_, k) => k !== i) })} aria-label={t("social.composer.removeMedia", { name: m.name })} disabled={locked}><Icon name="trash" size={14} /></button>
              </div>
            ))}
            {picker && <SocialMediaPicker remoteEnabled={overview.remoteEnabled} onClose={() => setPicker(false)} onPick={(m) => { set({ media: [...draft.media, { id: m.id, alt: "", name: m.name, kind: m.kind, mime: m.mime, url: m.url }] }); setPicker(false); }} />}
          </div>
          {chosenAccounts.length > 0 && (
            <div className="sx-variants" id="sx-c-variants">
              <label className="sx-field"><span>{t("social.composer.adapt")}</span>
                <select className="input" value={variantFor} onChange={(e) => setVariantFor(e.target.value)}>
                  <option value="">{t("social.composer.adaptNone")}</option>
                  {chosenAccounts.map((a) => <option key={a.id} value={a.id}>{a.handle} ({a.network})</option>)}
                </select></label>
              {variantAccount && variantNet && (
                <div className="sx-variant">
                  <label className="sx-field"><span>{t("social.composer.variantText", { network: variantNet.label })}</span>
                    <textarea className="input" rows={4} value={draft.variants[variantAccount.id]?.text ?? ""} placeholder={draft.text} onChange={(e) => setVariant(variantAccount.id, { text: e.target.value || undefined })} disabled={locked} /></label>
                  {variantNet.caps.title && <label className="sx-field"><span>{t("social.composer.variantTitle")}</span>
                    <input className="input" value={draft.variants[variantAccount.id]?.title ?? ""} placeholder={draft.title} onChange={(e) => setVariant(variantAccount.id, { title: e.target.value || undefined })} disabled={locked} /></label>}
                  {(variantNet.caps.options ?? []).map((o) => (
                    <label key={o.key} className="sx-field"><span>{t(`social.option.${o.key}` as Key)}{o.required ? " *" : ""}</span>
                      {o.kind === "select" ? (
                        <select className="input" value={draft.variants[variantAccount.id]?.options?.[o.key] ?? ""} onChange={(e) => setVariant(variantAccount.id, { options: { ...draft.variants[variantAccount.id]?.options, [o.key]: e.target.value } })} disabled={locked}>
                          <option value="">—</option>{o.choices?.map((c) => <option key={c} value={c}>{c}</option>)}
                        </select>
                      ) : <input className="input" value={draft.variants[variantAccount.id]?.options?.[o.key] ?? ""} onChange={(e) => setVariant(variantAccount.id, { options: { ...draft.variants[variantAccount.id]?.options, [o.key]: e.target.value } })} disabled={locked} />}
                    </label>
                  ))}
                  {variantAccount.network === "pinterest" && variantAccount.meta.boards && <p className="dest-note">{t("social.composer.boards")}: {variantAccount.meta.boards.split("|").slice(0, 8).join(" · ")}</p>}
                </div>
              )}
            </div>
          )}
        </div>
        <div className="sx-composer-side">
          <h3 className="sx-side-title">{t("social.composer.previews")}</h3>
          <SocialPreviews draft={draft} accounts={chosenAccounts} networks={overview.networks} />
        </div>
      </div>
      {error && <p className="sx-error" role="alert">{error}</p>}
      <div className="sx-composer-actions">
        {current && !locked && <button type="button" className="btn btn-small btn-ghost sx-danger" onClick={remove} disabled={busy}><Icon name="trash" size={14} />{t("social.composer.delete")}</button>}
        {current && pending && <button type="button" className="btn btn-small" onClick={() => void cancel()} disabled={busy||!overview.remoteEnabled}>{t("social.composer.cancel")}</button>}
        {current?.status === "cancelled" && <button type="button" className="btn btn-small" onClick={() => void reopen()} disabled={busy||!overview.remoteEnabled}>{t("social.composer.reopen")}</button>}
        <span className="sx-spacer" />
        <button type="button" className="btn" onClick={() => void save()} disabled={busy || locked || (!dirty && !!current)}>{t("social.composer.save")}</button>
        <button type="button" className="btn btn-primary" onClick={() => void ask()} disabled={!overview.remoteEnabled || busy || locked || !chosen.length || !draft.scheduledAt || blocking}
          title={!draft.scheduledAt ? t("social.composer.needTime") : blocking ? t("social.composer.needFix") : undefined}>
          <Icon name="hand" size={15} />{t("social.composer.ask")}
        </button>
      </div>
    </section>
  );
}
