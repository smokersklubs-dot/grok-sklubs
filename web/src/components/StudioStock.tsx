import { useEffect, useState } from "react";
import { t as tr } from "../i18n";
import { api, enc, errText } from "../api";
import { duration, mediaUrl, type Story } from "../lib/studioStory";
import { clock } from "../lib/studioClock";
import { jobActive, useStudioJob } from "../lib/studioJobs";
import { creditsText, missingCredits, placeCutaway, removeCutaway, saidBetween, shotList, togglePip, type StudioCredit } from "../../../server/src/studiocutaways";
import { StudioJobProgress } from "./StudioJobProgress";
import { StudioStockKeys, type StockKey } from "./StudioStockKeys";
import "./StudioStock.css";

interface LibraryHit { path: string; name: string; kind: "video" | "image" }
interface StockHit { provider: "pexels" | "pixabay"; id: string; thumb: string; seconds: number; author: string; page: string }
interface Results { library: LibraryHit[]; stock: StockHit[]; skipped: string[]; failed: { provider: string; message: string }[] }
interface Picked { path: string; name: string; seconds: number; credit: StudioCredit }

/**
 * « Images d'illustration » (F9, server/src/studiocutaways.ts): the moments where footage covers the picture while the
 * voice goes on. Each moment shows what is said and what to look for; « Chercher » offers the owner's own videos first,
 * then 3 to 6 clips of the stock libraries that have a key. Only the chosen clip is downloaded (a background job), placed
 * silent on the overlay track and credited; it can be swapped, made small in a corner, or removed. The credits text is
 * ready to paste in the video's description. Every change is an ordinary, undoable change of the timeline.
 */
