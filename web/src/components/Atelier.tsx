import { useEffect, useId, useState, type KeyboardEvent, type MouseEvent } from "react";
import { useStore } from "../store";
import { useT, type Key } from "../i18n";
import { SAVE_STATE } from "../lib/atelier";
import { useAtelier, type Atelier as AtelierState } from "../lib/useAtelier";
import type { CreationDetail } from "../types";
import { AtelierCode } from "./AtelierCode";
import { AtelierFirstVersion } from "./AtelierFirstVersion";
import { AtelierPreview } from "./AtelierPreview";
import { AtelierVersions } from "./AtelierVersions";
import { StatusChip } from "./Capability";
import { Icon } from "./Icon";
import { BotName } from "./WorkParts";
import { ErrorNote } from "./ui";
import "./Atelier.css";
import "./OwnerOverview.css";

/**
 * The Atelier of a création (refonte lot C, docs/experience/BRIEF-REALISATION.md « Atelier et créations »): Aperçu, Code
 * and Versions on a single editing context — the person's draft on one base version (lib/useAtelier.ts). Above the tabs,
 * the save state in a word and an icon (enregistré, modifications non enregistrées, enregistrement…, conflit, hors
 * ligne), the summary of the coming version and « Enregistrer ». A conflict (409: a newer version) shows that version
 * and the choice — keep mine as a new version on top of it, or discard; a version made by a bot while the person edits
 * comes as a banner (compare, adopt) and never replaces the draft by itself. The draft stays in this browser until saved.
 */
export type AtelierTab = "preview" | "code" | "versions";
const TABS: AtelierTab[] = ["preview", "code", "versions"];

export function Atelier({ cr, onChange, versionId, onShowVersion }: { cr: CreationDetail; onChange: (c: CreationDetail) => void; versionId: string | null; onShowVersion: (id: string) => void }) {
  const t = useT();
  const a = useAtelier(cr, onChange);
  const uid = useId();
  // A version named in the address (other than the current one) opens Versions on it.
  const [tab, setTab] = useState<AtelierTab>(versionId && versionId !== cr.currentVersionId ? "versions" : "preview");
  const [compare, setCompare] = useState<{ a: string; b: string } | null>(null);
  useEffect(() => { if (versionId && versionId !== cr.currentVersionId) setTab("versions"); }, [versionId]); // eslint-disable-line react-hooks/exhaustive-deps
  const showCompare = (from: string, to: string) => { setCompare({ a: from, b: to }); setTab("versions"); };
  const move = (e: KeyboardEvent, i: number) => {
    // Right to left: the arrows follow the reading direction.
    const step = document.documentElement.dir === "rtl" ? -1 : 1;
    const next = e.key === "ArrowRight" ? i + step : e.key === "ArrowLeft" ? i - step : e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    const to = TABS[(next + TABS.length) % TABS.length];
    setTab(to); document.getElementById(`${uid}-${to}`)?.focus();
  };
  const st = SAVE_STATE[a.state];
  const page=a.base?.files.find(f=>f.kind==="page"&&f.pageToken);
  const openWorkshop=()=>{if(!page?.pageToken||a.dirty||!cr.access.owner)return;const s=useStore.getState();s.selectBot(cr.botId);if(useStore.getState().selectedId===cr.botId)s.showArtifact({token:page.pageToken,title:page.name||page.path,botId:cr.botId});};
  // « Paramètres »: this création's own settings (status, mission, agent: the « À propos » section of its page).
  const openSettings=(e:MouseEvent<HTMLButtonElement>)=>{const about=e.currentTarget.closest(".creation-page")?.querySelector<HTMLElement>(".work-section.is-about");if(!about)return;about.scrollIntoView({behavior:"smooth",block:"start"});(about.querySelector<HTMLElement>("select, button")??about).focus({preventScroll:true});};
  const empty = !cr.currentVersionId && !a.baseVersionId;
  return (
    <section className="atelier" aria-labelledby={`${uid}-title`} data-save={a.state}>
      <header className="atelier-head">
        <h2 id={`${uid}-title`} className="atelier-title"><Icon name="edit" size={17} />{t("atelier.title")}</h2>
        <StatusChip tone={st.tone} icon={st.icon}>{t(`atelier.save.${a.state}` as Key)}</StatusChip>
        <span className="atelier-head-gap" />
        {a.state !== "readonly" && (a.changed.length > 0 || a.state === "conflict" || a.state === "saving") && (
          <button type="button" className="btn btn-primary btn-small" disabled={a.pageDirty || !a.changed.length || a.state === "saving" || a.state === "conflict" || !a.base} onClick={() => void a.save()}>
            <Icon name="check" size={15} />{t(a.state === "saving" ? "common.saving" : "atelier.saveAction")}
          </button>
        )}
      </header>
      <p className="sr-only" role="status" aria-live="polite">{t(`atelier.save.${a.state}` as Key)}</p>
      {a.changed.length > 0 && a.state !== "readonly" && (
        <div className="atelier-summary">
          <label className="field-label" htmlFor={`${uid}-sum`}>{t("atelier.summary")}</label>
          <input id={`${uid}-sum`} className="input" value={a.draft.summary} maxLength={300} placeholder={t("atelier.summaryHint", { files: a.changed.join(", ") })} onChange={(e) => a.setSummary(e.target.value)} />
          <p className="field-hint">{t("atelier.draftKept")}</p>
        </div>
      )}
      <AtelierNotices a={a} onCompare={showCompare} />
      <div className="owner-atelier-toolbar"><div className="atelier-tabs" role="tablist" aria-label={t("atelier.tabs")}>
        {TABS.map((k, i) => (
          <button key={k} id={`${uid}-${k}`} type="button" role="tab" aria-selected={tab === k} aria-controls={`${uid}-${k}-panel`} tabIndex={tab === k ? 0 : -1}
            className={`atelier-tab${tab === k ? " is-active" : ""}`} onClick={() => setTab(k)} onKeyDown={(e) => move(e, i)}>
            <Icon name={k === "preview" ? "eye" : k === "code" ? "terminal" : "history"} size={15} />{t(`atelier.tab.${k}` as Key)}
            {k === "code" && a.dirty && <span className="atelier-dot" aria-label={t("atelier.save.unsaved")} />}
            {k === "versions" && <span className="home-count">{cr.versions.length}</span>}
          </button>
        ))}
      </div><div className="owner-atelier-actions"><button type="button" className="btn btn-small" onClick={()=>setTab("code")}><Icon name="edit" size={15}/>{t("ownerUI.edit")}</button>{page&&<button type="button" className="btn btn-small" disabled={!cr.access.owner||a.dirty} onClick={openWorkshop} title={t("ownerUI.openWorkshop")}><Icon name="sparkle" size={15}/>{t("ownerUI.improve")}</button>}<button type="button" className="btn btn-small" onClick={openSettings} title={t("creation.settingsHint")}><Icon name="settings" size={15}/>{t("ownerUI.settings")}</button></div></div>
      <div className="atelier-panel" role="tabpanel" id={`${uid}-${tab}-panel`} aria-labelledby={`${uid}-${tab}`}>
        {empty && tab !== "versions" && <AtelierFirstVersion cr={cr} onChange={onChange} />}
        {!empty && tab === "preview" && <AtelierPreview cr={cr} a={a} onChange={onChange} onCode={() => setTab("code")} onCompare={()=>setTab("versions")} onWorkshop={openWorkshop} />}
        {/* The React draft lives inside its editor. Preserve that instance on every tab switch. */}
        {!empty && (tab === "code" || a.pageDirty) && (
          <div hidden={tab !== "code"}><AtelierCode cr={cr} a={a} /></div>
        )}
        {tab === "versions" && <AtelierVersions cr={cr} a={a} shownId={versionId ?? cr.currentVersionId} onShow={onShowVersion} onChange={onChange} compare={compare} setCompare={setCompare} />}
      </div>
    </section>
  );
}

