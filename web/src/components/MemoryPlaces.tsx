import { useEffect, useRef, useState } from "react";
import { api, enc, errText } from "../api";
import { useT } from "../i18n";
import { relTime } from "../lib/format";
import type { Bot } from "../types";
import { ErrorNote } from "./ui";
import "./MemoryPlaces.css";

/**
 * L88 (server agent/memoryplaces.ts): « Documents de {bot} » — texts given once and searched by the bot (docs_search) —
 * and « Notes sur les sites » — notes tied to a website, given back to every bot when it opens that site.
 */
interface Doc { projectId?: string | null; id: string; name: string; chars: number; createdAt: number; version?: string; market?: string; validFrom?: string; validUntil?: string; appliesTo?: string }
interface SiteNote { id: string; host: string; text: string; botName: string | null; createdAt: number }

export function MemoryPlaces({ bot }: { bot: Bot }) {
  const t = useT();
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [notes, setNotes] = useState<SiteNote[] | null>(null);
  const [site, setSite] = useState("");
  const [siteText, setSiteText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const load = () => {
    api<{ docs: Doc[] }>("GET", `/docbase?kind=bot&id=${enc(bot.id)}`).then((r) => setDocs(r.docs), (e) => setError(errText(e)));
    api<{ notes: SiteNote[] }>("GET", "/site-notes").then((r) => setNotes(r.notes), (e) => setError(errText(e)));
  };
  useEffect(load, [bot.id]);
  const run = async (fn: () => Promise<unknown>) => { setError(null); try { await fn(); load(); } catch (e) { setError(errText(e)); } };
  return (
    <div className="mem-places">
      <section>
        <p className="action-title">{t("places.docs", { name: bot.name })}</p>
        <p className="muted small">{t("places.docsHint", { name: bot.name })}</p>
        {docs && docs.length > 0 && (
          <ul className="mem-places-list">
            {docs.map((d) => (
              <li key={d.id}>
                <span className="mem-places-main">
                  <strong>{d.name}</strong>{" "}
                  <span className="muted small">{[
                    d.projectId !== undefined && d.projectId !== bot.sectionId && t("places.docOtherProject"),
                    t("places.chars", { n: d.chars.toLocaleString() }),
                    relTime(d.createdAt),
                    d.version && t("places.docVersionShort", { v: d.version }),
                    d.market,
                    d.validFrom && (`${d.validFrom} → ${d.validUntil || "…"}`),
                    !d.validFrom && d.validUntil && t("places.docUntilShort", { d: d.validUntil }),
                    d.validUntil && d.validUntil < new Date().toISOString().slice(0, 10) && t("places.docExpired"),
                    d.appliesTo,
                  ].filter(Boolean).join(" · ")}</span>
                </span>
                {d.projectId !== undefined && d.projectId !== bot.sectionId && <button type="button" className="btn btn-small" onClick={() => void run(() => api("POST", `/docbase/${enc(d.id)}/here`))}>{t("places.docUseHere")}</button>}
                <button type="button" className="btn btn-ghost btn-small" onClick={() => void run(() => api("DELETE", `/docbase/${enc(d.id)}`))}>{t("places.remove")}</button>
              </li>
            ))}
          </ul>
        )}
        <DocForm botId={bot.id} onAdded={load} />
      </section>
      <section>
        <p className="action-title">{t("places.sites")}</p>
        <p className="muted small">{t("places.sitesHint")}</p>
        {notes && notes.length > 0 && (
          <ul className="mem-places-list">
            {notes.map((n) => (
              <li key={n.id}>
                <span className="mem-places-main"><strong>{n.host}</strong> — {n.text} {n.botName && <span className="muted small">({n.botName})</span>}</span>
                <button type="button" className="btn btn-ghost btn-small" onClick={() => void run(() => api("DELETE", `/site-notes/${enc(n.id)}`))}>{t("places.remove")}</button>
              </li>
            ))}
          </ul>
        )}
        <form className="mem-places-form" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api("POST", "/site-notes", { site, text: siteText }); setSite(""); setSiteText(""); }); }}>
          <input className="input" value={site} onChange={(e) => setSite(e.target.value)} placeholder={t("places.site")} aria-label={t("places.site")} />
          <input className="input" value={siteText} maxLength={500} onChange={(e) => setSiteText(e.target.value)} placeholder={t("places.siteText")} aria-label={t("places.siteText")} />
          <button className="btn btn-small" disabled={!site.trim() || !siteText.trim()}>{t("places.addSite")}</button>
        </form>
      </section>
      <ErrorNote>{error}</ErrorNote>
    </div>
  );
}

