import { useEffect, useState } from "react";
import { api, ApiError, enc, errText } from "../api";
import { useT } from "../i18n";
import type { Bot, BotBundle } from "../types";
import { ConfirmButton, IconButton } from "./ui";

/**
 * Identity files (SOUL.md / MEMORY.md / HEARTBEAT.md): the bot's identity, memory and cadence as
 * readable documents, written back to the real stores by the server (identityfiles.ts) — deeper
 * than a plain text file: SOUL edits the bot's own description/instructions, MEMORY adds/removes
 * real memory notes, HEARTBEAT ticks the real routines on or off. Header strip = the inspector
 * summary (routines on, memories, skills) over the same bundle the other tabs read.
 */
interface IdentityView {
  revision: string;
  soul: string;
  memory: string;
  heartbeat: string;
  heartbeatRevision: string;
  memories: { id: string; text: string; date: string; pinned: boolean; status: string }[];
  routines: { id: string; name: string; enabled: boolean; describe: string }[];
  counts: { memories: number; routinesEnabled: number; routinesTotal: number };
  proposals: { seq: number; at: number; field: string; before: string; after: string; reason: string; status: string }[];
  phone: { configured: boolean; number: string | null };
}
interface SiteView { token: string; title: string; path: string; url: string; visibility: string; createdAt: number }

const ORB_HEX: Record<string, string> = {
  ink: "#475569", clay: "#b45309", ember: "#dc2626", amber: "#d97706", moss: "#65a30d",
  teal: "#0d9488", sky: "#0284c7", indigo: "#4f46e5", plum: "#9333ea", rose: "#e11d48", slate: "#64748b",
};

type Props = { bot: Bot; bundle: BotBundle | undefined };

export function BotIdentity(props: Props) {
  return <IdentityFiles key={props.bot.id} {...props} />;
}

