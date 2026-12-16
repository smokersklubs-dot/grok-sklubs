import { useState } from "react";
import { api, enc, errText } from "../api";
import { useT } from "../i18n";
import type { Bot } from "../types";
import { Icon } from "./Icon";

/** Server worktree.ts: a linked worktree of a project clone in this bot's files, on its own branch. */
interface WorktreeItem { name: string; branch: string; folder: string; path: string; main: boolean }
interface WorktreeDiff { name: string; branch: string; stat: string; diff: string; truncated: boolean; dirty: boolean }
/** Server annotations.ts: a pinned note — diff comments are annotations anchored on a line of a worktree file. */
interface AnnotationItem { id: string; targetKind: string; targetRef: string; anchor: string; body: string; authorId: string; createdAt: number; resolvedAt: number | null }
interface DiffRow { text: string; file: string | null; line: number | null }

/** Unified diff → rows with their (file, new-side line) so a line can carry an annotation. */
function parseDiff(diff: string): DiffRow[] {
  const rows: DiffRow[] = [];
  let file: string | null = null;
  let nextLine = 0;
  for (const raw of diff.split("\n")) {
    if (raw.startsWith("+++ b/")) { file = raw.slice(6); rows.push({ text: raw, file, line: null }); continue; }
    if (raw.startsWith("--- ")) { rows.push({ text: raw, file: null, line: null }); continue; }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw);
    if (hunk) { nextLine = Number(hunk[1]); rows.push({ text: raw, file, line: null }); continue; }
    if (file && (raw.startsWith("+") || raw.startsWith(" "))) { rows.push({ text: raw, file, line: nextLine }); nextLine += 1; continue; }
    rows.push({ text: raw, file: null, line: null });
  }
  return rows;
}

/**
 * « Worktrees de code » (server worktree.ts): create an isolated copy of a project clone on its own branch, see
 * its diff, remove it (the branch stays). The bot's own shell work happens in the returned path.
 * Diff review (« revue de diff », idée Rune, code natif): clicking a diff line pins an annotation on that file
 * at that line (annotations.ts) — the bot rereads them through its annotations tool before pushing.
 */
export function BotWorktrees({ bot }: { bot: Bot }) {
  const t = useT();
  const [folder, setFolder] = useState("");
  const [name, setName] = useState("");
  const [list, setList] = useState<WorktreeItem[] | null>(null);
  const [diff, setDiff] = useState<WorktreeDiff | null>(null);
  const [diffPath, setDiffPath] = useState("");
  const [comments, setComments] = useState<AnnotationItem[]>([]);
  const [commentOn, setCommentOn] = useState<{ file: string; line: number } | null>(null);
  const [commentBody, setCommentBody] = useState("");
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
  const loadComments = async (wtPath: string) => {
    const r = await api<{ annotations: AnnotationItem[] }>("GET", `/bots/${enc(bot.id)}/annotations`);
    setComments(r.annotations.filter((a) => a.targetRef.startsWith(`${wtPath}/`)));
  };
  const showDiff = (n: string, wtPath: string) => run(async () => {
    const r = await api<{ diff: WorktreeDiff }>("GET", `${base}/${enc(n)}/diff${q}`);
    setDiff(r.diff); setDiffPath(wtPath); setCommentOn(null); setCommentBody("");
    await loadComments(wtPath);
  });
  const pinComment = () => run(async () => {
    if (!commentOn) return;
    const r = await api<{ annotations: AnnotationItem[] }>("POST", `/bots/${enc(bot.id)}/annotations`, {
      targetKind: "file", targetRef: `${diffPath}/${commentOn.file}`, anchor: `line ${commentOn.line}`, body: commentBody.trim(),
    });
    setComments(r.annotations.filter((a) => a.targetRef.startsWith(`${diffPath}/`)));
    setCommentOn(null); setCommentBody("");
  });
  const toggleComment = (a: AnnotationItem) => run(async () => {
    const r = await api<{ annotation: AnnotationItem }>("PATCH", `/bots/${enc(bot.id)}/annotations/${enc(a.id)}`, { resolved: !a.resolvedAt });
    setComments((prev) => prev.map((x) => (x.id === r.annotation.id ? r.annotation : x)));
  });
  const removeComment = (a: AnnotationItem) => run(async () => {
    await api("DELETE", `/bots/${enc(bot.id)}/annotations/${enc(a.id)}`);
    setComments((prev) => prev.filter((x) => x.id !== a.id));
  });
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
              {!w.main && <><button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => void showDiff(w.name, w.path)}>{t("botwt.diff")}</button>
                <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => void remove(w.name)}>{t("botwt.remove")}</button></>}
            </li>
          ))}
        </ul>
      )}
      {diff && (
        <div className="card">
          <p className="small">{diff.name} · {diff.branch}{diff.dirty ? ` · ${t("botwt.dirty")}` : ""}</p>
          {diff.stat && <pre className="small">{diff.stat}</pre>}
          <p className="muted small">{t("botwt.commentHint")}</p>
          <div className="small" style={{ overflowX: "auto", maxHeight: 320, overflowY: "auto" }}>
            {parseDiff(diff.diff).map((row, i) => row.file && row.line !== null ? (
              <button key={i} type="button" className="diff-line-btn" disabled={busy} title={row.file} onClick={() => { setCommentOn({ file: row.file!, line: row.line! }); setCommentBody(""); }}>
                {comments.some((a) => a.targetRef === `${diffPath}/${row.file}` && a.anchor === `line ${row.line}`) ? "💬 " : ""}{row.text}
              </button>
            ) : (
              <div key={i} className="diff-line-btn is-static">{row.text || deficitText(t)}</div>
            ))}
          </div>
          {commentOn && (
            <div className="conv-share">
              <label className="small conv-share-days">{t("botwt.commentAdd", { line: commentOn.line })}
                <input className="input input-small" value={commentBody} onChange={(e) => setCommentBody(e.target.value)} disabled={busy} />
              </label>
              <button type="button" className="btn btn-small" disabled={busy || !commentBody.trim()} onClick={() => void pinComment()}><Icon name="external" size={13} /> {t("botann.add")}</button>
              <button type="button" className="btn btn-small btn-ghost" disabled={busy} aria-label={t("botann.remove")} onClick={() => setCommentOn(null)}>×</button>
            </div>
          )}
          {comments.length > 0 && (
            <ul className="conv-share-list">
              {comments.map((a) => (
                <li key={a.id}><span className="muted small">{a.targetRef.replace(`${diffPath}/`, "")} @ {a.anchor}{a.resolvedAt ? ` · ${t("botann.resolved")}` : ""} — {a.body}</span>
                  <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => void toggleComment(a)}>{a.resolvedAt ? t("botann.reopen") : t("botann.resolve")}</button>
                  <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => void removeComment(a)}>{t("botann.remove")}</button>
                </li>
              ))}
            </ul>
          )}
          {diff.truncated && <p className="muted small">{t("botwt.truncated")}</p>}
        </div>
      )}
      {error && <p className="card-error" role="alert">{error}</p>}
    </>
  );
}

const deficitText = (t: ReturnType<typeof useT>) => t("botwt.nodiff");