export function StudioStock({ bot, story, editable, time, onSeek, onChange }: {
  bot: string; story: Story; editable: boolean; time: number; onSeek: (time: number) => void; onChange: (story: Story) => void;
}) {
  const [keys, setKeys] = useState<StockKey[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Results | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");
  const [visual, setVisual] = useState("");
  const [copied, setCopied] = useState(false);
  const [waiting, setWaiting] = useState<string | null>(null);
  const total = duration(story);
  const list = story.cutaways ?? [];
  useEffect(() => { api<{ keys: StockKey[] }>("GET", "/studio-stock/keys").then(r => setKeys(Array.isArray(r?.keys) ? r.keys : [])).catch(() => {}); }, []);
  const place = (id: string, file: { path: string; name: string; seconds?: number; still?: boolean }, credit?: StudioCredit) => {
    const next = placeCutaway(story, id, file, total, credit);
    if (next) onChange(next); else setError(tr("studio.stock.noFit"));
  };
  const job = useStudioJob<Picked>(bot, "stock", waiting ? undefined : null, j => {
    const target = waiting;
    if (!target || !j.result) return false;
    place(target, j.result, j.result.credit);
    setWaiting(null);
    return true;
  });
  const search = async (id: string, text: string) => {
    setOpen(id); setQuery(text); setSearching(true); setError(""); setResults(null);
    try { setResults(await api<Results>("POST", `/bots/${enc(bot)}/studio-stock/search`, { query: text, aspect: story.aspect })); }
    catch (e) { setError(errText(e)); } finally { setSearching(false); }
  };
  const pick = async (id: string, hit: StockHit) => {
    setError(""); setWaiting(id);
    try {
      const now = await job.start<Picked>(`/bots/${enc(bot)}/studio-stock/pick`, { provider: hit.provider, id: hit.id });
      if (now?.path) { place(id, now, now.credit); setWaiting(null); }
    }
    catch (e) { setWaiting(null); setError(errText(e)); }
  };
  const add = () => {
    const text = visual.trim();
    if (!text) return;
    const said = saidBetween(story.words, time, time + 2.5);
    const next = shotList([{ at: time, visual: text, ...(said ? { said } : {}) }], total, list, i => "own" + Date.now().toString(36) + i);
    if (next.length === list.length) { setError(tr("studio.stock.noRoom")); return; }
    setVisual(""); onChange({ ...story, cutaways: next });
  };
  const missing = missingCredits(story);
  const credits = creditsText(story.credits, document.documentElement.lang || "fr");
  const noKey = keys.length > 0 && keys.every(k => !k.own && !k.server);
  return <fieldset className="studio-panel-group studio-stock" disabled={!editable}>
    <legend>{tr("studio.stock.title")}</legend>
    <p className="studio-picker-hint">{tr("studio.stock.hint")}</p>
    {keys.length > 0 && <StudioStockKeys keys={keys} onKeys={setKeys} open={noKey} />}
    {!list.length && <p className="studio-picker-hint">{tr("studio.stock.empty")}</p>}
    <ol className="studio-stock-list">
      {list.map(c => <li key={c.id} className={"studio-stock-item" + (c.clip ? " is-placed" : "")}>
        <div className="studio-stock-head">
          <button type="button" className="btn btn-small" onClick={() => onSeek(Math.max(0, c.at - 1))} title={tr("studio.stock.see")}>{clock(c.at)}</button>
          <div>
            <p className="studio-stock-visual">{c.visual}</p>
            {c.said && <p className="studio-picker-hint">{tr("studio.stock.said", { words: c.said })}</p>}
            <p className="studio-stock-state">{c.clip ? tr("studio.stock.placed", { seconds: c.seconds.toFixed(1) }) : tr("studio.stock.needs")}</p>
          </div>
        </div>
        <div className="studio-actions">
          <button type="button" className="btn btn-small btn-primary" onClick={() => void search(c.id, c.visual)}>{tr(c.clip ? "studio.stock.swap" : "studio.stock.search")}</button>
          {c.clip && <button type="button" className="btn btn-small" onClick={() => onChange(togglePip(story, c.id))}>{tr(c.pip ? "studio.stock.full" : "studio.stock.pip")}</button>}
          {c.clip && <button type="button" className="btn btn-small" onClick={() => onChange(removeCutaway(story, c.id))}>{tr("studio.stock.unplace")}</button>}
          <button type="button" className="btn btn-small" onClick={() => onChange(removeCutaway(story, c.id, true))}>{tr("studio.stock.delete")}</button>
        </div>
        {waiting === c.id && job.job && <StudioJobProgress compact job={job.job} title={tr("studio.stock.downloading")}
          onCancel={jobActive(job.job) ? () => void job.cancel() : undefined} onDismiss={jobActive(job.job) ? undefined : () => { job.forget(); setWaiting(null); }} />}
        {open === c.id && <div className="studio-stock-search">
          <div className="studio-stock-key-row">
            <input className="input" value={query} maxLength={160} aria-label={tr("studio.stock.query")} onChange={e => setQuery(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); void search(c.id, query); } }} />
            <button type="button" className="btn btn-small" disabled={searching || !query.trim()} onClick={() => void search(c.id, query)}>{tr("studio.stock.again")}</button>
          </div>
          {searching && <p className="studio-picker-hint" role="status">{tr("studio.stock.searching")}</p>}
          {results && <>
            <ul className="studio-stock-grid">
              {results.library.map(h => <li key={h.path}>
                <button type="button" className="studio-stock-choice" onClick={() => { place(c.id, { path: h.path, name: h.name, still: h.kind === "image" }); setOpen(null); }}>
                  {h.kind === "image" ? <img src={mediaUrl(bot, h.path)} alt="" /> : <video src={mediaUrl(bot, h.path) + "#t=0.5"} muted preload="metadata" aria-hidden="true" />}
                  <span>{tr("studio.stock.mine")}</span>
                </button>
              </li>)}
              {results.stock.map(h => <li key={h.provider + h.id}>
                <button type="button" className="studio-stock-choice" disabled={!!waiting} onClick={() => { void pick(c.id, h); setOpen(null); }}
                  aria-label={tr("studio.stock.choose", { author: h.author, site: h.provider === "pexels" ? "Pexels" : "Pixabay" })}>
                  <img src={h.thumb} alt="" loading="lazy" />
                  <span>{h.author} · {h.provider === "pexels" ? "Pexels" : "Pixabay"} · {Math.round(h.seconds)} s</span>
                </button>
              </li>)}
            </ul>
            {!results.library.length && !results.stock.length && <p className="studio-picker-hint">{tr("studio.stock.nothing")}</p>}
            {results.skipped.length > 0 && <p className="studio-picker-hint">{tr("studio.stock.skipped", { sites: results.skipped.map(s => s === "pexels" ? "Pexels" : "Pixabay").join(", ") })}</p>}
            {results.failed.map(f => <p key={f.provider} className="studio-picker-hint">{f.message}</p>)}
            {results.stock.length > 0 && <p className="studio-picker-hint">{tr("studio.stock.poweredBy")}{" "}
              {[...new Set(results.stock.map(h => h.provider))].map((p, i) => <span key={p}>{i > 0 ? " · " : ""}
                <a href={p === "pexels" ? "https://www.pexels.com" : "https://pixabay.com"} target="_blank" rel="noreferrer noopener">{p === "pexels" ? "Pexels" : "Pixabay"}</a></span>)}
            </p>}
            {results.stock.length > 0 && <p className="studio-picker-hint">{tr("studio.stock.from")}</p>}
          </>}
        </div>}
      </li>)}
    </ol>
    <div className="studio-stock-key-row">
      <input className="input" value={visual} maxLength={160} placeholder={tr("studio.stock.addPlaceholder")} aria-label={tr("studio.stock.addLabel", { time: clock(time) })}
        onChange={e => setVisual(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />
      <button type="button" className="btn btn-small" disabled={!visual.trim()} onClick={add}>{tr("studio.stock.add", { time: clock(time) })}</button>
    </div>
    {error && <p className="studio-stock-error" role="alert">{error}</p>}
    {missing.length > 0 && <p className="studio-stock-error" role="alert">{tr("studio.stock.missingCredits", { count: missing.length })}</p>}
    {credits && <div className="studio-stock-credits">
      <p className="studio-picker-label">{tr("studio.stock.credits")}</p>
      <pre>{credits}</pre>
      <button type="button" className="btn btn-small" onClick={() => { void navigator.clipboard?.writeText(credits).then(() => setCopied(true)); }}>
        {tr(copied ? "studio.stock.copied" : "studio.stock.copy")}</button>
    </div>}
  </fieldset>;
}
