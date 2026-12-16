import { useState } from "react";
import { api, enc, errText } from "../api";
import { useT } from "../i18n";
import type { Bot } from "../types";
import { Icon } from "./Icon";

/** Server annotations.ts: anchored notes on this bot's files, pages and screenshots, readable by the bot. */
interface AnnotationItem { id: string; targetKind: string; targetRef: string; anchor: string; body: string; authorId: string; createdAt: number; resolvedAt: number | null }

/**
 * « Annotations » (server annotations.ts): pin a note on a file, a page or a screenshot of this bot, with a
 * free anchor (line, zone, selector…). The bot rereads them through its `annotations` tool before acting.
 * Author or owner resolves/removes; secrets are masked at write time server-side.
 */
export function BotAnnotations({ bot }: { bot: Bot }) {
  const t = useT();
  const [kind, setKind] = useState("file");
  const [ref, setRef] = useState("");
  const [anchor, setAnchor] = useState("");
  const [body, setBody] = useState("");
  const [list, setList] = useState<AnnotationItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const base = `/bots/${enc(bot.id)}/annotations`;
  const run = async (work: () => Promise<void>) => { setBusy(true); setError(null); try { await work(); } catch (e) { setError(errText(e)); } finally { setBusy(false); } };
  const refresh = () => run(async () => { const r = await api<{ annotations: AnnotationItem[] }>("GET", base); setList(r.annotations); });
  const add = () => run(async () => {
    const r = await api<{ annotations: AnnotationItem[] }>("POST", base, { targetKind: kind, targetRef: ref.trim(), anchor: anchor.trim(), body: body.trim() });
    setList(r.annotations); setBody(""); setAnchor("");
  });
  const toggle = (a: AnnotationItem) => run(async () => {
    const r = await api<{ annotation: AnnotationItem }>("PATCH", `${base}/${enc(a.id)}`, { resolved: !a.resolvedAt });
    setList((prev) => prev?.map((x) => (x.id === r.annotation.id ? r.annotation : x)) ?? null);
  });
  const remove = (a: AnnotationItem) => run(async () => {
    await api("DELETE", `${base}/${enc(a.id)}`);
    setList((prev) => prev?.filter((x) => x.id !== a.id) ?? null);
  });
  return (
    <>
      <h3 className="pane-heading">{t("botann.title")}</h3>
      <p className="muted small">{t("botann.hint")}</p>
      <div className="conv-share">
        <label className="small conv-share-days">{t("botann.kind")}
          <select className="input input-small" value={kind} onChange={(e) => setKind(e.target.value)} disabled={busy}>
            <option value="file">file</option>
            <option value="page">page</option>
            <option value="screenshot">screenshot</option>
          </select>
        </label>
        <label className="small conv-share-days">{t("botann.ref")}
          <input className="input input-small" value={ref} onChange={(e) => setRef(e.target.value)} disabled={busy} placeholder="atelier/devis.txt" />
        </label>
        <label className="small conv-share-days">{t("botann.anchor")}
          <input className="input input-small" value={anchor} onChange={(e) => setAnchor(e.target.value)} disabled={busy} placeholder="ligne 2" />
        </label>
        <label className="small conv-share-days">{t("botann.body")}
          <input className="input input-small" value={body} onChange={(e) => setBody(e.target.value)} disabled={busy} />
        </label>
        <button type="button" className="btn btn-small" disabled={busy || !ref.trim() || !body.trim()} onClick={() => void add()}><Icon name="external" size={13} /> {t("botann.add")}</button>
        <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => void refresh()}>{t("botann.list")}</button>
      </div>
      {list && list.length === 0 && <p className="muted small">{t("botann.empty")}</p>}
      {list && list.length > 0 && (
        <ul className="conv-share-list">
          {list.map((a) => (
            <li key={a.id}><span className="muted small">{a.targetKind}: {a.targetRef}{a.anchor ? ` @ ${a.anchor}` : ""}{a.resolvedAt ? ` · ${t("botann.resolved")}` : ""} — {a.body}</span>
              <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => void toggle(a)}>{a.resolvedAt ? t("botann.reopen") : t("botann.resolve")}</button>
              <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => void remove(a)}>{t("botann.remove")}</button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="card-error" role="alert">{error}</p>}
    </>
  );
}
