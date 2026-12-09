import { useState } from "react";
import { errText } from "../api";
import { tn, useT, type Key } from "../i18n";
import { useStore } from "../store";
import { conflictOf, restoreCreationVersion, updateCreation } from "../lib/workApi";
import { useCreation } from "../lib/useWorkData";
import { openConversationTarget, openCreation, openMission, useWorkRoute } from "../lib/workRoute";
import { dateTime, relTime } from "../lib/format";
import type { CreationDetail, CreationStatus, CreationVersion } from "../types";
import { CREATION_STATUSES } from "../../../server/src/missiontypes";
import { CreationVersionView } from "./CreationVersion";
import { Icon } from "./Icon";
import { BotName, CreationStatusChip, KindLabel, WorkPageHead, WorkSection } from "./WorkParts";
import { ErrorNote, Loading, useTick } from "./ui";

/**
 * A création's page (`?view=creations&creation=<id>[&version=<id>]`, resolver `/creations/<id>[/versions/<id>]`): its
 * title, kind, status, mission and conversation of origin; its versions (author, date, summary), one of them open with
 * its files (CreationVersion.tsx); « Restaurer » makes a new version identical to an old one (nothing is erased); the
 * status changes with the revision the page shows. A newer version or revision from someone else (a bot working, another
 * member) is never overwritten: the server refuses (409) and the page says what changed and lets the person go on.
 * `embedded`: inside a conversation on a phone (« Résultat »).
 */
export function CreationPage({ id, versionId, embedded = false }: { id: string; versionId: string | null; embedded?: boolean }) {
  const t = useT();
  const c = useCreation(id);
  const [localVersion, setLocalVersion] = useState<string | null>(null);
  const back = () => openCreation(null);
  if (!c.data) {
    return (
      <section className={`main dest-page work-view creation-page${embedded ? " is-embedded" : ""}`} aria-labelledby="creation-title">
        {!embedded && <WorkPageHead backLabel={t("creation.back")} onBack={back} titleId="creation-title" title={t("dest.creations")} />}
        <div className="dest-body">
          {c.loading && <Loading label={t("creations.loading")} />}
          {c.error && <div className="work-empty"><ErrorNote>{c.error}</ErrorNote><div className="row-gap"><button type="button" className="btn btn-small" onClick={c.reload}>{t("cap.action.retry")}</button></div></div>}
        </div>
      </section>
    );
  }
  const cr = c.data;
  // The version shown: the one in the address, else the current one. Embedded pages keep their own choice.
  const shownId = (embedded ? localVersion : versionId) ?? cr.currentVersionId;
  const show = (vid: string) => (embedded ? setLocalVersion(vid) : useWorkRoute.setState({ version: vid }));
  return (
    <section className={`main dest-page work-view creation-page${embedded ? " is-embedded" : ""}`} aria-labelledby="creation-title" data-creation={cr.id}>
      {embedded ? <h2 id="creation-title" className="mission-embedded-title">{cr.title}</h2> : (
        <WorkPageHead backLabel={t("creation.back")} onBack={back} titleId="creation-title" title={cr.title}>
          <KindLabel kind={cr.kind} />
          <CreationStatusChip status={cr.status} />
          <BotName botId={cr.botId} />
        </WorkPageHead>
      )}
      <div className="dest-body">
        <CreationHeader cr={cr} onChange={c.set} />
        <WorkSection id="version" icon="eye" title={shownId ? t("creation.versionN", { n: cr.versions.find((v) => v.id === shownId)?.n ?? "?" }) : t("creation.preview")}>
          {shownId ? <CreationVersionView creationId={cr.id} botId={cr.botId} versionId={shownId} /> : <p className="muted">{t("creations.noVersion")}</p>}
        </WorkSection>
        <CreationVersions cr={cr} shownId={shownId} onShow={show} onChange={c.set} />
      </div>
    </section>
  );
}

