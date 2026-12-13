import { useEffect, useId, useState, type ReactNode } from "react";
import { api, enc, errText } from "../api";
import { tn, useT } from "../i18n";
import { relTime } from "../lib/format";
import { useStore } from "../store";
import type { Workspace, WorkspaceMember } from "../types";
import { Icon } from "./Icon";
import { ConfirmButton, ErrorNote, Loading, Toggle } from "./ui";
import type { FollowedTask, FollowUpSettings, TeamBriefSaved, TeamBriefView, TeamQuestion } from "../../../server/src/clientshared/teambrief";
import "./TeamBrief.css";
import { TeamWatchPanel } from "./TeamWatch";

/* =====================================================================================
 * Spec 09 — « Fiche objectifs et priorités » (V1-034), relance du travail en suspens (V1-032) and
 * « Décisions qui t'attendent » (V1-033), in a workspace's panel (server: teambrief.ts, teamfollowup.ts, teamask.ts).
 * ===================================================================================== */

const DAYS = [1, 2, 3, 5, 7, 10, 14, 21, 30];

/** The brief as the team reads it: « ## » headings, « - » lines, paragraphs. Plain text only (no HTML is ever made). */
function BriefText({ text }: { text: string }) {
  const blocks: { kind: "h" | "li" | "p"; text: string }[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const h = /^#{1,4}\s+(.*)$/.exec(line);
    const li = /^[-*•]\s+(.*)$/.exec(line);
    blocks.push(h ? { kind: "h", text: h[1] } : li ? { kind: "li", text: li[1] } : { kind: "p", text: line });
  }
  const out: ReactNode[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (b.kind === "li") {
      const items: string[] = [];
      while (i < blocks.length && blocks[i].kind === "li") items.push(blocks[i++].text);
      i--;
      out.push(<ul key={i} className="brief-list">{items.map((x, k) => <li key={k}>{x}</li>)}</ul>);
    } else out.push(b.kind === "h" ? <h5 key={i} className="brief-h">{b.text}</h5> : <p key={i} className="brief-p">{b.text}</p>);
  }
  return <div className="brief-text">{out}</div>;
}

