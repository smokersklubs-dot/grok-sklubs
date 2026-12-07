import { useEffect, useRef, useState } from "react";
import { t as tr } from "../i18n";
import { api, errText } from "../api";
import { drawFrame, mediaUrl, type Story, type Visual } from "../lib/studioStory";
import type { PlanReviewState, PlanShot, StudioPlan } from "../../../server/src/studioplan";
import "./StudioPlanBoard.css";

type Action = { action: "approve" } | { action: "review"; shot: number; state: PlanReviewState | null; note?: string } | { action: "restore"; shot: number; option: number };
const money = (usd: number) => usd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " $";
const sourceKey = { user: "studio.plan.source.user", stock: "studio.plan.source.stock", graphic: "studio.plan.source.graphic", ai: "studio.plan.source.ai" } as const;
const stateKey = { accepted: "studio.plan.accept", revise: "studio.plan.revise", new: "studio.plan.newIdea" } as const;

/** The pictures of the shots (not the videos), loaded once, for the stills of the cards. */
function useStills(bot: string, story: Story) {
  const [assets, setAssets] = useState(() => new Map<string, Visual>());
  const paths = [...new Set(story.scenes.map(s => s.media).filter(m => m && !/\.(?:mp4|webm|mov)$/i.test(m)))].join("\n");
  useEffect(() => {
    let alive = true;
    for (const path of paths ? paths.split("\n") : []) {
      const img = new Image();
      img.onload = () => { if (alive) setAssets(prev => new Map(prev).set(path, img)); };
      img.src = mediaUrl(bot, path);
    }
    return () => { alive = false; };
  }, [bot, paths]);
  return assets;
}