function IdentityFiles({ bot, bundle }: Props) {
  const t = useT();
  const [view, setView] = useState<IdentityView | null>(null);
  const [tab, setTab] = useState<"soul" | "memory" | "heartbeat">("soul");
  const [soulDraft, setSoulDraft] = useState("");
  const [heartDraft, setHeartDraft] = useState("");
  const [fact, setFact] = useState("");
  const [sites, setSites] = useState<SiteView[]>([]);
  const [slug, setSlug] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");

  // Editing another tab must not discard an unsaved SOUL or advance its base
  // revision. An intervening restore must still block a stale save.
  const apply = (v: IdentityView, reset?: "soul" | "heartbeat") => {
    const keepSoul = view && reset !== "soul" && soulDraft !== view.soul;
    const keepHeart = view && reset !== "heartbeat" && heartDraft !== view.heartbeat;
    setView({ ...v,
      ...(keepSoul ? { soul: view.soul, revision: view.revision } : {}),
      ...(keepHeart ? { heartbeat: view.heartbeat, heartbeatRevision: view.heartbeatRevision } : {}),
    });
    if (!keepSoul) setSoulDraft(v.soul);
    if (!keepHeart) setHeartDraft(v.heartbeat);
  };
  useEffect(() => {
    let live = true;
    setView(null); setError(""); setSaved("");
    api<IdentityView>("GET", `/bots/${enc(bot.id)}/identity-files`)
      .then((v) => { if (live) apply(v); })
      .catch((e) => { if (live) setError(errText(e)); });
    api<{ sites: SiteView[] }>("GET", `/bots/${enc(bot.id)}/sites`)
      .then((v) => { if (live) setSites(v.sites); })
      .catch(() => { /* sites are an extra; the identity files still load */ });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bot.id]);

  const run = async (fn: () => Promise<void>, save = true) => {
    setBusy(true); setError(""); setSaved("");
    try { await fn(); if (save) setSaved(t("identity.saved")); }
    catch (e) { setError(e instanceof ApiError && e.status === 409 && (tab === "soul" || tab === "heartbeat") ? t("identityhistory.conflict") : errText(e)); }
    finally { setBusy(false); }
  };
  const saveSoul = () => run(async () => {
    const r = await api<{ soul: string; revision: string }>("PUT", `/bots/${enc(bot.id)}/identity-files/soul`, { content: soulDraft, revision: view?.revision });
    setSoulDraft(r.soul);
    if (view) setView({ ...view, soul: r.soul, revision: r.revision });
  });
  const reloadSoul = () => run(async () => {
    apply(await api<IdentityView>("GET", `/bots/${enc(bot.id)}/identity-files`), "soul");
  }, false);
  const saveHeartbeat = () => run(async () => {
    const r = await api<{ heartbeat: string; heartbeatRevision: string; changed: number }>("PUT", `/bots/${enc(bot.id)}/identity-files/heartbeat`, { content: heartDraft, revision: view?.heartbeatRevision });
    setHeartDraft(r.heartbeat);
    if (view) setView({ ...view, heartbeat: r.heartbeat, heartbeatRevision: r.heartbeatRevision });
    const fresh = await api<IdentityView>("GET", `/bots/${enc(bot.id)}/identity-files`);
    apply(fresh, "heartbeat");
  });
  const reloadHeartbeat = () => run(async () => {
    apply(await api<IdentityView>("GET", `/bots/${enc(bot.id)}/identity-files`), "heartbeat");
  }, false);
  const addMemory = () => run(async () => {
    const r = await api<IdentityView & { entry: unknown }>("POST", `/bots/${enc(bot.id)}/identity-files/memory`, { text: fact });
    setFact("");
    apply(r);
  });
  const dropMemory = (id: string) => run(async () => {
    const r = await api<IdentityView>("DELETE", `/bots/${enc(bot.id)}/identity-files/memory/${enc(id)}`);
    apply(r);
  });
  const answerProposal = (seq: number, decision: "allow" | "deny") => run(async () => {
    const r = await api<IdentityView>("POST", `/bots/${enc(bot.id)}/identity-proposals/${seq}/answer`, { decision, revision: view?.revision });
    apply(r);
  });
  const refreshSites = async () => setSites((await api<{ sites: SiteView[] }>("GET", `/bots/${enc(bot.id)}/sites`)).sites);
  const publishSite = () => run(async () => {
    await api("POST", `/bots/${enc(bot.id)}/sites`, { slug: slug.trim().toLowerCase() });
    setSlug("");
    await refreshSites();
  });
  const setSiteVisibility = (token: string, visibility: string) => run(async () => {
    await api("POST", `/bots/${enc(bot.id)}/sites/${enc(token)}/visibility`, { visibility });
    await refreshSites();
  });
  const dropSite = (token: string) => run(async () => {
    await api("DELETE", `/bots/${enc(bot.id)}/sites/${enc(token)}`);
    await refreshSites();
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
          {soulDirty && <details>
            <summary>{t("atelier.compareMine")}</summary>
            <div className="identity-proposal-cols">
              <pre className="identity-render" aria-label={t("design.diff.before")}>{view.soul}</pre>
              <pre className="identity-render" aria-label={t("design.diff.after")}>{soulDraft}</pre>
            </div>
          </details>}
          <div className="identity-tabs">
            <button type="button" className="btn" disabled={busy || !soulDirty} onClick={() => void saveSoul()}>{t("identity.save")}</button>
            {soulDirty
              ? <ConfirmButton disabled={busy} label={t("bot.discard")} confirmLabel={t("common.confirmAgain")} onConfirm={reloadSoul} />
              : <button type="button" className="btn" disabled={busy} onClick={() => void reloadSoul()}>{t("library.refresh")}</button>}
          </div>
          <h4 className="identity-h">{t("identity.proposals.title")}</h4>
          {view.proposals.length === 0 ? <p className="field-hint">{t("identity.proposals.empty")}</p> : view.proposals.map((p) => (
            <div key={p.seq} className="identity-proposal">
              <p className="identity-proposal-head"><strong>{p.field === "instructions" ? t("bot.instructions") : t("bot.about")}</strong> — {p.reason}</p>
              <div className="identity-proposal-cols">
                <pre className="identity-render">{p.before || "—"}</pre>
                <pre className="identity-render">{p.after}</pre>
              </div>
              <div className="identity-actions">
                <button type="button" className="btn btn-small" disabled={busy || soulDirty} onClick={() => void answerProposal(p.seq, "allow")}>{t("identity.proposals.allow")}</button>
                <button type="button" className="btn btn-small" disabled={busy || soulDirty} onClick={() => void answerProposal(p.seq, "deny")}>{t("identity.proposals.deny")}</button>
              </div>
            </div>
          ))}
        </>
      )}

      {tab === "memory" && (
        <>
          <pre className="identity-render">{view.memory}</pre>
          <form className="identity-add" onSubmit={(e) => { e.preventDefault(); if (fact.trim()) void addMemory(); }}>
            <input className="input" value={fact} onChange={(e) => setFact(e.target.value)} disabled={busy} placeholder={t("identity.memory.addPh")} aria-label={t("identity.memory.addPh")} maxLength={2000} />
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
            {heartDirty
              ? <ConfirmButton disabled={busy} label={t("bot.discard")} confirmLabel={t("common.confirmAgain")} onConfirm={reloadHeartbeat} />
              : <button type="button" className="btn" disabled={busy} onClick={() => void reloadHeartbeat()}>{t("library.refresh")}</button>}
          </div>
          <h4 className="identity-h">{t("identity.phone.title")}</h4>
          <p className="field-hint">{view.phone.number ? t("identity.phone.configured", { number: view.phone.number }) : t("identity.phone.notConfigured")}</p>
        </>
      )}

      <h4 className="identity-h">{t("botSites.title")}</h4>
      {sites.length === 0 ? <p className="field-hint">{t("botSites.empty")}</p> : (
        <ul className="identity-entries">
          {sites.map((s) => (
            <li key={s.token}>
              <span className="identity-entry-text"><a href={s.url} target="_blank" rel="noreferrer">{s.title}</a> <span className="muted small">({s.path})</span></span>
              <button type="button" className="btn btn-small" disabled={busy} onClick={() => void setSiteVisibility(s.token, s.visibility === "private" ? "link" : "private")}>{s.visibility === "private" ? t("botSites.visibility.link") : t("botSites.visibility.private")}</button>
              <IconButton icon="close" label={t("botSites.delete")} disabled={busy} onClick={() => void dropSite(s.token)} />
            </li>
          ))}
        </ul>
      )}
      <form className="identity-add" onSubmit={(e) => { e.preventDefault(); if (slug.trim()) void publishSite(); }}>
        <input className="input" value={slug} onChange={(e) => setSlug(e.target.value)} disabled={busy} placeholder={t("botSites.slugPh")} aria-label={t("botSites.slugPh")} maxLength={60} />
        <button type="submit" className="btn" disabled={busy || !slug.trim()}>{t("botSites.publish")}</button>
      </form>
    </div>
  );
}
