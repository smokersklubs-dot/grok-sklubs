/**
 * Spec 09, V1-040 / V1-045 — « Ce que le bot sait de moi » for a person of the workspace on a shared bot (their own
 * preferences: add, change, delete one, delete all; and, said plainly, what else the bot works with), and, on the bot's
 * sharing panel, the owner's view: how many preferences each person has, never their text. Server: server/src/memberprefs.ts.
 */
import { useEffect, useState } from "react";
import { api, errText } from "../api";
import { tn, useT } from "../i18n";
import type { Bot } from "../types";
import { Icon } from "./Icon";
import { ConfirmButton, ErrorNote, IconButton } from "./ui";
import "../styles/aboutme.css";

interface Pref { id: string; text: string; source: "member" | "bot"; createdAt: number; updatedAt: number }
interface AboutMe { prefs: Pref[]; max: number; maxChars: number; ownerName: string; workspaceName: string; applies: boolean; canEdit: boolean; hasInstructions: boolean }
interface Counts { members: { userId: string; name: string; count: number }[] }

const path = (bot: Bot, rest = "") => `/bots/${encodeURIComponent(bot.id)}/about-me${rest}`;

export function AboutMePanel({ bot }: { bot: Bot }) {
  const t = useT();
  const [data, setData] = useState<AboutMe | null>(null);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setData(null); void api<AboutMe>("GET", path(bot)).then(setData, () => setData(null)); }, [bot.id]);
  if (!data) return null;
  const run = async (method: string, rest: string, body?: unknown, after?: () => void) => {
    setError(null); setBusy(true);
    try { setData(await api<AboutMe>(method, path(bot, rest), body)); after?.(); } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  const add = () => { if (draft.trim()) void run("POST", "/prefs", { text: draft }, () => setDraft("")); };
  const full = data.prefs.length >= data.max;
  return (
    <section className="section about-me" aria-labelledby={`about-me-${bot.id}`}>
      <div className="section-head">
        <h3 id={`about-me-${bot.id}`}>{t("aboutMe.title")}</h3>
        <span className="about-me-count" aria-label={t("aboutMe.countAria", { n: data.prefs.length, max: data.max })}>{data.prefs.length}/{data.max}</span>
      </div>
      <p className="about-me-intro">{t("aboutMe.intro", { bot: bot.name })}</p>
      {!data.applies && <p className="about-me-note" role="note"><Icon name="info" size={14} /> {t("aboutMe.notApplied")}</p>}
      {data.prefs.length ? (
        <ul className="about-me-list">
          {data.prefs.map((p) => (
            <li key={p.id} className="about-me-item">
              {editing?.id === p.id ? (
                <form className="about-me-edit" onSubmit={(e) => { e.preventDefault(); void run("PUT", `/prefs/${encodeURIComponent(p.id)}`, { text: editing.text }, () => setEditing(null)); }}>
                  <input className="input" value={editing.text} maxLength={data.maxChars} autoFocus aria-label={t("aboutMe.edit")} onChange={(e) => setEditing({ id: p.id, text: e.target.value })} />
                  <div className="about-me-edit-actions">
                    <button type="button" className="btn btn-small btn-ghost" onClick={() => setEditing(null)}>{t("aboutMe.cancel")}</button>
                    <button type="submit" className="btn btn-small btn-primary" disabled={busy || !editing.text.trim()}>{t("aboutMe.save")}</button>
                  </div>
                </form>
              ) : (
                <>
                  <div className="about-me-text">
                    <span>{p.text}</span>
                    <span className="about-me-source">{t(p.source === "bot" ? "aboutMe.byBot" : "aboutMe.byMe")}</span>
                  </div>
                  <div className="about-me-actions">
                    {data.canEdit && <IconButton icon="edit" size={15} label={t("aboutMe.edit")} onClick={() => setEditing({ id: p.id, text: p.text })} />}
                    <IconButton icon="trash" size={15} label={t("aboutMe.delete")} onClick={() => void run("DELETE", `/prefs/${encodeURIComponent(p.id)}`)} />
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="about-me-empty"><Icon name="sparkle" size={15} /> {t("aboutMe.empty")}</p>
      )}
      {data.canEdit ? (
        <form className="about-me-add" onSubmit={(e) => { e.preventDefault(); add(); }}>
          <input className="input" value={draft} maxLength={data.maxChars} disabled={full} placeholder={t("aboutMe.placeholder")} aria-label={t("aboutMe.addAria")} onChange={(e) => setDraft(e.target.value)} />
          <button type="submit" className="btn btn-small btn-primary" disabled={busy || full || !draft.trim()}><Icon name="plus" size={14} /> {t("aboutMe.add")}</button>
        </form>
      ) : (
        <p className="field-hint">{t("aboutMe.readOnly")}</p>
      )}
      {full && <p className="field-hint">{t("aboutMe.full", { max: data.max })}</p>}
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
      {data.prefs.length > 0 && (
        <div className="about-me-clear">
          <ConfirmButton className="btn btn-small btn-ghost-danger" icon="trash" label={t("aboutMe.deleteAll")} confirmLabel={t("aboutMe.deleteAllConfirm")} onConfirm={() => run("DELETE", "/prefs")} />
        </div>
      )}
      <div className="about-me-also">
        <h4>{t("aboutMe.alsoTitle")}</h4>
        <ul>
          {data.hasInstructions && <li><Icon name="book" size={14} /> <span>{t("aboutMe.alsoInstructions", { owner: data.ownerName })}</span></li>}
          <li><Icon name="brain" size={14} /> <span>{t("aboutMe.alsoMemory", { owner: data.ownerName })}</span></li>
          <li><Icon name="chat" size={14} /> <span>{t("aboutMe.alsoChat", { owner: data.ownerName })}</span></li>
        </ul>
      </div>
      <p className="about-me-privacy"><Icon name="lock" size={13} /> {t("aboutMe.privacy", { owner: data.ownerName })}</p>
    </section>
  );
}

/** The owner, on the bot's sharing panel: who keeps preferences with it, how many — never what they say. */
export function MemberPrefsOwner({ bot }: { bot: Bot }) {
  const t = useT();
  const [data, setData] = useState<Counts | null>(null);
  const [error, setError] = useState<string | null>(null);
  const url = `/bots/${encodeURIComponent(bot.id)}/member-prefs`;
  useEffect(() => { void api<Counts>("GET", url).then(setData, () => setData(null)); }, [url]);
  if (!data) return null;
  return (
    <fieldset className="field member-prefs-owner">
      <legend className="field-label">{t("memberPrefs.title")}</legend>
      <p className="field-hint">{t("memberPrefs.hint")}</p>
      {data.members.length ? (
        <ul className="member-prefs-list">
          {data.members.map((m) => (
            <li key={m.userId}>
              <span className="member-prefs-name"><Icon name="user" size={14} /> {m.name}</span>
              <span className="chip">{tn("memberPrefs.count", m.count)}</span>
              <ConfirmButton className="btn btn-small btn-ghost-danger" label={t("memberPrefs.purge")} confirmLabel={t("memberPrefs.purgeConfirm")} ariaLabel={t("memberPrefs.purgeAria", { name: m.name })}
                onConfirm={async () => { setError(null); try { setData(await api<Counts>("DELETE", `${url}/${encodeURIComponent(m.userId)}`)); } catch (e) { setError(errText(e)); } }} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">{t("memberPrefs.none")}</p>
      )}
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
    </fieldset>
  );
}