export function TeamBriefPanel({ ws, meId, members }: { ws: Workspace; meId: string; members: WorkspaceMember[] | null }) {
  const t = useT();
  const tick = useStore((s) => s.workspacesTick);
  const [brief, setBrief] = useState<TeamBriefView | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [peek, setPeek] = useState<{ version: number; text: string } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const areaId = useId();
  const base = `/workspaces/${enc(ws.id)}`;
  const load = () => api<TeamBriefView>("GET", `${base}/brief`).then(setBrief, (e) => setError(errText(e)));
  useEffect(() => { void load(); }, [ws.id, tick]);

  const save = async (text: string) => {
    setError(null); setNote(null); setBusy(true);
    try {
      const r = await api<TeamBriefSaved>("PUT", `${base}/brief`, { text });
      setBrief(r.brief); setDraft(null); setPeek(null);
      setNote(r.masked ? tn("brief.masked", r.masked) : t("brief.saved"));
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  const showVersion = async (v: number) => {
    setError(null);
    try { const r = await api<{ version: number; text: string }>("GET", `${base}/brief/versions/${v}`); setPeek({ version: r.version, text: r.text }); }
    catch (e) { setError(errText(e)); }
  };

  if (!brief) return <section className="brief-card" aria-label={t("brief.title")}>{error ? <ErrorNote>{error}</ErrorNote> : <Loading />}</section>;
  const editing = draft !== null;
  const left = brief.maxChars - (draft?.length ?? 0);
  return (
    <>
      <section className="brief-card" aria-labelledby={`${areaId}-title`}>
        <header className="brief-head">
          <span className="brief-icon" aria-hidden="true"><Icon name="target" size={18} /></span>
          <div className="brief-head-text">
            <h4 id={`${areaId}-title`} className="brief-title">{t("brief.title")}</h4>
            <p className="muted small">{t("brief.intro")}</p>
          </div>
          {brief.canEdit && !editing && brief.text && (
            <button type="button" className="btn btn-small" onClick={() => { setNote(null); setDraft(brief.text); }}><Icon name="edit" size={14} /> {t("brief.edit")}</button>
          )}
        </header>
        <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
        {note && <p className="brief-note small brief-inline-ok" role="status"><Icon name="check" size={13} /> {note}</p>}

        {editing ? (
          <div className="brief-editor">
            <label htmlFor={areaId} className="sr-only">{t("brief.title")}</label>
            <textarea id={areaId} className="input brief-area" rows={14} value={draft} maxLength={brief.maxChars} onChange={(e) => setDraft(e.target.value)} placeholder={t("brief.template")} spellCheck />
            <div className="brief-editor-foot">
              <span className="muted small">{t("brief.hint")}</span>
              <span className={`small brief-count ${left < 300 ? "is-low" : ""}`}>{t("brief.count", { n: draft!.length, max: brief.maxChars })}</span>
            </div>
            <div className="row-gap">
              <button type="button" className="btn btn-small btn-primary" disabled={busy || draft === brief.text} onClick={() => void save(draft!)}>{t("common.save")}</button>
              <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => setDraft(null)}>{t("common.cancel")}</button>
            </div>
          </div>
        ) : brief.text ? (
          <>
            <BriefText text={brief.text} />
            <p className="muted small brief-meta">{t("brief.meta", { v: brief.version, name: brief.updatedByName, when: relTime(brief.updatedAt ?? Date.now()) })}</p>
          </>
        ) : (
          <div className="brief-empty">
            <p className="brief-empty-title">{t(brief.canEdit ? "brief.emptyManager" : "brief.emptyMember")}</p>
            <div className="brief-sample" aria-label={t("brief.sampleAria")}><BriefText text={t("brief.template")} /></div>
            {brief.canEdit && (
              <div className="row-gap">
                <button type="button" className="btn btn-small btn-primary" onClick={() => setDraft(t("brief.template"))}><Icon name="sparkle" size={14} /> {t("brief.useTemplate")}</button>
                <button type="button" className="btn btn-small btn-ghost" onClick={() => setDraft("")}>{t("brief.blank")}</button>
              </div>
            )}
          </div>
        )}

        {brief.versions.length > 1 && !editing && (
          <details className="brief-versions">
            <summary className="small">{t("brief.versions", { n: brief.versions.length - 1 })}</summary>
            <ul className="list">
              {brief.versions.slice(1).map((v) => (
                <li key={v.version} className="list-row small">
                  <div className="list-row-text">
                    <span className="list-row-title">{t("brief.versionLine", { v: v.version, name: v.authorName })}</span>
                    <span className="list-row-sub">{relTime(v.at)} · {tn("brief.chars", v.chars)}</span>
                  </div>
                  <button type="button" className="btn btn-small btn-ghost" onClick={() => void showVersion(v.version)}><Icon name="eye" size={14} /> {t("brief.view")}</button>
                </li>
              ))}
            </ul>
            {peek && (
              <div className="brief-peek">
                <p className="small muted">{t("brief.peek", { v: peek.version })}</p>
                <BriefText text={peek.text || "—"} />
                <div className="row-gap">
                  {brief.canEdit && <ConfirmButton className="btn btn-small" label={t("brief.restore")} confirmLabel={t("common.confirmAgain")} onConfirm={() => save(peek.text)} />}
                  <button type="button" className="btn btn-small btn-ghost" onClick={() => setPeek(null)}>{t("common.close")}</button>
                </div>
              </div>
            )}
          </details>
        )}
      </section>
      <FollowUps ws={ws} meId={meId} members={members} settings={brief.followUp} canEdit={brief.canEdit} onSettings={(followUp) => setBrief({ ...brief, followUp })} />
      <Decisions ws={ws} />
      <TeamWatchPanel ws={ws} />
    </>
  );
}

function FollowUps({ ws, meId, members, settings, canEdit, onSettings }: { ws: Workspace; meId: string; members: WorkspaceMember[] | null; settings: FollowUpSettings; canEdit: boolean; onSettings: (s: FollowUpSettings) => void }) {
  const t = useT();
  const tick = useStore((s) => s.workspacesTick);
  const [tasks, setTasks] = useState<FollowedTask[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const base = `/workspaces/${enc(ws.id)}/followup`;
  useEffect(() => { void api<{ tasks: FollowedTask[] }>("GET", `${base}/tasks`).then((r) => setTasks(r.tasks), (e) => setError(errText(e))); }, [ws.id, tick]);
  const change = async (patch: Partial<FollowUpSettings>) => {
    setError(null);
    try { onSettings(await api<FollowUpSettings>("PUT", base, patch)); } catch (e) { setError(errText(e)); }
  };
  const assign = async (taskId: string, userId: string) => {
    setError(null);
    try { setTasks((await api<{ tasks: FollowedTask[] }>("PUT", `${base}/tasks/${enc(taskId)}`, { userId: userId || null })).tasks); } catch (e) { setError(errText(e)); }
  };
  return (
    <section className="brief-card brief-sub" aria-label={t("brief.followTitle")}>
      <header className="brief-head">
        <span className="brief-icon is-warm" aria-hidden="true"><Icon name="clock" size={18} /></span>
        <div className="brief-head-text">
          <h4 className="brief-title">{t("brief.followTitle")}</h4>
          <p className="muted small">{settings.enabled ? t("brief.followOn", { n: settings.days }) : t("brief.followOff")}</p>
        </div>
        {canEdit && <Toggle checked={settings.enabled} onChange={(v) => void change({ enabled: v })} label={t("brief.followToggle")} />}
      </header>
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
      {canEdit && settings.enabled && (
        <label className="brief-delay small">
          <span>{t("brief.followDelay")}</span>
          <select className="input input-small" value={settings.days} onChange={(e) => void change({ days: Number(e.target.value) })}>
            {[...new Set([...DAYS, settings.days])].sort((a, b) => a - b).map((d) => <option key={d} value={d}>{t("brief.days", { n: d })}</option>)}
          </select>
        </label>
      )}
      {tasks && tasks.length > 0 && (
        <>
          <h5 className="brief-h">{t("brief.myTasks")}</h5>
          <ul className="list brief-tasks">
            {tasks.map((x) => (
              <li key={x.taskId} className="list-row">
                <span className={`chip brief-state state-${x.state}`}>{t(`brief.state.${x.state}` as "brief.state.running")}</span>
                <div className="list-row-text">
                  <span className="list-row-title">{x.title}</span>
                  <span className="list-row-sub">{t("brief.taskLine", { bot: x.botName, when: relTime(x.lastActivityAt) })}</span>
                </div>
                <select className="input input-small brief-assignee" aria-label={t("brief.assigneeOf", { title: x.title })} value={x.assigneeId ?? ""} onChange={(e) => void assign(x.taskId, e.target.value)}>
                  <option value="">{t("brief.me")}</option>
                  {(members ?? []).filter((m) => m.userId !== meId).map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}
                </select>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Decisions({ ws }: { ws: Workspace }) {
  const t = useT();
  const tick = useStore((s) => s.workspacesTick);
  const [list, setList] = useState<TeamQuestion[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const base = `/workspaces/${enc(ws.id)}/questions`;
  const load = () => api<{ questions: TeamQuestion[] }>("GET", base).then((r) => setList(r.questions), (e) => setError(errText(e)));
  useEffect(() => { void load(); }, [ws.id, tick]);
  const answer = async (id: string, text: string) => {
    setError(null); setBusy(id);
    try { await api("POST", `${base}/${enc(id)}/answer`, { answer: text }); setDrafts((d) => ({ ...d, [id]: "" })); await load(); }
    catch (e) { setError(errText(e)); } finally { setBusy(null); }
  };
  const open = (list ?? []).filter((x) => x.status === "pending");
  const done = (list ?? []).filter((x) => x.status !== "pending").slice(0, 5);
  return (
    <section className="brief-card brief-sub" aria-label={t("brief.qTitle")}>
      <header className="brief-head">
        <span className="brief-icon is-cool" aria-hidden="true"><Icon name="help" size={18} /></span>
        <div className="brief-head-text">
          <h4 className="brief-title">{t("brief.qTitle")} {open.length > 0 && <span className="chip brief-count-chip">{open.length}</span>}</h4>
          <p className="muted small">{t("brief.qIntro")}</p>
        </div>
      </header>
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
      {!list ? <Loading /> : open.length === 0 && done.length === 0 ? <p className="muted small brief-q-empty">{t("brief.qEmpty")}</p> : (
        <ul className="brief-questions">
          {open.map((x) => (
            <li key={x.id} className="brief-question">
              <p className="small muted">{t("brief.qFrom", { bot: x.botName, when: relTime(x.createdAt) })}</p>
              <p className="brief-q-text">{x.question}</p>
              {x.context && <p className="small muted">{x.context}</p>}
              {x.options.length > 0 && (
                <div className="brief-options">
                  {x.options.map((o) => <button key={o} type="button" className="btn btn-small" disabled={busy === x.id} onClick={() => void answer(x.id, o)}>{o}</button>)}
                </div>
              )}
              <form className="field-inline brief-answer" onSubmit={(e) => { e.preventDefault(); const v = (drafts[x.id] ?? "").trim(); if (v) void answer(x.id, v); }}>
                <input className="input" value={drafts[x.id] ?? ""} maxLength={2000} onChange={(e) => setDrafts((d) => ({ ...d, [x.id]: e.target.value }))} placeholder={t("brief.qPlaceholder")} aria-label={t("brief.qPlaceholder")} />
                <button type="submit" className="btn btn-small btn-primary" disabled={busy === x.id || !(drafts[x.id] ?? "").trim()}><Icon name="send" size={14} /> {t("brief.qSend")}</button>
              </form>
            </li>
          ))}
          {done.map((x) => (
            <li key={x.id} className="brief-question is-done">
              <p className="small muted">{t("brief.qFrom", { bot: x.botName, when: relTime(x.createdAt) })}</p>
              <p className="brief-q-text">{x.question}</p>
              <p className="small brief-inline-ok"><Icon name="check" size={13} /> {x.status === "gone" ? t("brief.qGone", { answer: x.answer }) : t("brief.qAnswered", { answer: x.answer })}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
