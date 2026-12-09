import { useState } from "react";
import { errText } from "../api";
import { useT, type Key } from "../i18n";
import { useStore } from "../store";
import { conflictOf, updateCreation } from "../lib/workApi";
import { useCreation } from "../lib/useWorkData";
import { openConversationTarget, openCreation, openMission, useWorkRoute } from "../lib/workRoute";
import type { CreationDetail, CreationStatus } from "../types";
import { CREATION_STATUSES } from "../../../server/src/missiontypes";
import { Atelier } from "./Atelier";
import { Icon } from "./Icon";
import { BotName, CreationStatusChip, KindLabel, WorkPageHead, WorkSection } from "./WorkParts";
import { copyText, ErrorNote, Loading } from "./ui";
import { XHeader, XPage } from "./XField";

/**
 * A création's page (`?view=creations&creation=<id>[&version=<id>]`, resolver `/creations/<id>[/versions/<id>]`): its
 * title, kind, status, mission and conversation of origin; its versions (author, date, summary), one of them open with
 * its files — lot C: in the Atelier (Atelier.tsx: Aperçu / Code / Versions on one editing context); « Restaurer » makes a
 * new version identical to an old one (nothing is erased); the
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
  if (embedded) return (
    <section className="main dest-page work-view creation-page is-embedded" aria-labelledby="creation-title" data-creation={cr.id}>
      <h2 id="creation-title" className="mission-embedded-title">{cr.title}</h2>
      <div className="dest-body">
        <Atelier cr={cr} onChange={c.set} versionId={shownId} onShowVersion={show} />
        <CreationHeader cr={cr} onChange={c.set} />
      </div>
    </section>
  );
  // X-Field (docs/experience/XFIELD-PAGES.md): the Higgsfield header, the title with its kind, status and agent, « Partager ».
  return (
    <XPage className="work-view creation-page" labelledBy="creation-title">
      <XHeader titleId="creation-title" title={cr.title} back={{ label: t("creation.back"), run: back }}
        lead={<span className="xf-creation-meta"><KindLabel kind={cr.kind} /><CreationStatusChip status={cr.status} /><BotName botId={cr.botId} size={24} /></span>}
        actions={<button type="button" className="btn xf-btn-soft" onClick={() => void copyText(`${location.origin}/creations/${encodeURIComponent(cr.id)}`).then((ok) => useStore.getState().showToast(t(ok ? "xf.atelier.linkCopied" : "xf.atelier.linkFailed")))}><Icon name="send" size={17} />{t("xf.atelier.share")}</button>} />
      <div className="dest-body">
        <Atelier cr={cr} onChange={c.set} versionId={shownId} onShowVersion={show} />
        <CreationHeader cr={cr} onChange={c.set} />
      </div>
    </XPage>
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
