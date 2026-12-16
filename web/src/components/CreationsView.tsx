import { useEffect, useState, type FormEvent } from "react";
import { errText } from "../api";
import { createCreation } from "../lib/workApi";
import { useT, type Key } from "../i18n";
import { primaryBot, useStore } from "../store";
import { activeFilters, CREATION_KIND_ICON, filterCreations, fileSource, NO_CREATION_FILTER, PERIODS, type CreationFilter, type Period } from "../lib/missionView";
import { useCreationCatalogue, useMissionList } from "../lib/useWorkData";
import { openCreation, useWorkRoute } from "../lib/workRoute";
import { relTime } from "../lib/format";
import type { CreationKind, CreationStatus, CreationSummary } from "../types";
import { CREATION_KINDS, CREATION_STATUSES, CREATION_GROUPS, type CreationGroup } from "../../../server/src/missiontypes";
import { ArtifactStart } from "./ArtifactStart";
import { SharedArtifacts } from "./SharedArtifacts";
import { mayLeaveAllArtifacts } from "../lib/reactArtifact";
import { CreationPage } from "./CreationPage";
import { DestinationHeader } from "./DestinationNav";
import { LiveDocsView } from "./LiveDocs";
import { OwnerKpis } from "./OwnerOverview";
import { Icon, type IconName } from "./Icon";
import { BotName, CreationStatusChip, FilterSelect, KindLabel, SearchField } from "./WorkParts";
import { Empty, ErrorNote, IconButton, Loading, useTick } from "./ui";
import "./Work.css";
import "./OwnerPages.css";

/**
 * The « Créations » destination (docs/experience/MISSIONS-CREATIONS.md): the catalogue of results — documents, code,
 * pages, artifacts, pictures, videos… — each with its kind, status, current version and mission, a thumbnail when its
 * current version has a picture, a video or a page. Filters: mission, agent, kind, status, date; and words. A card opens
 * the création's page (`?view=creations&creation=<id>`, resolver `/creations/<id>`). The shared documents (LiveDocs)
 * stay a tab of this destination.
 */
export function CreationsView() {
  const open = useWorkRoute((s) => s.creation);
  const version = useWorkRoute((s) => s.version);
  const [docs, setDocs] = useState(false);
  if (open) return <CreationPage key={open} id={open} versionId={version} />;
  return docs ? <LiveDocsView onBack={() => setDocs(false)} /> : <CreationCatalogue onDocs={() => setDocs(true)} />;
}