/** The conflict, the version that arrived while editing, the version followed, a failed save (with « Réessayer »). */
function AtelierNotices({ a, onCompare }: { a: AtelierState; onCompare: (from: string, to: string) => void }) {
  const t = useT();
  const busy = a.state === "saving";
  const who = (v: { author: { kind: string; id: string; name: string } }) => v.author.kind === "bot" ? <BotName botId={v.author.id} size={18} /> : <strong>{v.author.name}</strong>;
  return (
    <>
      {a.conflict && (
        <div className="work-conflict atelier-conflict" role="alert">
          <p className="work-conflict-head"><Icon name="alert" size={16} />
            {a.conflict.file ? t("atelier.conflict.file", { file: a.conflict.file }) : a.conflict.latest ? t("atelier.conflict.version", { n: a.conflict.latest.n }) : t("creation.conflict.versionNone")}
          </p>
          {a.conflict.latest && <p className="atelier-who">{t("atelier.by")} {who(a.conflict.latest)}{a.conflict.latest.summary ? ` — ${a.conflict.latest.summary}` : ""}</p>}
          <p className="muted small">{t("atelier.conflict.explain")}</p>
          <div className="row-gap">
            {a.conflict.latest && <button type="button" className="btn btn-small" onClick={() => onCompare(a.conflict!.latest!.id, "draft")}><Icon name="eye" size={14} />{t("atelier.compareMine")}</button>}
            <button type="button" className="btn btn-small btn-accent" disabled={busy} onClick={() => void a.keepMine()}>{a.conflict.latest ? t("atelier.keepMine", { n: a.conflict.latest.n }) : t("atelier.keepMineNone")}</button>
            <button type="button" className="btn btn-small btn-ghost-danger" disabled={busy} onClick={a.discard}>{t("atelier.discard")}</button>
          </div>
        </div>
      )}
      {!a.conflict && a.arrived && (
        <div className="atelier-banner" role="status">
          <p className="atelier-banner-head"><Icon name="sparkle" size={16} />{t("atelier.arrived", { n: a.arrived.n })} {who(a.arrived)}</p>
          {a.arrived.summary && <p className="muted small">{a.arrived.summary}</p>}
          <p className="muted small">{t("atelier.arrivedExplain")}</p>
          <div className="row-gap">
            <button type="button" className="btn btn-small" onClick={() => onCompare(a.arrived!.id, "draft")}><Icon name="eye" size={14} />{t("atelier.compareMine")}</button>
            <button type="button" className="btn btn-small btn-accent" onClick={a.discard}>{t("atelier.adopt", { n: a.arrived.n })}</button>
            <button type="button" className="btn btn-small btn-ghost" onClick={a.dismissArrived}>{t("atelier.keepEditing")}</button>
          </div>
        </div>
      )}
      {a.followed && !a.arrived && (
        <p className="dest-note atelier-followed" role="status"><Icon name="info" size={14} />{t("atelier.followed", { n: a.followed.n })} {who(a.followed)}
          <button type="button" className="btn btn-small btn-ghost" onClick={a.dismissFollowed}>{t("common.close")}</button>
        </p>
      )}
      {a.error && (
        <div className="atelier-error">
          <ErrorNote>{a.error}</ErrorNote>
          <button type="button" className="btn btn-small" disabled={busy} onClick={() => void a.save()}><Icon name="refresh" size={14} />{t("cap.action.retry")}</button>
        </div>
      )}
      {a.state === "offline" && <p className="dest-note" role="status"><Icon name="plug" size={14} />{t("atelier.offline")}</p>}
    </>
  );
}