/** Above this size a chosen file is not read (the server keeps 200 000 characters at most per document). */
const DOC_FILE_MAX_BYTES = 1_000_000;

/**
 * The form that adds a document to an agent's « Documents » (POST /docbase, kind « bot »): a name and the pasted text, or
 * a plain text file (.txt, .md) read in the browser into the same fields. Used here and by Connaissances.
 */
export function DocForm({ botId, onAdded }: { botId: string; onAdded: () => void }) {
  const t = useT();
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [version, setVersion] = useState("");
  const [market, setMarket] = useState("");
  const [validFrom, setValidFrom] = useState("");
  const [validUntil, setValidUntil] = useState("");
  const [appliesTo, setAppliesTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const pick = async (f: File | undefined) => {
    if (!f) return;
    setError(null);
    if (f.size > DOC_FILE_MAX_BYTES) { setError(t("places.docFileTooBig")); return; }
    try {
      setText(await f.text());
      if (!name.trim()) setName(f.name.replace(/\.(txt|md|markdown)$/i, "").slice(0, 120));
    } catch (e) { setError(errText(e)); }
  };
  const submit = async () => {
    setError(null);
    setBusy(true);
    try {
      await api("POST", "/docbase", { kind: "bot", id: botId, name, text, version, market, validFrom, validUntil, appliesTo });
      setName("");
      setText("");
      setVersion("");
      setMarket("");
      setValidFrom("");
      setValidUntil("");
      setAppliesTo("");
      onAdded();
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  return (
    <form className="mem-places-form" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <input className="input" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder={t("places.docName")} aria-label={t("places.docName")} />
      <textarea className="input" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder={t("places.docText")} aria-label={t("places.docText")} />
      <input className="input" value={version} maxLength={40} onChange={(e) => setVersion(e.target.value)} placeholder={t("places.docVersion")} aria-label={t("places.docVersion")} />
      <input className="input" value={market} maxLength={2} pattern="[a-zA-Z]{2}" onChange={(e) => setMarket(e.target.value.toUpperCase())} placeholder={t("places.docMarket")} aria-label={t("places.docMarket")} />
      <label className="field-label">{t("places.docValidFrom")}
        <input className="input" type="date" value={validFrom} max={validUntil || undefined} onChange={(e) => setValidFrom(e.target.value)} />
      </label>
      <label className="field-label">{t("places.docValidUntil")}
        <input className="input" type="date" value={validUntil} min={validFrom || undefined} onChange={(e) => setValidUntil(e.target.value)} />
      </label>
      <input className="input" value={appliesTo} maxLength={200} onChange={(e) => setAppliesTo(e.target.value)} placeholder={t("places.docAppliesTo")} aria-label={t("places.docAppliesTo")} />
      <input ref={file} type="file" accept=".txt,.md,.markdown,text/plain,text/markdown" hidden tabIndex={-1} aria-hidden="true" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void pick(f); }} />
      <button type="button" className="btn btn-ghost btn-small" onClick={() => file.current?.click()}>{t("places.docFile")}</button>
      <button className="btn btn-small" disabled={busy || !name.trim() || !text.trim()}>{t("places.addDoc")}</button>
      <ErrorNote>{error}</ErrorNote>
    </form>
  );
}
