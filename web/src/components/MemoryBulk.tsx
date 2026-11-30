import { useEffect, useState } from "react";
import { api, enc, errText } from "../api";
import { tn, useT } from "../i18n";
import { useStore } from "../store";
import type { Bot, Memory, MemoryStatus, PromptView } from "../types";
import { Icon } from "./Icon";
import "./MemoryPlaces.css";

/**
 * Memory panel (sweep reports DS-Bot / Hermes « mémoire lisible »):
 *  - MemoryCounter: « 212 notes, 37 montrées au bot à ce tour » — the bot's notes, and how many its prompt carries now
 *    (server agent/promptview.ts, the same count « Ce que voit le bot » shows);
 *  - useMemorySelection: tick several notes, then « Archiver » or « Oublier » them at once (POST /memories/bulk, server
 *    memorybulk.ts), with « Annuler » in the toast: every note comes back exactly as it was (status, or out of the bin).
 */
export function MemoryCounter({ bot, total }: { bot: Bot; total: number }) {
  const t = useT();
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    let dead = false;
    api<PromptView>("GET", `/bots/${enc(bot.id)}/prompt-view`).then((r) => !dead && setShown(Number.isFinite(r.memory?.shown) ? r.memory.shown : null), () => !dead && setShown(null));
    return () => { dead = true; };
  }, [bot.id, total]);
  return <p className="memory-counter" role="status"><Icon name="brain" size={14} /> {tn("memoryx.count", total, { n: total })}{shown !== null && <> · {tn("memoryx.shown", shown, { n: shown })}</>}</p>;
}

type Done = { done: string[]; before: Record<string, string>; missing: number };

export function useMemorySelection(bot: Bot, shown: Memory[]) {
  const t = useT();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { setPicked(new Set()); }, [bot.id]);
  const visible = new Set(shown.map((m) => m.id));
  const chosen = [...picked].filter((id) => visible.has(id));
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const reload = () => useStore.getState().loadBundle(bot.id);
  const bulk = (body: Record<string, unknown>) => api<Done>("POST", "/memories/bulk", body);
  const undo = async (r: Done, deleted: boolean) => {
    if (deleted) await bulk({ action: "restore", ids: r.done });
    else {
      const byStatus = new Map<string, string[]>();
      for (const id of r.done) { const s = r.before[id] ?? "active"; byStatus.set(s, [...(byStatus.get(s) ?? []), id]); }
      for (const [status, ids] of byStatus) await bulk({ action: "status", status, ids });
    }
    await reload();
    useStore.getState().showToast(t("memoryx.undone"));
  };
  const act = async (kind: "archive" | "delete") => {
    if (!chosen.length) return;
    setBusy(true); setError(null);
    try {
      const r = await bulk(kind === "delete" ? { action: "delete", ids: chosen } : { action: "status", status: "archived" as MemoryStatus, ids: chosen });
      setPicked(new Set());
      await reload();
      useStore.getState().showToast(tn(kind === "delete" ? "memoryx.deleted" : "memoryx.archived", r.done.length, { n: r.done.length }), { label: t("common.undo"), run: () => void undo(r, kind === "delete") });
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  const box = (m: Memory) => (
    <input type="checkbox" className="memory-pick" checked={picked.has(m.id)} onChange={() => toggle(m.id)} aria-label={t("memoryx.pick", { text: m.text.slice(0, 60) })} />
  );
  const all = shown.length > 0 && chosen.length === shown.length;
  const bar = shown.length > 1 ? (
    <div className="memory-bulk" role="group" aria-label={t("memoryx.bulk")}>
      <label className="check-row memory-bulk-all"><input type="checkbox" checked={all} onChange={() => setPicked(all ? new Set() : new Set(shown.map((m) => m.id)))} /> <span>{chosen.length ? tn("memoryx.chosen", chosen.length, { n: chosen.length }) : t("memoryx.pickAll")}</span></label>
      {chosen.length > 0 && <>
        <button type="button" className="btn btn-small" disabled={busy} onClick={() => void act("archive")}><Icon name="folder" size={13} /> {t("memoryx.archive")}</button>
        <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => void act("delete")}><Icon name="trash" size={13} /> {t("memoryx.forget")}</button>
      </>}
      {error && <span className="card-error" role="alert">{error}</span>}
    </div>
  ) : null;
  return { box, bar };
}
