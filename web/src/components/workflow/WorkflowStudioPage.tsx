/**
 * Workflow Studio (`?view=workflows`) — native SKLUBOT automations, n8n-like but our own code. The page: the Premium
 * Light X-Field header (Higgsfield still + its animated loop), the stat cards (actifs / exécutions du jour / en attente de
 * validation / échecs), then either the library (my workflows, « Demander à {companion} », templates, approvals waiting)
 * or one workflow open in the editor. Loaded on demand (WorkflowStudio.tsx) so the canvas library stays out of the
 * main bundle.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { WORKFLOW_TEMPLATES } from "../../../../server/src/clientshared/workflowtemplates.ts";
import { errText } from "../../api";
import { useT, type Key } from "../../i18n";
import { useStore } from "../../store";
import { Icon } from "../Icon";
import { Character } from "../Character";
import { WorkflowEditor } from "./WorkflowEditor";
import { ApprovalCard, RunStatusPill } from "./WorkflowRuns";
import { Icon3D } from "./WfIcon";
import { wfApi, type Overview, type RunView, type StoredDraft } from "./wfApi";
import "./workflow.css";

/** The header's Higgsfield loop: never under reduced motion or Save-Data, paused off-screen or in a hidden tab. */
function HeaderLoop() {
  const ref = useRef<HTMLVideoElement>(null);
  const [on, setOn] = useState(false);
  const dark = useStore((s) => s.theme) === "dark" || (typeof matchMedia !== "undefined" && useStore.getState().theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  useEffect(() => {
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const save = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    if (reduce || save) return;
    setOn(true);
  }, []);
  useEffect(() => {
    const v = ref.current;
    if (!v || !on) return;
    const io = new IntersectionObserver(([e]) => { if (e?.isIntersecting && !document.hidden) void v.play().catch(() => {}); else v.pause(); });
    io.observe(v);
    const vis = () => { if (document.hidden) v.pause(); else void v.play().catch(() => {}); };
    document.addEventListener("visibilitychange", vis);
    return () => { io.disconnect(); document.removeEventListener("visibilitychange", vis); };
  }, [on]);
  const name = dark ? "dark" : "light";
  return (
    <div className="wf-hero-bg" aria-hidden="true">
      <img src={`/xfield/xfield-${name}-1200.webp`} srcSet={`/xfield/xfield-${name}-1200.webp 1200w, /xfield/xfield-${name}-2400.webp 2400w`} sizes="100vw" alt="" decoding="async" />
      {on && <video ref={ref} className="wf-hero-video" muted playsInline loop preload="none" poster={`/xfield/xfield-${name}-1200.webp`} onCanPlay={(e) => e.currentTarget.classList.add("is-ready")}>
        <source src={`/xfield/xfield-${name}-loop.webm`} type="video/webm" />
        <source src={`/xfield/xfield-${name}-loop.mp4`} type="video/mp4" />
      </video>}
    </div>
  );
}

function StatCard({ icon, value, label, tone }: { icon: string; value: number | null; label: string; tone: string }) {
  return (
    <div className={`wf-stat is-${tone}`}>
      <Icon3D name={icon} size={44} />
      <div><strong>{value ?? "—"}</strong><span>{label}</span></div>
    </div>
  );
}

export function WorkflowStudioPage() {
  const t = useT();
  const bots = useStore((s) => s.bots);
  const setMobileNav = useStore((s) => s.setMobileNav);
  const companions = useMemo(() => Object.values(bots).filter((b) => b.kind === "agent"), [bots]);
  const [drafts, setDrafts] = useState<StoredDraft[] | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [lastRuns, setLastRuns] = useState<Record<string, RunView>>({});
  const [open, setOpen] = useState<StoredDraft | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [companionId, setCompanionId] = useState("");
  const [request, setRequest] = useState("");
  const companion = companions.find((b) => b.id === companionId) ?? companions[0] ?? null;

  const refresh = useCallback(async () => {
    try {
      const [d, o, r] = await Promise.all([wfApi.list(), wfApi.overview(), wfApi.runs()]);
      setDrafts(d.drafts); setOverview(o);
      const last: Record<string, RunView> = {};
      for (const run of r.runs) if (!last[run.workflowId]) last[run.workflowId] = run;
      setLastRuns(last);
    } catch (e) { setError(errText(e)); setDrafts((x) => x ?? []); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  // The URL may name a workflow (?view=workflows&workflow=<id>).
  useEffect(() => {
    const id = new URLSearchParams(location.search).get("workflow");
    if (id && drafts && !open) { const d = drafts.find((x) => x.draft.id === id); if (d) setOpen(d); }
  }, [drafts, open]);
  const openWorkflow = (d: StoredDraft | null) => {
    setOpen(d);
    const u = new URL(location.href);
    if (d) u.searchParams.set("workflow", d.draft.id); else u.searchParams.delete("workflow");
    history.replaceState(history.state, "", u);
  };

  async function fromTemplate(templateId: string) {
    setBusy(true); setError("");
    try { const r = await wfApi.fromTemplate(templateId, companion?.id); await refresh(); openWorkflow(r.item); }
    catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }
  async function compose() {
    if (!request.trim()) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const r = await wfApi.compose(request.trim(), companion?.id);
      setNotice(r.source === "model" ? t("wf.compose.done", { name: companion?.name ?? "" }) : t("wf.compose.template"));
      setRequest(""); await refresh(); openWorkflow(r.item);
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }
  async function blank() {
    setBusy(true); setError("");
    try {
      const id = "wf_" + crypto.randomUUID().replace(/-/g, "").slice(0, 24);
      const r = await wfApi.create({ id, ownerId: useStore.getState().user?.id ?? "", version: 1, status: "draft", name: t("wf.page.untitled"), nodes: [{ id: "start", kind: "trigger", type: "trigger.manual", label: t("wf.node.trigger.manual.label"), config: {}, position: { x: 0, y: 0 } }], edges: [] });
      await refresh(); openWorkflow(r.item);
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }
  async function remove(d: StoredDraft) {
    if (!window.confirm(t("wf.page.deleteConfirm", { name: d.draft.name ?? "" }))) return;
    try { await wfApi.remove(d.draft.id, d.revision); await refresh(); } catch (e) { setError(errText(e)); }
  }

  const active = new Set((overview?.activations ?? []).map((a) => a.workflowId));
  const s = overview?.stats;
  return (
    <section className="main wf-studio" aria-labelledby="wf-title">
      <header className="wf-hero">
        <HeaderLoop />
        <button className="btn btn-icon only-mobile wf-menu" onClick={() => setMobileNav(true)} type="button" aria-label={t("wf.page.menu")}><Icon name="menu" /></button>
        <div className="wf-hero-text">
          <h1 id="wf-title">{t("wf.page.title")} <span className="wf-badge">{t("wf.page.badge")}</span></h1>
          <p>{t("wf.page.subtitle")}</p>
        </div>
      </header>
      <div className="wf-stats" role="list" aria-label={t("wf.stats.aria")}>
        <div role="listitem"><StatCard icon="workflow" tone="lavender" value={s ? s.active : null} label={t("wf.stats.active")} /></div>
        <div role="listitem"><StatCard icon="trigger" tone="sky" value={s ? s.runsToday : null} label={t("wf.stats.runsToday")} /></div>
        <div role="listitem"><StatCard icon="approval" tone="amber" value={s ? s.pendingApprovals : null} label={t("wf.stats.pending")} /></div>
        <div role="listitem"><StatCard icon="report" tone="rose" value={s ? s.failuresToday : null} label={t("wf.stats.failures")} /></div>
      </div>
      {(error || notice) && <p className={error ? "wf-alert" : "wf-success"} role={error ? "alert" : "status"}>{error || notice}</p>}
      {open ? <WorkflowEditor key={open.draft.id} initial={open} onBack={() => { openWorkflow(null); void refresh(); }} onChanged={() => void refresh()} /> : (
        <div className="wf-library">
          <div className="wf-library-main">
            <section className="wf-card" aria-labelledby="wf-mine">
              <div className="wf-card-head">
                <h2 id="wf-mine">{t("wf.page.mine")} <span className="wf-count">{drafts?.length ?? 0}</span></h2>
                <button type="button" className="btn btn-primary btn-small" onClick={() => void blank()} disabled={busy}><Icon name="plus" size={15} /> {t("wf.page.new")}</button>
              </div>
              {drafts === null ? <p className="muted">{t("wf.page.loading")}</p> : drafts.length === 0 ? (
                <div className="wf-empty"><Icon3D name="workflow" size={96} /><p>{t("wf.page.empty")}</p></div>
              ) : (
                <ul className="wf-list">
                  {drafts.map((d) => {
                    const last = lastRuns[d.draft.id];
                    return (
                      <li key={d.draft.id} className="wf-item">
                        <button type="button" className="wf-item-open" onClick={() => openWorkflow(d)}>
                          <Icon3D name="workflow" size={40} />
                          <span className="wf-item-text">
                            <strong>{d.draft.name ?? d.draft.nodes[0]?.label}</strong>
                            <small>{t("wf.page.meta", { v: d.revision, n: d.draft.nodes.length })}</small>
                          </span>
                        </button>
                        <span className={`wf-pill ${active.has(d.draft.id) ? "is-mint" : "is-lavender"}`}>{active.has(d.draft.id) ? t("wf.state.activeShort") : t("wf.state.draft")}</span>
                        {last && <RunStatusPill status={last.status} />}
                        <button type="button" className="btn btn-icon btn-ghost" onClick={() => void remove(d)} aria-label={t("wf.page.delete", { name: d.draft.name ?? "" })}><Icon name="trash" size={15} /></button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
            <section className="wf-card" aria-labelledby="wf-templates">
              <h2 id="wf-templates">{t("wf.page.templates")}</h2>
              <ul className="wf-templates">
                {WORKFLOW_TEMPLATES.map((tp) => (
                  <li key={tp.id}>
                    <button type="button" className="wf-template" onClick={() => void fromTemplate(tp.id)} disabled={busy}>
                      <Icon3D name={tp.icon} size={52} />
                      <strong>{t(`wf.tpl.${tp.id}.title` as Key)}</strong>
                      <span>{t(`wf.tpl.${tp.id}.desc` as Key)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          </div>
          <aside className="wf-library-side">
            <section className="wf-card wf-composer" aria-labelledby="wf-compose">
              <div className="wf-composer-head">
                {companion ? <Character bot={companion} size={64} state={busy ? "working" : "idle"} interactive label={null} /> : <Icon3D name="missions" size={56} />}
                <h2 id="wf-compose">{companion ? t("wf.compose.title", { name: companion.name }) : t("wf.compose.titleNone")}</h2>
              </div>
              {companions.length > 1 && <>
                <label className="wf-field-label" htmlFor="wf-compose-bot">{t("wf.compose.companion")}</label>
                <select id="wf-compose-bot" className="input" value={companion?.id ?? ""} onChange={(e) => setCompanionId(e.target.value)}>{companions.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
              </>}
              <label className="wf-field-label" htmlFor="wf-compose-text">{t("wf.compose.label")}</label>
              <textarea id="wf-compose-text" className="input" rows={4} maxLength={2000} value={request} placeholder={t("wf.compose.placeholder")} onChange={(e) => setRequest(e.target.value)} />
              <button type="button" className="btn btn-primary" onClick={() => void compose()} disabled={busy || !request.trim()}><Icon name="sparkle" size={15} /> {companion ? t("wf.compose.button", { name: companion.name }) : t("wf.compose.buttonNone")}</button>
              <p className="wf-field-help">{t("wf.compose.note")}</p>
            </section>
            <section className="wf-card" aria-labelledby="wf-approvals">
              <h2 id="wf-approvals">{t("wf.page.approvals")} <span className="wf-count">{overview?.approvals.length ?? 0}</span></h2>
              {(overview?.approvals ?? []).length === 0 ? <div className="wf-empty is-small"><Icon3D name="approval" size={56} /><p>{t("wf.page.noApprovals")}</p></div> :
                overview!.approvals.map((a) => <ApprovalCard key={a.id} approval={a} label={a.summary.label ?? a.nodeId} onDone={() => void refresh()} />)}
            </section>
          </aside>
        </div>
      )}
    </section>
  );
}
