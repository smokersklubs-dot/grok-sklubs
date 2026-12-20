import { useEffect, useState } from "react";
import { api, enc, errText } from "../api";
import { useT } from "../i18n";
import type { Bot, BotBundle } from "../types";
import { IconButton } from "./ui";

/**
 * Identity files (SOUL.md / MEMORY.md / HEARTBEAT.md): the bot's identity, memory and cadence as
 * readable documents, written back to the real stores by the server (identityfiles.ts) — deeper
 * than a plain text file: SOUL edits the bot's own description/instructions, MEMORY adds/removes
 * real memory notes, HEARTBEAT ticks the real routines on or off. Header strip = the inspector
 * summary (routines on, memories, skills) over the same bundle the other tabs read.
 */
interface IdentityView {
  soul: string;
  memory: string;
  heartbeat: string;
  memories: { id: string; text: string; date: string; pinned: boolean; status: string }[];
  routines: { id: string; name: string; enabled: boolean; describe: string }[];
  counts: { memories: number; routinesEnabled: number; routinesTotal: number };
}

const ORB_HEX: Record<string, string> = {
  ink: "#475569", clay: "#b45309", ember: "#dc2626", amber: "#d97706", moss: "#65a30d",
  teal: "#0d9488", sky: "#0284c7", indigo: "#4f46e5", plum: "#9333ea", rose: "#e11d48", slate: "#64748b",
};

export function BotIdentity({ bot, bundle }: { bot: Bot; bundle: BotBundle | undefined }) {
  const t = useT();
  const [view, setView] = useState<IdentityView | null>(null);
  const [tab, setTab] = useState<"soul" | "memory" | "heartbeat">("soul");
  const [soulDraft, setSoulDraft] = useState("");
  const [heartDraft, setHeartDraft] = useState("");
  const [fact, setFact] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");

  const apply = (v: IdentityView) => {
    setView(v);
    setSoulDraft(v.soul);
    setHeartDraft(v.heartbeat);
  };
  useEffect(() => {
    let live = true;
    setView(null); setError(""); setSaved("");
    api<IdentityView>("GET", `/bots/${enc(bot.id)}/identity-files`)
      .then((v) => { if (live) apply(v); })
      .catch((e) => { if (live) setError(errText(e)); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bot.id]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError(""); setSaved("");
    try { await fn(); setSaved(t("identity.saved")); }
    catch (e) { setError(errText(e)); }
    finally { setBusy(false); }
  };
  const saveSoul = () => run(async () => {
    const r = await api<{ soul: string }>("PUT", `/bots/${enc(bot.id)}/identity-files/soul`, { content: soulDraft });
    setSoulDraft(r.soul);
    if (view) setView({ ...view, soul: r.soul });
  });
  const saveHeartbeat = () => run(async () => {
    const r = await api<{ heartbeat: string; changed: number }>("PUT", `/bots/${enc(bot.id)}/identity-files/heartbeat`, { content: heartDraft });
    setHeartDraft(r.heartbeat);
    const fresh = await api<IdentityView>("GET", `/bots/${enc(bot.id)}/identity-files`);
    apply(fresh);
  });
  const addMemory = () => run(async () => {
    const r = await api<IdentityView & { entry: unknown }>("POST", `/bots/${enc(bot.id)}/identity-files/memory`, { text: fact });
    setFact("");
    apply(r);
  });
  const dropMemory = (id: string) => run(async () => {
    const r = await api<IdentityView>("DELETE", `/bots/${enc(bot.id)}/identity-files/memory/${enc(id)}`);
    apply(r);
  });

  if (!view) return <div className="settings-pane">{error ? <p className="error-text" role="alert">{error}</p> : <p className="muted">{t("common.loading")}</p>}</div>;
  const orb = bot.character?.customColor || ORB_HEX[bot.color] || "#4f46e5";
  const soulDirty = soulDraft !== view.soul;
  const heartDirty = heartDraft !== view.heartbeat;

  return (
    <div className="settings-pane identity-pane">
      <div className="identity-head">
        <span className="bot-orb" style={{ "--orb": orb } as React.CSSProperties} aria-hidden="true" />
        <div className="identity-head-text">
          <h3>{bot.name}</h3>
          {bot.label && <p className="muted">{bot.label}</p>}
          <div className="identity-strip" aria-label={t("botSettings.tab.identity")}>
            <span className="chip">{t("identity.strip.routines", { on: view.counts.routinesEnabled, total: view.counts.routinesTotal })}</span>
            <span className="chip">{t("identity.strip.memories", { n: view.counts.memories })}</span>
            {bundle ? <span className="chip">{t("identity.strip.skills", { n: bundle.skills.length })}</span> : null}
          </div>
        </div>
      </div>

      <div className="identity-tabs" role="tablist" aria-label={t("botSettings.tab.identity")}>
        {([["soul", "SOUL.md"], ["memory", "MEMORY.md"], ["heartbeat", "HEARTBEAT.md"]] as const).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={`btn btn-small${tab === id ? " is-on" : ""}`} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>

      {error && <p className="error-text" role="alert">{error}</p>}
      {saved && <p className="field-hint" role="status">{saved}</p>}

      {tab === "soul" && (
        <>
          <p className="field-hint">{t("identity.soul.hint")}</p>
          <textarea className="input identity-file-area" rows={16} value={soulDraft} disabled={busy} onChange={(e) => setSoulDraft(e.target.value)} aria-label="SOUL.md" />
          <div className="identity-actions">
            <button type="button" className="btn" disabled={busy || !soulDirty} onClick={() => void saveSoul()}>{t("identity.save")}</button>
          </div>
        </>
      )}

      {tab === "memory" && (
        <>
          <pre className="identity-render">{view.memory}</pre>
          <form className="identity-add" onSubmit={(e) => { e.preventDefault(); if (fact.trim()) void addMemory(); }}>
            <input className="input" value={fact} disabled={busy} placeholder={t("identity.memory.addPh")} aria-label={t("identity.memory.addPh")} maxLength={2000} />
            <button type="submit" className="btn" disabled={busy || !fact.trim()}>{t("identity.memory.add")}</button>
          </form>
          <ul className="identity-entries">
            {view.memories.map((m) => (
              <li key={m.id}>
                <span className="identity-entry-text">{m.text}</span>
                <span className="muted small">{m.date}</span>
                <IconButton icon="close" label={t("identity.memory.delete")} disabled={busy} onClick={() => void dropMemory(m.id)} />
              </li>
            ))}
          </ul>
        </>
      )}

      {tab === "heartbeat" && (
        <>
          <p className="field-hint">{t("identity.heartbeat.hint")}</p>
          <textarea className="input identity-file-area" rows={12} value={heartDraft} disabled={busy} onChange={(e) => setHeartDraft(e.target.value)} aria-label="HEARTBEAT.md" />
          <div className="identity-actions">
            <button type="button" className="btn" disabled={busy || !heartDirty} onClick={() => void saveHeartbeat()}>{t("identity.save")}</button>
          </div>
        </>
      )}
    </div>
  );
}