/** The key frame of a shot (40 % into it), drawn small by the same code as the preview and the export. */
function Still({ story, assets, at, aspect }: { story: Story; assets: Map<string, Visual>; at: number; aspect: Story["aspect"] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [w, h] = aspect === "vertical" ? [108, 192] : aspect === "square" ? [160, 160] : [192, 108];
  useEffect(() => { if (ref.current) drawFrame(ref.current, story, assets, at); }, [story, assets, at]);
  return <canvas ref={ref} className="studio-plan-still" width={w * 2} height={h * 2} aria-hidden="true" />;
}

function Card({ n, shot, start, story, assets, busy, onAct, onSeek }: {
  n: number; shot: PlanShot; start: number; story: Story; assets: Map<string, Visual>; busy: boolean;
  onAct: (a: Action) => void; onSeek: (t: number) => void;
}) {
  const [note, setNote] = useState(shot.review?.note ?? "");
  const [asking, setAsking] = useState<PlanReviewState | null>(null);
  const state = shot.review?.state;
  return <li className="studio-plan-card" data-state={state ?? "open"}>
    <button type="button" className="studio-plan-still-button" onClick={() => onSeek(start + shot.seconds * 0.4)} aria-label={tr("studio.plan.seeShot", { n })}>
      <Still story={story} assets={assets} at={start + Math.min(shot.seconds * 0.4, shot.seconds - 0.05)} aspect={story.aspect} />
    </button>
    <div className="studio-plan-card-body">
      <p className="studio-plan-card-head"><b>{tr("studio.plan.shot", { n })}</b><span>{shot.seconds.toFixed(1)} s</span></p>
      {shot.narration && <p className="studio-plan-line">« {shot.narration} »</p>}
      <p className="studio-plan-visual">{shot.visual}</p>
      <p className="studio-plan-tags">
        <span className="studio-plan-tag" data-source={shot.source}>{tr(sourceKey[shot.source])}</span>
        <span className="studio-plan-tag">{shot.usd === undefined ? tr("studio.plan.free") : (shot.ceiling ? tr("studio.plan.upTo", { price: money(shot.usd) }) : money(shot.usd))}</span>
        {shot.option > 1 && <span className="studio-plan-tag">{tr("studio.plan.option", { n: shot.option })}</span>}
      </p>
      {shot.check?.length ? <p className="studio-plan-check" role="note">{tr("studio.plan.check", { numbers: shot.check.join(", ") })}</p> : null}
      {shot.quote && <details className="studio-plan-quote"><summary>{tr("studio.plan.quote")}</summary><blockquote>{shot.quote}</blockquote></details>}
      <div className="studio-plan-actions" role="group" aria-label={tr("studio.plan.answer", { n })}>
        {(["accepted", "revise", "new"] as const).map(s => <button key={s} type="button" className="btn btn-small" aria-pressed={state === s} disabled={busy}
          onClick={() => s === "accepted" ? onAct({ action: "review", shot: n, state: state === s ? null : s }) : setAsking(asking === s ? null : s)}>{tr(stateKey[s])}</button>)}
      </div>
      {asking && <div className="studio-plan-note">
        <label>{tr(asking === "revise" ? "studio.plan.noteRevise" : "studio.plan.noteNew")}
          <textarea className="input" rows={2} maxLength={500} value={note} onChange={e => setNote(e.target.value)} /></label>
        <button type="button" className="btn btn-small btn-primary" disabled={busy || (asking === "revise" && !note.trim())}
          onClick={() => { onAct({ action: "review", shot: n, state: asking, note: note.trim() || undefined }); setAsking(null); }}>{tr("studio.plan.saveNote")}</button>
      </div>}
      {state && state !== "accepted" && !asking && shot.review?.note && <p className="studio-plan-note-text">{tr(stateKey[state])} : {shot.review.note}</p>}
      {shot.options?.length ? <div className="studio-plan-options">
        <span>{tr("studio.plan.earlier")}</span>
        {shot.options.map(o => <button key={o.n} type="button" className="btn btn-small" disabled={busy} title={o.narration || o.visual}
          onClick={() => onAct({ action: "restore", shot: n, option: o.n })}>{tr("studio.plan.bringBack", { n: o.n })}</button>)}
      </div> : null}
    </div>
  </li>;
}

/**
 * « Scénario » (F18, F11): the plan of a draft made from a brief or a document, as storyboard cards (a still per shot, its
 * line, length, source and price), with Accept, « À revoir » (a note) and « Autre idée » on each card, earlier options
 * to bring back, what is missing, what it costs, and « Valider le scénario ». Nothing paid starts before that approval.
 */
export function StudioPlanBoard({ bot, name, story, version, dirty, editable, thread, onSeek, onApplied }: {
  bot: string; name: string; story: Story; version: number; dirty: boolean; editable: boolean; thread?: number;
  onSeek: (t: number) => void; onApplied: (story: Story, version: number) => void;
}) {
  const plan = story.plan as StudioPlan;
  const assets = useStills(bot, story);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [sent, setSent] = useState(false);
  const act = async (a: Action) => {
    setBusy(true); setError("");
    try {
      const r = await api<{ version: number; story: Story }>("POST", `/bots/${bot}/video-studio/plan`, { key: name.slice("artifact-video-".length), version, ...a });
      onApplied(r.story, r.version);
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  const applyNotes = async () => {
    setBusy(true); setError("");
    try { await api("POST", `/bots/${bot}/messages`, { text: tr("studio.plan.applyMessage", { title: story.title }), thread }); setSent(true); }
    catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  const paid = plan.shots.filter(s => s.source === "ai"), usd = paid.reduce((n, s) => n + (s.usd ?? 0), 0);
  const total = plan.shots.reduce((n, s) => n + s.seconds, 0);
  const missing = plan.shots.flatMap((s, i) => s.source !== "graphic" && !story.scenes[i]?.media && (s.source !== "user" || !s.media) ? [{ n: i + 1, s }] : []);
  const notes = plan.shots.filter(s => s.review && s.review.state !== "accepted").length;
  const locked = busy || dirty || !editable;
  let at = 0;
  const starts = story.scenes.map(s => { const t = at; at += s.seconds; return t; });
  return <div className="studio-panel studio-plan">
    <section className="studio-panel-group studio-plan-summary" aria-label={tr("studio.plan.summary")}>
      <p className="studio-plan-status" data-status={plan.status}>{tr(plan.status === "approved" ? "studio.plan.approved" : "studio.plan.pending")}</p>
      <p className="studio-plan-hook">« {plan.hook} »</p>
      <p className="studio-picker-hint">{tr("studio.plan.length", { count: plan.shots.length, seconds: Math.round(total), target: plan.target })}</p>
      <div className="studio-plan-cost">
        <b>{tr("studio.plan.cost")}</b>
        <span>{paid.length ? tr("studio.plan.costPaid", { count: paid.length, price: money(usd) }) : tr("studio.plan.costFree")}</span>
        {plan.presenter === "voice" && <span>{tr("studio.plan.costVoice")}</span>}
      </div>
      {plan.status === "pending" && <>
        <button type="button" className="btn btn-primary" disabled={locked} onClick={() => void act({ action: "approve" })}>{tr("studio.plan.approve")}</button>
        <p className="studio-picker-hint">{tr("studio.plan.approveHint")}</p>
      </>}
      {dirty && <p className="studio-picker-hint">{tr("studio.plan.saving")}</p>}
      {plan.assumptions?.length ? <div><b>{tr("studio.plan.assumed")}</b><ul>{plan.assumptions.map((a, i) => <li key={i}>{a}</li>)}</ul></div> : null}
      {plan.left && <p><b>{tr("studio.plan.left")}</b> {plan.left}</p>}
      {missing.length ? <div><b>{tr("studio.plan.missing")}</b><ul>{missing.map(m => <li key={m.n}>
        {tr("studio.plan.missingItem", { n: m.n, what: m.s.visual })} — {tr(m.s.source === "ai" ? "studio.plan.why.paid" : m.s.source === "stock" ? "studio.plan.why.stock" : "studio.plan.why.upload")}
      </li>)}</ul></div> : <p className="studio-picker-hint">{tr("studio.plan.nothingMissing")}</p>}
      {notes > 0 && (thread !== undefined && editable
        ? <button type="button" className="btn btn-small" disabled={busy || sent} onClick={() => void applyNotes()}>{tr(sent ? "studio.plan.notesSent" : "studio.plan.applyNotes", { count: notes })}</button>
        : <p className="studio-picker-hint">{tr("studio.plan.applyHint")}</p>)}
      {error && <p className="studio-plan-error" role="alert">{error}</p>}
    </section>
    <ol className="studio-plan-cards">
      {plan.shots.map((s, i) => <Card key={i + ":" + s.option} n={i + 1} shot={s} start={starts[i] ?? 0} story={story} assets={assets}
        busy={locked} onAct={a => void act(a)} onSeek={onSeek} />)}
    </ol>
  </div>;
}