/** Kind, status (changed with the revision shown), mission and the conversation it came from. */
function CreationHeader({ cr, onChange }: { cr: CreationDetail; onChange: (c: CreationDetail) => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<{ wanted: CreationStatus; latest: CreationDetail } | null>(null);
  const origin = cr.versions.find((v) => v.origin)?.origin ?? cr.links.find((l) => l.target)?.target ?? null;
  const setStatus = async (status: CreationStatus, rev: number) => {
    setBusy(true); setError(null);
    try { onChange(await updateCreation(cr.id, { status, expectedRev: rev })); setConflict(null); }
    catch (e) {
      const c = conflictOf(e);
      if (c?.code === "revision_conflict" && c.creation) { onChange(c.creation); setConflict({ wanted: status, latest: c.creation }); }
      else setError(errText(e));
    } finally { setBusy(false); }
  };
  return (
    <WorkSection id="about" icon="info" title={t("creation.about")}>
      {conflict && (
        <div className="work-conflict" role="alert">
          <p className="work-conflict-head"><Icon name="alert" size={16} />{t("creation.conflict.status", { status: t(`creation.status.${conflict.latest.status}` as Key) })}</p>
          <div className="row-gap">
            <button type="button" className="btn btn-small btn-accent" disabled={busy} onClick={() => void setStatus(conflict.wanted, conflict.latest.rev)}>{t("creation.conflict.reapply", { status: t(`creation.status.${conflict.wanted}` as Key) })}</button>
            <button type="button" className="btn btn-small btn-ghost" onClick={() => setConflict(null)}>{t("creation.conflict.keep")}</button>
          </div>
        </div>
      )}
      <dl className="work-facts">
        <div><dt>{t("creations.filter.kind")}</dt><dd><KindLabel kind={cr.kind} /></dd></div>
        <div><dt>{t("creations.filter.status")}</dt><dd>
          {cr.access.canEdit ? (
            <label className="creation-status-edit">
              <span className="sr-only">{t("creation.changeStatus")}</span>
              <select className="input input-small" value={cr.status} disabled={busy} onChange={(e) => void setStatus(e.target.value as CreationStatus, cr.rev)}>
                {CREATION_STATUSES.map((s) => <option key={s} value={s}>{t(`creation.status.${s}` as Key)}</option>)}
              </select>
            </label>
          ) : <CreationStatusChip status={cr.status} />}
        </dd></div>
        <div><dt>{t("creation.mission")}</dt><dd>{cr.missionId ? <button type="button" className="link" onClick={() => openMission(cr.missionId)}>{t("creation.openMission")}</button> : t("creations.noMission")}</dd></div>
        <div><dt>{t("creation.origin")}</dt><dd>{origin ? <button type="button" className="link" onClick={() => { if (!openConversationTarget(origin)) useStore.getState().showToast(t("work.cannotOpen")); }}>{t("creation.openOrigin")}</button> : t("mission.none")}</dd></div>
        <div><dt>{t("mission.responsible")}</dt><dd><BotName botId={cr.botId} /></dd></div>
        {cr.sources.length > 0 && <div><dt>{t("creation.sources")}</dt><dd className="creation-sources">{cr.sources.map((s) => s.kind === "url" ? <a key={s.ref} href={s.ref} target="_blank" rel="noopener noreferrer">{s.title || s.ref}</a> : <span key={s.ref}>{s.title || s.ref}</span>)}</dd></div>}
      </dl>
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
    </WorkSection>
  );
}

/** The versions, newest first: author, date, summary; open one; restore an older one as a new version. */
function CreationVersions({ cr, shownId, onShow, onChange }: { cr: CreationDetail; shownId: string | null; onShow: (id: string) => void; onChange: (c: CreationDetail) => void }) {
  const t = useT();
  const now = useTick(60_000);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<{ from: CreationVersion; latest: CreationVersion | null } | null>(null);
  const restore = async (v: CreationVersion, base: string | null) => {
    setBusy(v.id); setError(null);
    try { const r = await restoreCreationVersion(cr.id, v.id, base); onChange(r.creation); onShow(r.version.id); setConflict(null); useStore.getState().showToast(t("creation.restored", { n: v.n, m: r.version.n })); }
    catch (e) {
      const c = conflictOf(e);
      if (c?.code === "version_conflict") setConflict({ from: v, latest: c.latest });
      else setError(errText(e));
    } finally { setBusy(null); }
  };
  return (
    <WorkSection id="versions" icon="history" title={t("creation.versions")} count={cr.versions.length}>
      {conflict && (
        <div className="work-conflict" role="alert">
          <p className="work-conflict-head"><Icon name="alert" size={16} />{conflict.latest ? t("creation.conflict.version", { n: conflict.latest.n, who: conflict.latest.author.name }) : t("creation.conflict.versionNone")}</p>
          <div className="row-gap">
            {conflict.latest && <button type="button" className="btn btn-small" onClick={() => onShow(conflict.latest!.id)}>{t("creation.conflict.see", { n: conflict.latest.n })}</button>}
            <button type="button" className="btn btn-small btn-accent" disabled={!!busy} onClick={() => void restore(conflict.from, conflict.latest?.id ?? null)}>{t("creation.conflict.restoreAnyway", { n: conflict.from.n })}</button>
            <button type="button" className="btn btn-small btn-ghost" onClick={() => setConflict(null)}>{t("common.cancel")}</button>
          </div>
        </div>
      )}
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
      {cr.versions.length ? (
        <ol className="version-list">
          {cr.versions.map((v) => {
            const current = v.id === cr.currentVersionId;
            return (
              <li key={v.id} className={`version-row${v.id === shownId ? " is-shown" : ""}`}>
                <button type="button" className="version-open" onClick={() => onShow(v.id)} aria-current={v.id === shownId ? "true" : undefined}>
                  <span className="version-n">v{v.n}</span>
                  <span className="version-text-col">
                    <span className="version-summary">{v.summary || t("creation.noSummary")}</span>
                    <span className="home-row-meta">
                      {v.author.kind === "bot" ? <BotName botId={v.author.id} size={16} /> : <span>{v.author.name}</span>} · <time dateTime={new Date(v.createdAt).toISOString()} title={dateTime(v.createdAt)}>{relTime(v.createdAt, now)}</time>
                      {v.files.length > 0 && <> · {tn("creation.files", v.files.length)}</>}
                    </span>
                  </span>
                  {current && <span className="status-chip is-info"><Icon name="star" size={13} />{t("creation.current")}</span>}
                </button>
                {!current && cr.access.canEdit && (
                  <button type="button" className="btn btn-small btn-ghost" disabled={!!busy} onClick={() => void restore(v, cr.currentVersionId)}>
                    <Icon name="undo" size={14} />{t("creation.restore")}
                  </button>
                )}
              </li>
            );
          })}
        </ol>
      ) : <p className="muted">{t("creations.noVersion")}</p>}
    </WorkSection>
  );
}
