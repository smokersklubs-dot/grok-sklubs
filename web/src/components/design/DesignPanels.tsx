/**
 * Design Studio — the right-hand panels other than the properties:
 *  - Agent: the free local assistant (contrast, tidy, canvas bounds, apply the design system) and the proposals of
 *    the owner's bots (tool design_propose). Each proposal shows its diff (before → after) and a preview next to the
 *    current page; the owner accepts (a new version) or rejects. Nothing is applied without that click.
 *  - Versions: every saved version (who made it, when, « Création » render), preview and restore.
 *  - Export: PNG, SVG, PDF, HTML, PPTX — the file is checked by the server and the check is shown (format, size).
 *  - Image: the free path first (upload, the Higgsfield art of the house), then the OPTIONAL paid picture.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useStore } from "../../store";
import { tn, useT, type Key } from "../../i18n";
import { designIdFromAddress } from "../../lib/designRoute";
import { openDesignVideoMedia } from "../../lib/videoMediaHandoff";
import { openSocialMedia } from "../../lib/socialProjectHandoff";
import { Character } from "../Character";
import { DesignMascot } from "./DesignMascot";
import { DesignImagePanel } from "./DesignImagePanel";
import { useDesignApi, errText, type DesignFull, type DesignVersion, type Proposal } from "./designApi";
import { pageSvg } from "./designSvg.ts";
import type { DesignDocData, DesignNode } from "./designModel.ts";
import type { StudioDef, SystemTokens } from "./designTemplates.ts";

export type PanelId = "props" | "agent" | "versions" | "export" | "image";
interface Props {
  panel: Exclude<PanelId, "props">; design: DesignFull; doc: DesignDocData; pageId: string; dirty: boolean; studio: StudioDef; tokens: SystemTokens;
  onSave: () => Promise<void>; onAdd: (n: DesignNode) => void; onReplaced: (d: DesignFull) => void; onBot: (botId: string | null) => void;
}

export const svgSrc = (doc: DesignDocData, page = 0) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(pageSvg(doc, page))}`;
const isColor = (v?: string) => !!v && /^#[0-9a-f]{3,8}$/i.test(v);

function SaveFirst({ onSave }: { onSave: () => Promise<void> }) {
  const t = useT();
  return <div className="ds-note is-warn" role="status"><p>{t("design.saveFirst")}</p><button type="button" className="ds-btn is-primary" onClick={() => void onSave()}>{t("design.save")}</button></div>;
}

function AgentPanel({ design, doc, pageId, dirty, onSave, onReplaced, onBot }: Props) {
  const t = useT();
  const designApi=useDesignApi();
  const bots = useStore((s) => s.bots);
  const own = Object.values(bots).filter((b) => b.kind === "agent");
  const [list, setList] = useState<Proposal[]>([]);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const [mood, setMood] = useState<"idle" | "working" | "happy" | "waiting">("idle");
  const refresh = useCallback(() => designApi.proposals(design.id).then(setList).catch(() => setList([])), [design.id, designApi]);
  useEffect(() => { void refresh(); }, [refresh, design.version]);
  const page = doc.pages.findIndex((p) => p.id === pageId);

  const run = async (kind: string) => {
    setBusy(kind); setMood("working"); setNote("");
    try {
      const p = await designApi.assist(design.id, kind, pageId, design.systemId || "sklubot");
      setNote(p ? tn("design.agent.proposed", p.diff.length) : t("design.agent.nothing"));
      setMood(p ? "waiting" : "happy");
      await refresh();
    } catch (e) { setNote(errText(t, e)); setMood("idle"); } finally { setBusy(""); }
  };
  const decide = async (p: Proposal, ok: boolean) => {
    setBusy(p.id);
    try {
      if (ok) { const r = await designApi.accept(p.id); onReplaced(r.design); setNote(t("design.agent.accepted", { n: r.design.version })); setMood("happy"); }
      else { await designApi.reject(p.id); setNote(t("design.agent.rejected")); setMood("idle"); }
      await refresh();
    } catch (e) { setNote(errText(t, e)); } finally { setBusy(""); }
  };

  return (
    <div className="ds-agent">
      <DesignMascot mood={mood} text={note || t("design.agent.intro")} />
      {dirty && <SaveFirst onSave={onSave} />}
      <h3 className="ds-h3">{t("design.agent.local")} <span className="ds-pill is-ok">{t("design.free")}</span></h3>
      <div className="ds-grid2">
        {(["contrast", "tidy", "bounds", "system"] as const).map((k) => (
          <button key={k} type="button" className="ds-btn" disabled={!!busy || dirty} aria-busy={busy === k} onClick={() => void run(k)}>{t(`design.assist.${k}` as Key)}</button>
        ))}
      </div>
      <h3 className="ds-h3">{t("design.agent.bots")}</h3>
      <label className="ds-field"><span className="ds-label">{t("design.agent.link")}</span>
        <select className="ds-input" value={design.botId ?? ""} onChange={async (e) => { const v = e.target.value || null; try { await designApi.setBot(design.id, v); onBot(v); } catch (err) { setNote(errText(t, err)); } }}>
          <option value="">{t("design.agent.link.none")}</option>
          {own.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
      </label>
      <p className="ds-muted">{design.botId ? t("design.agent.linked", { name: bots[design.botId]?.name ?? "", title: design.title }) : t("design.agent.howto", { title: design.title })}</p>
      <h3 className="ds-h3">{t("design.agent.proposals")} <span className="ds-count">{list.filter((p) => p.status === "pending").length}</span></h3>
      {!list.length && <p className="ds-muted">{t("design.agent.none")}</p>}
      <ul className="ds-proposals">
        {list.map((p) => {
          const bot = p.authorBot ? bots[p.authorBot] : null;
          const summary = p.summary.startsWith("assist:") ? t(`design.assist.${p.summary.split(":")[1]}` as Key) : p.summary;
          return (
            <li key={p.id} className={`ds-proposal is-${p.status}`}>
              <div className="ds-proposal-head">
                {bot ? <Character bot={bot} size={32} state={p.status === "pending" ? "waiting" : "idle"} label={null} /> : <span className="ds-avatar" aria-hidden="true">✦</span>}
                <div><strong>{bot?.name ?? t("design.agent.assistant")}</strong><br /><span>{summary}</span></div>
                <span className={`ds-pill is-${p.status === "pending" ? "warn" : p.status === "accepted" ? "ok" : "soft"}`}>{t(`design.proposal.${p.status}` as Key)}</span>
              </div>
              <table className="ds-diff">
                <caption className="ds-sr">{t("design.diff.caption")}</caption>
                <thead><tr><th scope="col">{t("design.diff.element")}</th><th scope="col">{t("design.diff.before")}</th><th scope="col">{t("design.diff.after")}</th></tr></thead>
                <tbody>
                  {p.diff.slice(0, 30).map((d, i) => (
                    <tr key={i}>
                      <th scope="row">{d.target}{d.field && <small> · {d.field}</small>}{d.kind !== "update" && <small> · {t(`design.diff.${d.kind}` as Key)}</small>}</th>
                      <td>{isColor(d.before) && <i className="ds-dot" style={{ background: d.before }} />}{d.before ?? "—"}</td>
                      <td>{isColor(d.after) && <i className="ds-dot" style={{ background: d.after }} />}{d.after ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {p.diff.length > 30 && <p className="ds-muted">{tn("design.diff.more", p.diff.length - 30)}</p>}
              {p.preview && (
                <div className="ds-compare">
                  <figure><img src={svgSrc(doc, Math.max(0, page))} alt="" /><figcaption>{t("design.diff.before")}</figcaption></figure>
                  <figure><img src={svgSrc(p.preview, Math.max(0, p.preview.pages.findIndex((x) => x.id === p.pageId)))} alt="" /><figcaption>{t("design.diff.after")}</figcaption></figure>
                </div>
              )}
              {p.status === "pending" && (
                <div className="ds-row-actions">
                  <button type="button" className="ds-btn is-primary" disabled={!!busy || dirty} onClick={() => void decide(p, true)}>{t("design.proposal.accept")}</button>
                  <button type="button" className="ds-btn" disabled={!!busy} onClick={() => void decide(p, false)}>{t("design.proposal.reject")}</button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function VersionsPanel({ design, dirty, onSave, onReplaced }: Props) {
  const t = useT();
  const designApi=useDesignApi();
  const [list, setList] = useState<DesignVersion[]>([]);
  const [shown, setShown] = useState<{ n: number; doc: DesignDocData } | null>(null);
  const [msg, setMsg] = useState("");
  useEffect(() => { designApi.versions(design.id).then(setList).catch(() => setList([])); }, [design.id, design.version, designApi]);
  const author = (a: string) => (a === "owner" ? t("design.version.owner") : a === "assistant" ? t("design.agent.assistant") : a.replace(/^agent:/, ""));
  return (
    <div>
      {dirty && <SaveFirst onSave={onSave} />}
      {msg && <p className="ds-note" role="status">{msg}</p>}
      <ol className="ds-versions">
        {list.map((v) => (
          <li key={v.n}>
            <button type="button" className="ds-row" aria-expanded={shown?.n === v.n} onClick={async () => setShown(shown?.n === v.n ? null : { n: v.n, doc: await designApi.version(design.id, v.n) })}>
              <span className="ds-row-n">v{v.n}</span>
              <span>{author(v.author)} · {new Date(v.at).toLocaleString()}{v.note && ` · ${v.note}`}</span>
              {v.creationId && <span className="ds-pill is-ok">{t("design.version.creation")}</span>}
              {v.n === design.version && <span className="ds-pill is-soft">{t("design.version.current")}</span>}
            </button>
            {shown?.n === v.n && (
              <div className="ds-version-preview">
                <img src={svgSrc(shown.doc)} alt={t("design.version.alt", { n: v.n })} />
                {v.n !== design.version && <button type="button" className="ds-btn" disabled={dirty} onClick={async () => { try { onReplaced(await designApi.restore(design.id, v.n, design.version)); setMsg(t("design.version.restored", { n: v.n })); } catch (e) { setMsg(errText(t, e)); } }}>{t("design.version.restore")}</button>}
              </div>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

const FORMATS = ["png", "svg", "pdf", "html", "pptx"] as const;
function ExportPanel({ design, doc, pageId, dirty, studio, onSave }: Props) {
  const t = useT();
  const designApi=useDesignApi();
  const [page, setPage] = useState(Math.max(0, doc.pages.findIndex((p) => p.id === pageId)));
  const [scale, setScale] = useState(1);
  const [busy, setBusy] = useState("");
  const [results, setResults] = useState<{ format: string; ok: boolean; text: string }[]>([]);
  const account=useStore(s=>s.user?.id), ownBots=useStore(s=>s.bots), selected=useStore(s=>s.selectedId);
  const own=Object.values(ownBots).filter(b=>b.kind==="agent"&&!b.access);
  const bot=own.find(b=>b.id===design.botId)??own.find(b=>b.id===selected)??own[0];
  const socialLock=useRef(false);
  const prepare=async()=>{
    if(!account||!bot||dirty||socialLock.current)return;
    socialLock.current=true;setBusy("social");
    try {const result=await openSocialMedia(`/design/docs/${encodeURIComponent(design.id)}/social-media`,{expected:design.version,page,scale,botId:bot.id},design.title,account,()=>designIdFromAddress(location.search)===design.id);if(result!=="ready")throw Error();}
    catch {setResults(x=>[{format:"png",ok:false,text:t("social.handoff.unavailableMedia")},...x].slice(0,6));}
    finally {socialLock.current=false;setBusy("");}
  };
  const prepareVideo=async()=>{if(!account||!bot||dirty||socialLock.current)return;socialLock.current=true;setBusy("video");try{if(!await openDesignVideoMedia(design.id,design.version,page,scale,bot.id,account))throw Error();}catch{setResults(x=>[{format:"png",ok:false,text:t("design.err.export")},...x].slice(0,6));}finally{socialLock.current=false;setBusy("");}};
  const order = [...studio.exports, ...FORMATS.filter((f) => !studio.exports.includes(f))];
  const go = async (format: string) => {
    setBusy(format);
    try {
      const r = await designApi.downloadExport(design.id, format, page, scale);
      setResults((x) => [{ format, ok: true, text: t("design.export.checked", { check: r.check, size: Math.max(1, Math.round(r.bytes / 1024)), name: r.name }) }, ...x].slice(0, 6));
    } catch (e) { setResults((x) => [{ format, ok: false, text: errText(t, e) }, ...x].slice(0, 6)); } finally { setBusy(""); }
  };
  return (
    <div>
      {dirty && <SaveFirst onSave={onSave} />}
      <p className="ds-muted">{t("design.export.intro", { n: design.version })}</p>
      <div className="ds-grid2">
        <label className="ds-field"><span className="ds-label">{t("design.export.page")}</span>
          <select className="ds-input" value={page} onChange={(e) => setPage(Number(e.target.value))}>{doc.pages.map((p, i) => <option key={p.id} value={i}>{i + 1}. {p.name}</option>)}</select>
        </label>
        <label className="ds-field"><span className="ds-label">{t("design.export.scale")}</span>
          <select className="ds-input" value={scale} onChange={(e) => setScale(Number(e.target.value))}>{[0.5, 1, 2, 3].map((s) => <option key={s} value={s}>×{s}</option>)}</select>
        </label>
      </div>
      <ul className="ds-exports">
        {order.map((f) => (
          <li key={f}>
            <button type="button" className={`ds-btn${studio.exports[0] === f ? " is-primary" : ""}`} disabled={!!busy || dirty} aria-busy={busy === f} onClick={() => void go(f)}>{f.toUpperCase()}</button>
            <span className="ds-muted">{t(`design.export.${f}` as Key)}</span>
          </li>
        ))}
      </ul>
      <button type="button" className="ds-btn" disabled={!!busy||dirty||!bot||!account} aria-busy={busy==="social"} onClick={()=>void prepare()}>{t("social.handoff.prepare")} · PNG</button>
      <button type="button" className="ds-btn" disabled={!!busy||dirty||!bot||!account} aria-busy={busy==="video"} onClick={()=>void prepareVideo()}>{t("design.video.use")}</button>
      {!bot&&<p className="ds-muted">{t("social.handoff.noLibrary")}</p>}
      <ul className="ds-results" aria-live="polite">
        {results.map((r, i) => <li key={i} className={r.ok ? "is-ok" : "is-error"}><strong>{r.format.toUpperCase()}</strong> {r.text}</li>)}
      </ul>
    </div>
  );
}

export function DesignPanels(props: Props) {
  if (props.panel === "agent") return <AgentPanel {...props} />;
  if (props.panel === "versions") return <VersionsPanel {...props} />;
  if (props.panel === "export") return <ExportPanel {...props} />;
  return <DesignImagePanel doc={props.doc} design={props.design} tokens={props.tokens} onAdd={props.onAdd} />;
}
