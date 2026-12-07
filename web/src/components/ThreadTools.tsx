import { useEffect, useState } from "react";
import { api, enc, errText } from "../api";
import { useT } from "../i18n";
import { useStore } from "../store";
import { Icon } from "./Icon";

/** Server threadmeta.ts ThreadItem. */
interface ThreadItem { thread: number; title: string; about: string; replies: number; lastAt: number; archived: boolean }

/**
 * OBT-076 (server threadmeta.ts) — under the top of an open thread: its name (« Renommer »), « Archiver », « Supprimer »
 * (a toast offers « Annuler » for a few seconds), and the list of the conversation's other threads, archived ones on demand.
 */
export function ThreadTools({ botId, seq, onGone }: { botId: string; seq: number; onGone: () => void }) {
  const t = useT();
  const [list, setList] = useState<ThreadItem[] | null>(null);
  const [archived, setArchived] = useState(false);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const base = `/bots/${enc(botId)}/threads`;
  const load = (arch = archived) => api<{ threads: ThreadItem[] }>("GET", arch ? `${base}?archived=1` : base).then((r) => setList(r.threads), (e) => { setError(errText(e)); setList([]); });
  useEffect(() => { void load(archived); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [botId, archived]);
  useEffect(() => { const me = list?.find((x) => x.thread === seq); if (me) setTitle(me.title); }, [list, seq]);
  const run = async (work: () => Promise<void>) => { setBusy(true); setError(null); try { await work(); } catch (e) { setError(errText(e)); } finally { setBusy(false); } };
  const rename = () => run(async () => { await api("PATCH", `${base}/${seq}`, { title }); await load(); useStore.getState().showToast(t("threadx.renamed")); });
  const archive = (thread: number, on: boolean) => run(async () => { await api("PATCH", `${base}/${thread}`, { archived: on }); await load(); if (on && thread === seq) onGone(); });
  const remove = () => run(async () => {
    await api("DELETE", `${base}/${seq}`);
    useStore.getState().showToast(t("threadx.deleted"), { label: t("notice.undo"), run: async () => { try { await api("POST", `${base}/${seq}/undelete`); useStore.getState().openThreadPanel(botId, seq); } catch (e) { useStore.getState().showToast(errText(e)); } } });
    onGone();
  });
  const open = (thread: number) => useStore.getState().openThreadPanel(botId, thread);
  return (
    <div className="thread-tools" role="group" aria-label={t("threadx.label")}>
      <form className="thread-tools-row" onSubmit={(e) => { e.preventDefault(); if (!busy) void rename(); }}>
        <input className="input input-small" value={title} maxLength={80} placeholder={t("threadx.name")} aria-label={t("threadx.name")} onChange={(e) => setTitle(e.target.value)} disabled={busy} />
        <button type="submit" className="btn btn-small" disabled={busy}>{t("threadx.rename")}</button>
      </form>
      <div className="thread-tools-row">
        <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => void archive(seq, true)}><Icon name="folder" size={13} /> {t("threadx.archive")}</button>
        <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => void remove()}><Icon name="trash" size={13} /> {t("threadx.delete")}</button>
      </div>
      {error && <p className="notice-error small" role="alert">{error}</p>}
      <div className="thread-tools-row">
        <strong className="small">{t(archived ? "threadx.listArchived" : "threadx.list")}</strong>
        <button type="button" className="btn btn-small btn-ghost" onClick={() => setArchived((a) => !a)}>{t(archived ? "threadx.showOpen" : "threadx.showArchived")}</button>
      </div>
      {list && list.length === 0 && <p className="muted small">{t("threadx.empty")}</p>}
      <ul className="thread-tools-list">
        {(list ?? []).map((x) => (
          <li key={x.thread} className={x.thread === seq ? "is-current" : undefined}>
            <button type="button" className="thread-tools-open" onClick={() => open(x.thread)} aria-current={x.thread === seq ? "true" : undefined}>
              <span className="truncate">{x.title || x.about || t("threadx.untitled")}</span>
              <span className="muted small">{t("threadx.replies", { n: x.replies })}</span>
            </button>
            {archived && <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => void archive(x.thread, false)}>{t("threadx.unarchive")}</button>}
          </li>
        ))}
      </ul>
    </div>
  );
}
