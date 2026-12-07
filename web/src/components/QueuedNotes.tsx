import { useEffect, useState } from "react";
import { api, enc, errText } from "../api";
import { useT } from "../i18n";
import { useStore } from "../store";
import { Icon } from "./Icon";

/**
 * L58 « file visible »: the messages typed while the bot works that it has not read yet (server agent/steering.ts). Each
 * one can be taken back (« Retirer ») before the bot reads it at its next step; what it reads is added to its work and
 * answered on top of it. « Envoyer maintenant » (L58) stops the step under way — what is done is kept — so the note is
 * read at once (server agent/sendnow.ts).
 */
interface Note { id: number; text: string; thread: number }

export function QueuedNotes({ botId, queued }: { botId: string; queued: number }) {
  const t = useT();
  const [notes, setNotes] = useState<Note[]>([]);
  const [busy, setBusy] = useState<number | null>(null);
  const [editing, setEditing] = useState<{ id: number; text: string } | null>(null);
  useEffect(() => {
    if (queued <= 0) { setNotes([]); return; }
    let dead = false;
    api<{ notes: Note[] }>("GET", `/bots/${enc(botId)}/notes`).then((r) => { if (!dead) setNotes(Array.isArray(r?.notes) ? r.notes : []); }, () => undefined);
    return () => { dead = true; };
  }, [botId, queued]);
  if (!notes.length) return null;
  const remove = async (id: number) => {
    setBusy(id);
    try {
      const r = await api<{ notes: Note[] }>("DELETE", `/bots/${enc(botId)}/notes/${id}`);
      setNotes(r.notes);
      useStore.getState().showToast(t("notes.removed"));
    } catch (e) { useStore.getState().showToast(errText(e)); setNotes((l) => l.filter((n) => n.id !== id)); }
    finally { setBusy(null); }
  };
  // OBT-025 / OBT-029: rewrite a waiting message, or move it one place, before the bot reads it.
  const change = async (id: number, body: { text: string } | { move: -1 | 1 }) => {
    setBusy(id);
    try {
      const r = await api<{ notes: Note[] }>("PATCH", `/bots/${enc(botId)}/notes/${id}`, body);
      setNotes(r.notes); setEditing(null);
      if ("text" in body) useStore.getState().showToast(t("notes.edited"));
    } catch (e) { useStore.getState().showToast(errText(e)); }
    finally { setBusy(null); }
  };
  const sendNow = async (id: number) => {
    setBusy(id);
    try {
      const r = await api<{ notes: Note[]; state: "sent" | "idle" }>("POST", `/bots/${enc(botId)}/notes/${id}/send-now`);
      setNotes(r.notes);
      useStore.getState().showToast(t(r.state === "sent" ? "notes.sentNow" : "notes.sentSoon"));
    } catch (e) { useStore.getState().showToast(errText(e)); setNotes((l) => l.filter((n) => n.id !== id)); }
    finally { setBusy(null); }
  };
  // OBT-030: the message leaves the queue for a thread of its own, worked on at once alongside the current work.
  const toThread = async (id: number) => {
    setBusy(id);
    try {
      const r = await api<{ thread: number; notes: typeof notes }>("POST", `/bots/${enc(botId)}/notes/${id}/thread`);
      setNotes(r.notes);
      useStore.getState().openThreadPanel(botId, r.thread);
      useStore.getState().showToast(t("notes.movedToThread"));
    } catch (e) { useStore.getState().showToast(errText(e)); }
    finally { setBusy(null); }
  };
  return (
    <div className="queued-notes" role="region" aria-label={t("notes.title")}>
      <p className="queued-notes-title"><Icon name="clock" size={12} /> {t("notes.title")}</p>
      <p className="queued-notes-hint muted">{t("notes.hint")}</p>
      <ul>
        {notes.map((n, i) => editing?.id === n.id ? (
          <li key={n.id}>
            <form className="queued-notes-edit" onSubmit={(e) => { e.preventDefault(); if (editing.text.trim()) void change(n.id, { text: editing.text }); }}>
              <textarea className="input" rows={2} value={editing.text} aria-label={t("notes.editLabel")} onChange={(e) => setEditing({ id: n.id, text: e.target.value })} disabled={busy !== null} autoFocus />
              <span className="queued-notes-actions">
                <button type="submit" className="btn btn-small" disabled={busy !== null || !editing.text.trim()}>{t("common.save")}</button>
                <button type="button" className="btn btn-small btn-ghost" disabled={busy !== null} onClick={() => setEditing(null)}>{t("common.cancel")}</button>
              </span>
            </form>
          </li>
        ) : (
          <li key={n.id}>
            <span className="queued-notes-text">{n.text}</span>
            <span className="queued-notes-actions">
              {notes.length > 1 && <>
                <button type="button" className="btn btn-small btn-ghost" disabled={busy !== null || i === 0 || notes[i - 1].thread !== n.thread} aria-label={t("notes.up")} title={t("notes.up")} onClick={() => void change(n.id, { move: -1 })}>↑</button>
                <button type="button" className="btn btn-small btn-ghost" disabled={busy !== null || i === notes.length - 1 || notes[i + 1].thread !== n.thread} aria-label={t("notes.down")} title={t("notes.down")} onClick={() => void change(n.id, { move: 1 })}>↓</button>
              </>}
              <button type="button" className="btn btn-small btn-ghost" disabled={busy !== null} onClick={() => setEditing({ id: n.id, text: n.text })}>{t("notes.edit")}</button>
              {n.thread === 0 && <button type="button" className="btn btn-small btn-ghost" disabled={busy !== null} onClick={() => void toThread(n.id)} title={t("notes.toThreadHint")}>{t("notes.toThread")}</button>}
              <button type="button" className="btn btn-small" disabled={busy !== null} onClick={() => void sendNow(n.id)} title={t("notes.sendNowHint")}>{t("notes.sendNow")}</button>
              <button type="button" className="btn btn-small btn-ghost" disabled={busy !== null} onClick={() => void remove(n.id)}>{t("notes.remove")}</button>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
