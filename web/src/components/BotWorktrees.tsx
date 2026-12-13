import { useState } from "react";
import { api, enc, errText } from "../api";
import { useT } from "../i18n";
import type { Bot } from "../types";
import { Icon } from "./Icon";

/** Server worktree.ts: a linked worktree of a project clone in this bot's files, on its own branch. */
interface WorktreeItem { name: string; branch: string; folder: string; path: string; main: boolean }
interface WorktreeDiff { name: string; branch: string; stat: string; diff: string; truncated: boolean; dirty: boolean }

/**
 * « Worktrees de code » (server worktree.ts): create an isolated copy of a project clone on its own branch, see
 * its diff, remove it (the branch stays). The bot's own shell work happens in the returned path.
 */
export function BotWorktrees({ bot }: { bot: Bot }) {
  const t = useT();
  const [folder, setFolder] = useState("");
  const [name, setName] = useState("");
  const [list, setList] = useState<WorktreeItem[] | null>(null);
  const [diff, setDiff] = useState<WorktreeDiff | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const base = `/bots/${enc(bot.id)}/worktrees`;
  const q = `?folder=${enc(folder.trim())}`;
  const run = async (work: () => Promise<void>) => { setBusy(true); setError(null); try { await work(); } catch (e) { setError(errText(e)); } finally { setBusy(false); } };
  const refresh = () => run(async () => { const r = await api<{ worktrees: WorktreeItem[] }>("GET", `${base}${q}`); setList(r.worktrees); });
  const create = () => run(async () => {
    await api("POST", base, { folder: folder.trim(), name: name.trim() });
    setName(""); await refresh();
  });
  const showDiff = (n: string) => run(async () => { const r = await api<{ diff: WorktreeDiff }>("GET", `${base}/${enc(n)}/diff${q}`); setDiff(r.diff); });
  const remove = (n: string) => run(async () => { await api("DELETE", `${base}/${enc(n)}${q}`); if (diff?.name === n) setDiff(null); await refresh(); });
  return (
    <>
      <h3 className="pane-heading">{t("botwt.title")}</h3>
      <p className="muted small">{t("botwt.hint")}</p>
      <div className="conv-share">
        <label className="small conv-share-days">{t("botwt.folder")}
          <input className="input input-small" value={folder} onChange={(e) => setFolder(e.target.value)} disabled={busy} placeholder="projet-test" />
        </label>
        <label className="small conv-share-days">{t("botwt.name")}
          <input className="input input-small" value={name} onChange={(e) => setName(e.target.value)} disabled={busy} placeholder="essai" />
        </label>
        <button type="button" className="btn btn-small" disabled={busy || !folder.trim() || !name.trim()} onClick={() => void create()}><Icon name="external" size={13} /> {t("botwt.create")}</button>
        <button type="button" className="btn btn-small btn-ghost" disabled={busy || !folder.trim()} onClick={() => void refresh()}>{t("botwt.list")}</button>
      </div>
      {list && list.length > 0 && (
        <ul className="conv-share-list">
          {list.map((w) => (
            <li key={w.path}><span className="muted small">{w.name} · {w.branch}{w.main ? " (clone)" : ""}</span>
              {!w.main && <><button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => void showDiff(w.name)}>{t("botwt.diff")}</button>
                <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => void remove(w.name)}>{t("botwt.remove")}</button></>}
            </li>
          ))}
        </ul>
      )}
      {diff && (
        <div className="card">
          <p className="small">{diff.name} · {diff.branch}{diff.dirty ? ` · ${t("botwt.dirty")}` : ""}</p>
          {diff.stat && <pre className="small">{diff.stat}</pre>}
          <pre className="small" style={{ overflowX: "auto", maxHeight: 320, overflowY: "auto" }}>{diff.diff || deficitText(t)}</pre>
          {diff.truncated && <p className="muted small">{t("botwt.truncated")}</p>}
        </div>
      )}
      {error && <p className="card-error" role="alert">{error}</p>}
    </>
  );
}

const deficitText = (t: ReturnType<typeof useT>) => t("botwt.nodiff");
