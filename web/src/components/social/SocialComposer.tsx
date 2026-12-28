/**
 * Social Studio — the composer: one post for several accounts, a variant per network when needed, media from the
 * library, a time, a campaign; the previews check every network's limits live. Saving keeps a draft; « Demander la
 * validation » puts the exact content in the owner's approval inbox. Changing anything after that revokes the request
 * (the server does it; the composer says so before).
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { errText } from "../../api";
import { useSocialApi } from "./socialApi";
import { saveBeforeAction } from "./draftAction";
import { deviceZone, planningZones, isoToZonedTime, zonedTimeToIso } from "./planningTime";
import { intlLocale, useT, type Key } from "../../i18n";
import { Icon } from "../Icon";
import { postDisplay } from "./deliveryState";
import { NetworkLogo, StatusPill } from "./SocialBits";
import { SocialMediaEditor } from "./SocialMediaEditor";
import { effectiveMedia, copyMedia, variantInput, mediaRefs } from "./mediaVariants";
import { useSignatures } from "./SocialFeeds";
import { SocialPreviews, checksFor, type Draft } from "./SocialPreviews";
import { nextBestTime, type BestSlots } from "./bestSlots";
import type { Bot } from "../../types";
import { countChars, type Account, type Campaign, type NetworkId, type Overview, type Post, type PostInput, type PostMedia, type Variant } from "./socialApi";

const empty = (at?: Date): Draft => ({ title: "", text: "", link: "", firstComment: "", media: [], scheduledAt: at ? at.toISOString() : null, variants: {} });
const fromPost = (p: Post): Draft => ({ title: p.title, text: p.text, link: p.link, firstComment: p.firstComment, media: p.media, scheduledAt: p.scheduledAt, variants: Object.fromEntries(p.deliveries.map((d) => [d.accountId, d.variant])) });

export function SocialComposer({ overview, campaigns, post, day, seed, best, agent, onAgent, onSaved, onClose }: {
  overview: Overview; campaigns: Campaign[]; post: Post | null; day: Date | null; seed?: {title:string;media:PostMedia}; best: BestSlots; agent: Bot | null;
  onAgent: (notice: string) => void; onSaved: (p: Post | null, notice: string) => void; onClose: () => void;
}) {
  const t = useT();
  const api=useSocialApi();
  const [current, setCurrent] = useState<Post | null>(post);
  const [draft, setDraft] = useState<Draft>(() => (post ? fromPost(post) : seed ? {...empty(day??undefined),title:seed.title,media:[seed.media]} : empty(day ?? undefined)));
  const [chosen, setChosen] = useState<string[]>(() => post?.deliveries.map((d) => d.accountId) ?? []);
  const [campaignId, setCampaignId] = useState<string>(post?.campaignId ?? "");
  const [variantFor, setVariantFor] = useState<string>("");
  const [mediaPending, setMediaPending] = useState(false);
  const mediaPendingRef=useRef(false);
  const mediaBusy=(value:boolean)=>{mediaPendingRef.current=value;setMediaPending(value);};
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [zone, setZone] = useState(deviceZone);
  const [timeInput, setTimeInput] = useState(() => isoToZonedTime(post?.scheduledAt ?? day?.toISOString() ?? null, zone));
  const [timeProblem, setTimeProblem] = useState<"invalid" | "ambiguous" | null>(null);
  const zones = useMemo(() => planningZones(deviceZone()), []);
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(!!seed);
  const [previewNets, setPreviewNets] = useState<NetworkId[]>(() => overview.networks.slice(0, 2).map((n) => n.id));
  const first = useRef<HTMLTextAreaElement>(null);
  const [allNets, setAllNets] = useState(false);
  const loc = intlLocale();
  const suggested = useMemo(() => nextBestTime(best.slots), [best.slots]);
  const { signatures } = useSignatures();
  const usable = overview.accounts.filter((a) => a.status !== "revoked");
  const chosenAccounts = usable.filter((a) => chosen.includes(a.id));
  const locked = current?.deliveries.some((d) => d.status === "publishing" || d.status === "published");
  const pending = current?.deliveries.some((d) => d.status === "awaiting_approval" || d.status === "scheduled");
  const blocking = useMemo(() => chosenAccounts.some((a) => { const n = overview.networks.find((x) => x.id === a.network); return n ? checksFor(draft, a, n).issues.some((i) => i.blocking) : true; }), [chosenAccounts, draft, overview.networks]);
  const set = (patch: Partial<Draft>) => { setDraft((d) => ({ ...d, ...patch })); setDirty(true); setError(""); };
  const changeTime = (value: string, timeZone = zone) => {
    setTimeInput(value);
    const result = zonedTimeToIso(value, timeZone);
    setTimeProblem(result.kind === "ok" ? null : result.kind);
    set({ scheduledAt: result.kind === "ok" ? result.iso : null });
  };
  const changeZone = (next: string) => {
    setZone(next);
    if (timeProblem) changeTime(timeInput, next);
    else setTimeInput(isoToZonedTime(draft.scheduledAt, next));
  };
  const remoteReady = chosen.length > 0 && chosenAccounts.length === chosen.length && chosenAccounts.every(a => a.status === "connected" && overview.networks.some(n => n.id === a.network && n.appConfigured));
  const setVariant = (id: string, patch: Variant) => { setDraft(d=>({...d,variants:{...d.variants,[id]:{...d.variants[id],...patch}}}));setDirty(true);setError(""); };
  const changeMedia=(accountId:string|undefined,edit:(old:PostMedia[])=>PostMedia[])=>{
    setDraft(d=>accountId ? {...d,variants:{...d.variants,[accountId]:{...d.variants[accountId],media:edit(copyMedia(effectiveMedia(d.media,d.variants[accountId])))}}} : {...d,media:edit(d.media)});
    setDirty(true);setError("");
  };

  const input = (): PostInput => ({
    title: draft.title, text: draft.text, link: draft.link, firstComment: draft.firstComment, scheduledAt: draft.scheduledAt,
    media: mediaRefs(draft.media), campaignId: campaignId || null, accounts: chosen,
    variants: Object.fromEntries(chosen.map((id) => [id, variantInput(draft.variants[id] ?? {})])),
  });
  const adopt = (p: Post) => {
    setCurrent(p); setDraft(fromPost(p)); setChosen(p.deliveries.map(d => d.accountId)); setCampaignId(p.campaignId ?? "");
    setTimeInput(isoToZonedTime(p.scheduledAt, zone)); setTimeProblem(null); setDirty(false);
  };
  const persist = async (existing: Post | null) => existing
    ? (await api<{ post: Post }>("PUT", `/social/posts/${existing.id}`, { ...input(), expectedRevision: existing.revision })).post
    : (await api<{ post: Post }>("POST", "/social/posts", input())).post;
  const commitBeforeFollowup = (p: Post) => { adopt(p); onSaved(p, t("social.notice.saved")); };
  const run = async (fn: () => Promise<Post | null>, notice: Key) => {
    if (inFlight.current || mediaPendingRef.current) return false;
    inFlight.current = true; setBusy(true); setError("");
    try { const p = await fn(); if(p) adopt(p); else { setCurrent(null); setDirty(false); } onSaved(p, t(notice)); return true; }
    catch (e) { setError(errText(e)); return false; } finally { inFlight.current = false; setBusy(false); }
  };
  const save = () => !timeProblem && run(() => persist(current), "social.notice.saved");
  const ask = () => {
    if (!overview.remoteEnabled || !remoteReady || !draft.scheduledAt || blocking || timeProblem || locked) return;
    return run(() => saveBeforeAction(current, dirty, persist, commitBeforeFollowup, async p =>
      (await api<{ post: Post }>("POST", `/social/posts/${p.id}/request-approval`)).post), "social.notice.asked");
  };
  // Adopt the saved draft even when asking the agent fails: the next attempt reuses the same ID/revision.
  const improve = async () => {
    if (!agent || inFlight.current || mediaPendingRef.current || timeProblem || locked) return;
    inFlight.current = true; setBusy(true); setError("");
    try {
      await saveBeforeAction(current, dirty, persist, commitBeforeFollowup, async p => {
        await api("POST", `/bots/${encodeURIComponent(agent.id)}/messages`, { text: t("social.agent.improvePrompt", { id: p.id, revision: p.revision }) });
      });
      setDirty(false); onAgent(t("social.notice.improving", { name: agent.name }));
    } catch (e) { setError(errText(e)); } finally { inFlight.current = false; setBusy(false); }
  };
  const remove = () => { if (current && window.confirm(t("social.confirm.delete"))) void run(async () => { await api("DELETE", `/social/posts/${current.id}`); return null; }, "social.notice.deleted").then(ok=>{if(ok)onClose();}); };
  const cancel = () => current && run(async () => (await api<{ post: Post }>("POST", `/social/posts/${current.id}/cancel`)).post, "social.notice.cancelled");
  const reopen = () => current && run(async () => (await api<{ post: Post }>("POST", `/social/posts/${current.id}/reopen`)).post, "social.notice.reopened");
  const variantAccount = chosenAccounts.find((a) => a.id === variantFor);
  const variantNet = variantAccount && overview.networks.find((n) => n.id === variantAccount.network);
  // Previews before any account is connected: the owner picks networks to see how the post would look there.
  const previewAccounts: Account[] = chosenAccounts.length ? chosenAccounts : previewNets.flatMap((id) => {
    const n = overview.networks.find((x) => x.id === id);
    if (!n) return [];
    return [{ id: `preview:${id}`, network: id, externalId: "", handle: n.label, displayName: t("social.preview.yourAccount"), scopes: [], meta: {}, status: "connected", lastError: null, expiresAt: null }];
  });
  const close = () => { if (!inFlight.current && !mediaPendingRef.current && (!dirty || window.confirm(t("social.confirm.discard")))) onClose(); };
  const textLength = countChars(draft.text, "graphemes");
  useEffect(() => { first.current?.focus(); }, []);
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !busy && !locked && !timeProblem && (dirty || !current)) { e.preventDefault(); void save(); }
  };

  return (
    <div className="sx-modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
    <section className="home-section sx-composer sx-modal" role="dialog" aria-modal="true" aria-labelledby="sx-composer-title" onKeyDown={onKey}>
      <div className="sx-modal-head">
        <h2 id="sx-composer-title"><Icon name="edit" size={18} />{current ? t("social.composer.edit") : t("social.composer.new")}</h2>
        <div className="sx-row">
          {current && <StatusPill status={postDisplay(current)} />}
          <button type="button" className="btn btn-small btn-ghost sx-icon-btn" onClick={close} disabled={busy||mediaPending} aria-label={t("common.close")}><Icon name="close" size={16} /></button>
        </div>
      </div>
      {!overview.remoteEnabled && <p className="dest-note" role="status"><Icon name="lock" size={14} />{t("social.composer.localDraft")}</p>}
      {pending && dirty && <p className="sx-warn" role="status"><Icon name="alert" size={14} />{t("social.composer.revokes")}</p>}
      {locked && <p className="dest-note"><Icon name="lock" size={14} />{t("social.composer.locked")}</p>}
      <div className="sx-composer-grid">
        <div className="sx-composer-form" id="sx-c-form">
          <fieldset className="sx-accounts" disabled={locked||busy||mediaPending}>
            <legend>{t("social.composer.accounts")}</legend>
            {usable.length === 0 && <>
              <p className="muted small">{t("social.composer.previewOnly")}</p>
              <div className="sx-net-chips">
                {(allNets ? overview.networks : overview.networks.filter((n, i) => i < 6 || previewNets.includes(n.id))).map((n) => {
                  const on = previewNets.includes(n.id);
                  return (
                    <button key={n.id} type="button" className={`sx-net-chip${on ? " is-on" : ""}`} aria-pressed={on}
                      disabled={busy} onClick={() => setPreviewNets((l) => on ? l.filter((x) => x !== n.id) : [...l, n.id])}>
                      <NetworkLogo id={n.id} size={20} />{n.label}
                    </button>
                  );
                })}
                {!allNets && overview.networks.length > 6 && <button type="button" className="sx-net-chip sx-net-more" disabled={busy} onClick={() => setAllNets(true)}>{t("social.composer.moreNets", { n: overview.networks.length - 6 })}</button>}
              </div>
            </>}
            {chosen.filter(id=>!usable.some(a=>a.id===id)).map(id => <label key={id} className="sx-account-choice is-off"><input type="checkbox" checked onChange={()=>{setChosen(c=>c.filter(x=>x!==id));setDirty(true);}}/><span>{current?.deliveries.find(d=>d.accountId===id)?.handle || t("social.accounts.notEnabled")}</span><small className="status-chip is-warn">{t("social.accounts.notEnabled")}</small></label>)}
            {usable.map((a) => (
              <label key={a.id} className={`sx-account-choice${chosen.includes(a.id) ? " is-on" : ""}${a.status !== "connected" ? " is-off" : ""}`}>
                <input type="checkbox" checked={chosen.includes(a.id)} onChange={(e) => { const checked=e.target.checked; setChosen(c => checked ? [...c, a.id] : c.filter(x => x !== a.id)); if (!checked && variantFor===a.id) setVariantFor(""); setDirty(true); }} />
                <NetworkLogo id={a.network} size={22} />
                <span>{a.handle}</span>
                {a.status !== "connected" && <small className="status-chip is-warn">{t("social.account.reauth")}</small>}
              </label>
            ))}
          </fieldset>
          <label className="sx-field"><span>{t("social.composer.title")}</span>
            <input className="input" value={draft.title} maxLength={300} onChange={(e) => set({ title: e.target.value })} disabled={locked||busy} /></label>
          <div className="sx-editor">
            {chosenAccounts.length > 0 && (
              <div className="sx-editor-tabs" role="tablist" aria-label={t("social.composer.textFor")}>
                <button type="button" role="tab" aria-selected={!variantAccount} className={!variantAccount ? "is-active" : ""} disabled={busy||mediaPending} onClick={() => setVariantFor("")}>{t("social.composer.common")}</button>
                {chosenAccounts.map((a) => {
                  const ownText = !!draft.variants[a.id]?.text;
                  const ownMedia = draft.variants[a.id]?.media !== undefined;
                  const ownLabel = [ownText?t("social.composer.ownText"):null,ownMedia?t("social.media.custom"):null].filter(Boolean).join(" · ");
                  return (
                    <button key={a.id} type="button" role="tab" aria-selected={variantFor === a.id} className={variantFor === a.id ? "is-active" : ""} disabled={busy||mediaPending} onClick={() => setVariantFor(a.id)}>
                      <NetworkLogo id={a.network} size={18} />{chosenAccounts.filter((x) => x.network === a.network).length > 1 ? a.handle : overview.networks.find((n) => n.id === a.network)?.label ?? a.network}
                      {ownLabel && <span className="sx-editor-own" title={ownLabel} aria-label={ownLabel} />}
                    </button>
                  );
                })}
              </div>
            )}
            <label className="sx-field"><span className={chosenAccounts.length ? "sr-only" : undefined}>{variantAccount && variantNet ? t("social.composer.variantText", { network: variantNet.label }) : t("social.composer.text")}</span>
              {variantAccount ? (
                <textarea className="input sx-text" rows={8} value={draft.variants[variantAccount.id]?.text ?? ""} placeholder={draft.text || t("social.composer.textPlaceholder")}
                  onChange={(e) => setVariant(variantAccount.id, { text: e.target.value || undefined })} disabled={locked||busy} />
              ) : (
                <textarea ref={first} className="input sx-text" rows={8} value={draft.text} placeholder={t("social.composer.textPlaceholder")} onChange={(e) => set({ text: e.target.value })} disabled={locked||busy} />
              )}
            </label>
            <div className="sx-editor-bar">
              {agent && !locked && (
                <button type="button" className="btn btn-small" onClick={() => void improve()} disabled={busy || mediaPending || !!timeProblem || !(draft.text.trim())}
                  title={t("social.composer.improveHint")}><Icon name="sparkle" size={14} />{t("social.composer.improve", { name: agent.name })}</button>
              )}
              <small className="sx-text-count" aria-live="polite">{variantAccount ? t("social.composer.chars", { n: countChars(draft.variants[variantAccount.id]?.text || draft.text, "graphemes") }) : t("social.composer.chars", { n: textLength })}</small>
            </div>
          </div>
          {signatures.length > 0 && !locked && (
            <label className="sx-sig-insert"><Icon name="edit" size={14} /><span className="sr-only">{t("social.sig.insert")}</span>
              <select className="input" disabled={busy} value="" aria-label={t("social.sig.insert")} onChange={(e) => {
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
              <input className="input" type="url" placeholder="https://…" value={draft.link} onChange={(e) => set({ link: e.target.value })} disabled={locked||busy} /></label>
            <label className="sx-field"><span>{t("social.composer.when")}</span>
              <input className="input" type="datetime-local" value={timeInput} onChange={(e) => changeTime(e.target.value)} aria-invalid={!!timeProblem} aria-describedby={timeProblem ? "sx-time-problem" : undefined} disabled={locked||busy} /></label>
            <label className="sx-field"><span>{t("social.composer.zone")}</span>
              <select className="input" value={zone} disabled={locked||busy} onChange={e => changeZone(e.target.value)}>{zones.map(z => <option key={z} value={z}>{z}</option>)}</select></label>
            {timeProblem && <p id="sx-time-problem" className="sx-error" role="alert">{t(timeProblem === "ambiguous" ? "social.composer.timeAmbiguous" : "social.composer.timeInvalid")}</p>}
            {suggested && !locked && (
              <button type="button" className="sx-best-chip" disabled={busy} onClick={() => { setTimeInput(isoToZonedTime(suggested.toISOString(), zone)); setTimeProblem(null); set({ scheduledAt: suggested.toISOString() }); }}>
                <span className="sx-best-swatch" aria-hidden="true" />{t("social.composer.bestTime", { when: suggested.toLocaleString(loc, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: zone }) })}
              </button>
            )}
          </div>
          <label className="sx-field"><span>{t("social.composer.firstComment")}</span>
            <input className="input" value={draft.firstComment} onChange={(e) => set({ firstComment: e.target.value })} disabled={locked||busy} /></label>
          <label className="sx-field"><span>{t("social.composer.campaign")}</span>
            <select className="input" value={campaignId} onChange={(e) => { setCampaignId(e.target.value); setDirty(true); }} disabled={locked||busy}>
              <option value="">{t("social.composer.noCampaign")}</option>
              {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select></label>
          <SocialMediaEditor key={variantAccount ? `account:${variantAccount.id}` : "common"}
            media={effectiveMedia(draft.media,variantAccount ? draft.variants[variantAccount.id] : undefined)} remoteEnabled={overview.remoteEnabled} disabled={!!locked||busy}
            scope={variantAccount && variantNet ? {handle:variantAccount.handle,custom:draft.variants[variantAccount.id]?.media!==undefined,max:variantNet.caps.maxMedia,
              onCustomize:()=>setVariant(variantAccount.id,{media:copyMedia(draft.media)}), onInherit:()=>setVariant(variantAccount.id,{media:undefined})} : undefined}
            onBusy={mediaBusy} onChange={edit=>changeMedia(variantAccount?.id,edit)}/>
          {variantAccount && (
            <div className="sx-variants" id="sx-c-variants">
              {variantAccount && variantNet && (
                <div className="sx-variant">
                  <p className="dest-note"><Icon name="layers" size={14} />{t("social.composer.variantFor", { network: variantNet.label, handle: variantAccount.handle })}</p>
                  {variantNet.caps.title && <label className="sx-field"><span>{t("social.composer.variantTitle")}</span>
                    <input className="input" value={draft.variants[variantAccount.id]?.title ?? ""} placeholder={draft.title} onChange={(e) => setVariant(variantAccount.id, { title: e.target.value || undefined })} disabled={locked||busy} /></label>}
                  {(variantNet.caps.options ?? []).map((o) => (
                    <label key={o.key} className="sx-field"><span>{t(`social.option.${o.key}` as Key)}{o.required ? " *" : ""}</span>
                      {o.kind === "select" ? (
                        <select className="input" value={draft.variants[variantAccount.id]?.options?.[o.key] ?? ""} onChange={(e) => setVariant(variantAccount.id, { options: { ...draft.variants[variantAccount.id]?.options, [o.key]: e.target.value } })} disabled={locked||busy}>
                          <option value="">—</option>{o.choices?.map((c) => <option key={c} value={c}>{c}</option>)}
                        </select>
                      ) : <input className="input" value={draft.variants[variantAccount.id]?.options?.[o.key] ?? ""} onChange={(e) => setVariant(variantAccount.id, { options: { ...draft.variants[variantAccount.id]?.options, [o.key]: e.target.value } })} disabled={locked||busy} />}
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
          <SocialPreviews draft={draft} accounts={previewAccounts} networks={overview.networks} />
        </div>
      </div>
      {error && <p className="sx-error" role="alert">{error}</p>}
      <div className="sx-composer-actions">
        {current && !locked && <button type="button" className="btn btn-small btn-ghost sx-danger" onClick={remove} disabled={busy||mediaPending}><Icon name="trash" size={14} />{t("social.composer.delete")}</button>}
        {current && pending && <button type="button" className="btn btn-small" onClick={() => void cancel()} disabled={busy||mediaPending||!overview.remoteEnabled}>{t("social.composer.cancel")}</button>}
        {current?.status === "cancelled" && <button type="button" className="btn btn-small" onClick={() => void reopen()} disabled={busy||mediaPending||!overview.remoteEnabled}>{t("social.composer.reopen")}</button>}
        <span className="sx-spacer" />
        <small className="muted sx-shortcut">{t("social.composer.shortcut")}</small>
        <button type="button" className={`btn${!overview.remoteEnabled ? " btn-primary" : ""}`} onClick={() => void save()} disabled={busy || mediaPending || locked || !!timeProblem || (!dirty && !!current)}>{t("social.composer.save")}</button>
        {overview.remoteEnabled && <button type="button" className="btn btn-primary" onClick={() => void ask()} disabled={busy || mediaPending || locked || !remoteReady || !draft.scheduledAt || blocking || !!timeProblem}
          title={!remoteReady ? t("social.composer.connectBeforeApproval") : !draft.scheduledAt ? t("social.composer.needTime") : blocking ? t("social.composer.needFix") : undefined}>
          <Icon name="hand" size={15} />{t("social.composer.ask")}
        </button>}
      </div>
    </section>
    </div>
  );
}