function CreationCatalogue({ onDocs }: { onDocs: () => void }) {
  const t = useT();
  const bots = useStore((s) => s.bots);
  const online = useStore((s) => s.online);
  const missions = useMissionList();
  const [filter, setFilter] = useState<CreationFilter>(NO_CREATION_FILTER);
  const [offset, setOffset] = useState(0);
  const [group, setGroup] = useState<CreationGroup>("all");
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(filter.q.trim()), 200);
    return () => window.clearTimeout(timer);
  }, [filter.q]);
  const list = useCreationCatalogue({
    botId: filter.botId ?? undefined, kind: filter.kind ?? undefined,
    missionId: filter.missionId ?? undefined, status: filter.status ?? undefined,
    period: filter.period, q: search, group, offset, limit: 100,
  });
  const now = useTick(60_000);
  const result = list.data;
  const all = result?.creations ?? [];
  const stats = result?.stats;
  const total = stats?.total ?? all.length;
  // Older servers and development fixtures supply only the array.
  const shown = stats?.groups ? all : inGroup(stats ? all : filterCreations(all, filter, now), group);
  const set = (p: Partial<CreationFilter>) => {
    setOffset(0);
    setFilter((f) => ({ ...f, ...p }));
  };
  const clearFilters = () => {
    setGroup("all");
    setSearch("");
    set(NO_CREATION_FILTER);
  };
  const botIds = result?.botIds ?? [...new Set(all.map((c) => c.botId))];
  const missionIds = new Set(result?.missionIds ?? all.map((c) => c.missionId).filter(Boolean));
  const missionOptions = (missions.data ?? []).filter((m) => missionIds.has(m.id)).map((m) => ({ value: m.id, label: m.title }));

  return (
    <section className="main dest-page work-view creations-view" aria-labelledby="creations-title">
      <DestinationHeader titleId="creations-title" title={t("dest.creations")} badge={t("creations.badge")} lead={t("creations.lead")} actions={<>
        <IconButton icon="refresh" label={t("creations.refresh")} onClick={list.reload} />
        <ArtifactStart onDocs={onDocs} />
        <button type="button" className="btn" onClick={() => useStore.getState().openModal({ kind: "videoStudio" })} disabled={!Object.keys(bots).length}><Icon name="play" size={15} />{t("studio.create")}</button>
        <button type="button" className="btn" onClick={() => setCreating(true)} disabled={!Object.keys(bots).length} aria-expanded={creating}><Icon name="plus" size={15} />{t("creations.new")}</button>
      </>} />
      <div className="dest-body">
        <OwnerKpis page="creations" items={[
          { icon: "layers", label: t("dest.creations"), value: list.data ? total : null, tone: "violet" },
          { icon: "edit", label: t("creation.status.draft"), value: list.data ? stats?.draft ?? all.filter((c) => c.status === "draft").length : null, tone: "warn", onClick: () => set({ status: "draft" }) },
          { icon: "eye", label: t("creation.status.review"), value: list.data ? stats?.review ?? all.filter((c) => c.status === "review").length : null, tone: "violet", onClick: () => set({ status: "review" }) },
          { icon: "check", label: t("creation.status.published"), value: list.data ? stats?.published ?? all.filter((c) => c.status === "published" || c.status === "approved").length : null, tone: "ok", onClick: () => set({ status: "published" }) },
        ]} />
        <SharedArtifacts />
        {creating && <NewCreation onClose={() => setCreating(false)} />}
        <div className="segmented creation-groups" role="group" aria-label={t("creations.groupLabel")}>
          {(Object.keys(CREATION_GROUPS) as CreationGroup[]).map((g) => <button key={g} type="button" aria-pressed={group === g} className={group === g ? "is-active" : ""} onClick={() => { setGroup(g); setOffset(0); }}>{t(`creations.group.${g}` as Key)} <span className="inbox-tab-n">{stats?.groups?.[g] ?? inGroup(all, g).length}</span></button>)}
        </div>
        <div className="work-toolbar">
          <div className="work-filters">
            <SearchField value={filter.q} onChange={(q) => set({ q })} label={t("creations.search")} />
            <FilterSelect label={t("creations.filter.mission")} value={filter.missionId ?? ""} options={[{ value: "none", label: t("creations.noMission") }, ...missionOptions]} onChange={(v) => set({ missionId: v || null })} />
            <FilterSelect label={t("missions.filter.agent")} value={filter.botId ?? ""} options={botIds.map((id) => ({ value: id, label: bots[id]?.name ?? t("common.removedBot") }))} onChange={(v) => set({ botId: v || null })} />
            <FilterSelect label={t("creations.filter.kind")} value={filter.kind ?? ""} options={CREATION_KINDS.map((k) => ({ value: k, label: t(`creation.kind.${k}` as Key) }))} onChange={(v) => set({ kind: (v || null) as CreationKind | null })} />
            <FilterSelect label={t("creations.filter.status")} value={filter.status ?? ""} options={CREATION_STATUSES.map((s) => ({ value: s, label: t(`creation.status.${s}` as Key) }))} onChange={(v) => set({ status: (v || null) as CreationStatus | null })} />
            <FilterSelect label={t("creations.filter.date")} value={filter.period === "all" ? "" : filter.period} options={PERIODS.filter((p) => p !== "all").map((p) => ({ value: p, label: t(`creations.period.${p}` as Key) }))} onChange={(v) => set({ period: (v || "all") as Period })} />
            {(activeFilters(filter) > 0 || group !== "all") && <button type="button" className="btn btn-small btn-ghost" onClick={clearFilters}>{t("work.filter.clear")}</button>}
          </div>
        </div>

        {!online && <p className="home-offline" role="status"><Icon name="alert" size={16} /><span>{list.loadedAt ? t("home.offlineSince", { time: relTime(list.loadedAt, now) }) : t("home.offline")}</span></p>}
        {list.error && <div className="home-error"><ErrorNote>{list.error}</ErrorNote><button type="button" className="btn btn-small" onClick={list.reload}>{t("cap.action.retry")}</button></div>}
        {list.loading && !list.data && <Loading label={t("creations.loading")} />}
        {list.data && total === 0 && (
          <div className="work-empty">
            <Empty icon="layers" title={t("creations.emptyTitle")}>{t("creations.emptyText")}</Empty>
            <button type="button" className="btn btn-small btn-ghost" onClick={onDocs}><Icon name="file" size={15} />{t("creations.openDocs")}</button>
          </div>
        )}
        {list.data && total > 0 && shown.length === 0 && offset === 0 && (
          <div className="work-empty">
            <Empty icon="search" title={t("creations.noMatch")}>{t("work.noMatchText")}</Empty>
            <button type="button" className="btn btn-small btn-ghost" onClick={clearFilters}>{t("work.filter.clear")}</button>
          </div>
        )}
        {shown.length > 0 && <ul className="creation-grid" aria-label={t("dest.creations")}>{shown.map((c) => <li key={c.id}><CreationCard c={c} now={now} missionTitle={missions.data?.find((m) => m.id === c.missionId)?.title} /></li>)}</ul>}
        {result && (offset > 0 || result.matches > result.limit) && (
          <div className="work-toolbar">
            <button type="button" className="btn btn-small" disabled={list.loading || !offset} onClick={() => setOffset(Math.max(0, offset - result.limit))}>{t("find.prev")}</button>
            <span className="muted small" role="status">{shown.length ? offset + 1 : 0}–{shown.length ? offset + shown.length : 0} / {result.matches}</span>
            <button type="button" className="btn btn-small" disabled={list.loading || offset + result.limit >= result.matches} onClick={() => setOffset(offset + result.limit)}>{t("find.next")}</button>
          </div>
        )}
      </div>
    </section>
  );
}

/** The kind tabs of the Pixel Close Créations page (mockups-claude-design/06-creations-liste.png). */
const inGroup = (list: CreationSummary[], g: CreationGroup) => { const kinds = CREATION_GROUPS[g]; return kinds ? list.filter((c) => kinds.includes(c.kind)) : list; };

/** « Nouvelle création »: the existing POST /creations (title, agent, kind), then its page opens. */
function NewCreation({ onClose }: { onClose: () => void }) {
  const t = useT();
  const bots = useStore((s) => s.bots);
  const first = primaryBot(bots)?.id ?? Object.keys(bots)[0] ?? "";
  const [title, setTitle] = useState("");
  const [botId, setBotId] = useState(first);
  const [kind, setKind] = useState<CreationKind>("document");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !botId) return;
    setBusy(true); setError(null);
    try { const c = await createCreation({ botId, title: title.trim(), kind }); onClose(); openCreation(c.id); }
    catch (err) { setError(errText(err)); } finally { setBusy(false); }
  };
  return (
    <form className="home-section creation-new" onSubmit={submit} aria-label={t("creations.new")}>
      <label className="field"><span>{t("creations.newTitle")}</span><input className="input" value={title} autoFocus required maxLength={200} placeholder={t("creations.newTitleHint")} onChange={(e) => setTitle(e.target.value)} /></label>
      <label className="field"><span>{t("creations.newAgent")}</span><select className="input" value={botId} onChange={(e) => setBotId(e.target.value)}>{Object.values(bots).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
      <label className="field"><span>{t("creations.newKind")}</span><select className="input" value={kind} onChange={(e) => setKind(e.target.value as CreationKind)}>{CREATION_KINDS.map((k) => <option key={k} value={k}>{t(`creation.kind.${k}` as Key)}</option>)}</select></label>
      <div className="creation-new-actions">
        <button type="submit" className="btn btn-primary" disabled={busy || !title.trim() || !botId}>{t("creations.create")}</button>
        <button type="button" className="btn btn-ghost" onClick={onClose}>{t("creations.cancel")}</button>
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
    </form>
  );
}

/** A thumbnail of the current version when it has a picture (or a render of one); the kind's icon otherwise. */
export const CREATION_ART: Partial<Record<CreationKind, string>> = {
  code: "web", app: "apps", artifact: "layers", page: "web", image: "image", video: "video",
};

function CreationThumb({ c }: { c: CreationSummary }) {
  const [failed, setFailed] = useState(false);
  const [artFailed, setArtFailed] = useState(false);
  const art = c.cover?.media === "video" ? "video" : c.cover?.media === "page" ? "web" : CREATION_ART[c.kind];
  const src = c.cover && c.cover.media === "image" ? fileSource(c.botId, c.id, c.cover) : null;
  const icon: IconName = c.cover?.media === "video" ? "film" : c.cover?.media === "page" ? "globe" : (CREATION_KIND_ICON[c.kind] as IconName);
  return (
    <span className={`creation-thumb is-${c.kind}`} aria-hidden="true">
      {src && !failed ? <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} /> : art && !artFailed ? <img className="xfield-thumb-art" src={`/xfield/icons/${art}-192.webp`} alt="" loading="lazy" decoding="async" onError={() => setArtFailed(true)} /> : <Icon name={icon} size={26} />}
    </span>
  );
}

export function CreationCard({ c, now, missionTitle }: { c: CreationSummary; now: number; missionTitle?: string }) {
  const t = useT();
  const account = useStore((s) => s.user?.id);
  const open = () => {
    if (!c.workshopToken) return openCreation(c.id);
    const s = useStore.getState();
    if (s.user?.id !== account || !s.bots[c.botId]) return;
    if (s.selectedId !== c.botId && !mayLeaveAllArtifacts(open)) return;
    s.selectBot(c.botId);
    if (useStore.getState().selectedId === c.botId) s.showArtifact({ token: c.workshopToken, botId: c.botId, title: c.title });
  };
  return (
    <button type="button" className="work-card creation-card" onClick={open} data-creation={c.id}>
      <CreationThumb c={c} />
      <span className="creation-card-body">
        <span className="work-card-title">{c.title}</span>
        <span className="work-card-meta">
          <KindLabel kind={c.kind} />
          <CreationStatusChip status={c.status} />
        </span>
        <span className="work-card-meta">
          <BotName botId={c.botId} size={18} />
          <span className="work-meta-item">{c.versionCount ? t("creations.version", { n: c.versionCount }) : t("creations.noVersion")}</span>
        </span>
        {missionTitle && <span className="work-meta-item creation-card-mission"><Icon name="target" size={13} /><span className="truncate">{missionTitle}</span></span>}
        <span className="work-card-when">{t("missions.updated", { time: relTime(c.updatedAt, now) })}</span>
      </span>
    </button>
  );
}
