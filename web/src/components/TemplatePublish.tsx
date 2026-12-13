import { useEffect, useId, useState } from "react";
import { api, errText } from "../api";
import { useT } from "../i18n";
import { useStore } from "../store";
import { TEMPLATE_ICONS } from "../types";
import type { TemplateSummary, Workspace } from "../types";
import type { PublishedList, PublishedTemplate, PublishScope } from "../../../server/src/clientshared/templatepublish";
import { Avatar } from "./Avatar";
import { Icon, type IconName } from "./Icon";
import { CopyButton, ErrorNote } from "./ui";
import "./TemplatePublish.css";

/* Spec 09 V1-073, V1-075, V1-076 (server/src/templatepublish.ts, teamfile.ts; docs/MODELES-EQUIPE.md): publishing a team
   file with a link (« Mon équipe » or « Public (avec le lien) »), the author's own publications, the author's setup steps
   (edited in the export, shown before and after creating) and the gallery's « En avant » band. */

export const SETUP_MAX = 10;
const STEP_MAX = 300;
/** A link to a template: `?template=<id>` opens its preview once signed in. */
export const TEMPLATE_LINK_ID = /^(pub-[A-Za-z0-9_-]{20,40}|[a-z0-9-]{1,64}|srv-[a-z0-9-]{1,60})$/;
export const linkOf = (p: PublishedTemplate) => p.url ?? `${window.location.origin}${p.path}`;
export const iconOf = (icon: string): IconName => ((TEMPLATE_ICONS as readonly string[]).includes(icon) ? (icon as IconName) : "users");

/** The app opened with `?template=…` (a link someone sent): the gallery opens on that template's preview. */
export function useTemplateLink() {
  const openModal = useStore((s) => s.openModal);
  useEffect(() => {
    const url = new URL(window.location.href);
    const id = url.searchParams.get("template");
    if (!id) return;
    url.searchParams.delete("template");
    window.history.replaceState(window.history.state, "", url);
    if (TEMPLATE_LINK_ID.test(id)) openModal({ kind: "templates", open: id });
  }, [openModal]);
}

/** V1-075, in the export: the steps the recipient follows, one line each, 10 at most. */
export function SetupStepsEditor({ steps, onChange }: { steps: string[]; onChange: (s: string[]) => void }) {
  const t = useT();
  const uid = useId();
  return (
    <fieldset className="grok-group tpl-setup-edit">
      <legend>{t("tpl.setupEdit")}</legend>
      <p className="muted small">{t("tpl.setupEditHint")}</p>
      {steps.length > 0 && (
        <ol className="tpl-setup-inputs">
          {steps.map((s, i) => (
            <li key={i}>
              <span className="tpl-step-num" aria-hidden="true">{i + 1}</span>
              <input id={`${uid}${i}`} className="input input-small" value={s} maxLength={STEP_MAX} aria-label={t("tpl.setupStep", { n: i + 1 })}
                onChange={(e) => onChange(steps.map((x, j) => (j === i ? e.target.value : x)))} />
              <button type="button" className="btn btn-ghost btn-small" aria-label={t("tpl.setupRemove", { n: i + 1 })} onClick={() => onChange(steps.filter((_, j) => j !== i))}>
                <Icon name="close" size={13} />
              </button>
            </li>
          ))}
        </ol>
      )}
      {steps.length < SETUP_MAX && (
        <button type="button" className="btn btn-small tpl-setup-add" onClick={() => onChange([...steps, ""])}><Icon name="plus" size={13} /> {t("tpl.setupAdd")}</button>
      )}
    </fieldset>
  );
}

/** V1-075: the author's steps — a numbered notice in the preview, a checklist once the bots are created. */
export function SetupSteps({ steps, checklist }: { steps: string[]; checklist?: boolean }) {
  const t = useT();
  const [done, setDone] = useState<boolean[]>(() => steps.map(() => false));
  if (!steps.length) return null;
  return (
    <section className={`tpl-setup ${checklist ? "is-checklist" : ""}`} aria-label={t("tpl.setupTitle")}>
      <header className="tpl-setup-head">
        <Icon name="tasks" size={15} />
        <strong>{t(checklist ? "tpl.setupDone" : "tpl.setupTitle")}</strong>
        {checklist && <span className="muted small">{done.filter(Boolean).length}/{steps.length}</span>}
      </header>
      <ol className="tpl-setup-list">
        {steps.map((s, i) => (
          <li key={i} className={done[i] ? "is-done" : ""}>
            {checklist ? (
              <label className="tpl-setup-check">
                <input type="checkbox" checked={done[i]} onChange={(e) => setDone((d) => d.map((x, j) => (j === i ? e.target.checked : x)))} />
                <span>{s}</span>
              </label>
            ) : (
              <><span className="tpl-step-num" aria-hidden="true">{i + 1}</span><span>{s}</span></>
            )}
          </li>
        ))}
      </ol>
      {!checklist && <p className="note-line small"><Icon name="shield" size={13} /> <span>{t("tpl.setupNote")}</span></p>}
    </section>
  );
}

/** V1-076: the « En avant » band — built-in and server templates the file marks `featured` (never a user's publication). */
export function FeaturedBand({ items, busy, onOpen }: { items: TemplateSummary[]; busy: boolean; onOpen: (tp: TemplateSummary) => void }) {
  const t = useT();
  if (!items.length) return null;
  return (
    <section className="tpl-featured" aria-labelledby="tpl-featured-title">
      <h3 id="tpl-featured-title" className="tpl-featured-title"><Icon name="sparkle" size={14} /> {t("tpl.featured")}</h3>
      <ul className="tpl-featured-row">
        {items.map((tp) => (
          <li key={tp.id}>
            <button type="button" className="tpl-feature-card" disabled={busy} onClick={() => onOpen(tp)} aria-label={`${t("tpl.use")} : ${tp.title}`}>
              <span className="tpl-feature-top">
                <span className="tpl-icon"><Icon name={iconOf(tp.icon)} size={18} /></span>
                <span className="tpl-faces" aria-hidden="true">
                  {tp.bots.slice(0, 3).map((b, i) => <Avatar key={i} shape={b.look.shape ?? "pebble"} color={b.look.color ?? "slate"} name={b.name} character={b.look.character} size={28} />)}
                </span>
              </span>
              <span className="tpl-card-title">{tp.title}</span>
              <span className="tpl-card-desc">{tp.description}</span>
              {tp.author && <span className="tpl-card-by">{t("tpl.by", { name: tp.author })}</span>}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

const scopeText = (t: ReturnType<typeof useT>, p: PublishedTemplate) => (p.scope === "team" ? t("tpl.fromTeam", { name: p.workspace ?? t("tpl.pubTeam") }) : t("tpl.minePublic"));

/** V1-073, in the gallery: the caller's own publications — open, copy the link, stop publishing. */
export function MyPublished({ busy, onOpen }: { busy: boolean; onOpen: (id: string) => void }) {
  const t = useT();
  const [list, setList] = useState<PublishedList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    api<PublishedList>("GET", "/templates/published").then((r) => { if (alive) setList(r); }, () => { if (alive) setList(null); });
    return () => { alive = false; };
  }, []);
  const unpublish = async (p: PublishedTemplate) => {
    setWorking(p.id);
    setError(null);
    try {
      await api("DELETE", `/templates/published/${encodeURIComponent(p.id)}`);
      setList((cur) => (cur ? { ...cur, items: cur.items.filter((x) => x.id !== p.id) } : cur));
      useStore.getState().showToast(t("tpl.unpublished"));
    } catch (e) {
      setError(errText(e));
    } finally {
      setWorking(null);
    }
  };
  if (!list?.items.length) return null;
  return (
    <section className="tpl-mine" aria-labelledby="tpl-mine-title">
      <h3 id="tpl-mine-title" className="tpl-mine-title"><Icon name="send" size={14} /> {t("tpl.mine")} <span className="muted small">{list.items.length}/{list.max}</span></h3>
      <ul className="tpl-mine-list">
        {list.items.map((p) => (
          <li key={p.id} className="tpl-mine-row">
            <span className={`tpl-scope-dot is-${p.scope}`} aria-hidden="true"><Icon name={p.scope === "team" ? "users" : "globe"} size={13} /></span>
            <span className="tpl-mine-text">
              <strong className="truncate">{p.title}</strong>
              <span className="muted small">{scopeText(t, p)} · {t("tpl.mineBots", { n: p.bots })}</span>
            </span>
            <span className="tpl-mine-actions">
              <button type="button" className="btn btn-ghost btn-small" disabled={busy} onClick={() => onOpen(p.id)}><Icon name="eye" size={13} /> {t("tpl.mineOpen")}</button>
              <CopyButton text={linkOf(p)} label={t("tpl.pubCopy")} />
              <button type="button" className="btn btn-ghost btn-small" disabled={working === p.id} onClick={() => void unpublish(p)} aria-label={`${t("tpl.unpublish")} : ${p.title}`}><Icon name="close" size={12} /> {t("tpl.unpublish")}</button>
            </span>
          </li>
        ))}
      </ul>
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
    </section>
  );
}

/** V1-073, after « Préparer le fichier »: choose who can open it, publish, get the link. */
export function PublishPanel({ text }: { text: string }) {
  const t = useT();
  const uid = useId();
  const [scope, setScope] = useState<PublishScope>("team");
  const [spaces, setSpaces] = useState<Workspace[] | null>(null);
  const [wsId, setWsId] = useState("");
  const [rights, setRights] = useState<{ publicLinks: boolean; teamPlan: boolean } | null>(null);
  const [done, setDone] = useState<PublishedTemplate | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    api<{ workspaces: Workspace[] }>("GET", "/workspaces").then((r) => {
      if (!alive) return;
      const mine = r.workspaces.filter((w) => w.role !== "viewer");
      setSpaces(mine);
      setWsId((cur) => cur || mine[0]?.id || "");
      if (!mine.length) setScope("public");
    }, () => { if (alive) { setSpaces([]); setScope("public"); } });
    api<PublishedList>("GET", "/templates/published").then((r) => { if (alive) setRights({ publicLinks: r.publicLinks, teamPlan: r.teamPlan }); }, () => undefined);
    return () => { alive = false; };
  }, []);
  // A new file (« Changer la sélection » then « Préparer ») is a new publication.
  useEffect(() => { setDone(null); }, [text]);

  const teamOk = !!spaces?.length && rights?.teamPlan !== false;
  const publicOk = rights?.publicLinks !== false;
  const canGo = !busy && (scope === "team" ? teamOk && !!wsId : publicOk);
  const publish = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ item: PublishedTemplate; masked: number }>("POST", "/templates/published", { text, scope, workspaceId: scope === "team" ? wsId : undefined });
      setDone(r.item);
      useStore.getState().showToast(t("tpl.pubToast"));
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="tpl-publish" aria-labelledby={`${uid}title`}>
      <h3 id={`${uid}title`} className="tpl-publish-title"><Icon name="send" size={15} /> {t("tpl.pubTitle")}</h3>
      {!done ? (
        <>
          <p className="muted small">{t("tpl.pubHint")}</p>
          <div className="tpl-scope" role="radiogroup" aria-label={t("tpl.pubScopeLabel")}>
            {(["team", "public"] as const).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={scope === k} className={`tpl-scope-opt ${scope === k ? "is-active" : ""}`} onClick={() => setScope(k)}>
                <span className={`tpl-scope-dot is-${k}`} aria-hidden="true"><Icon name={k === "team" ? "users" : "globe"} size={15} /></span>
                <span className="tpl-scope-text">
                  <strong>{t(k === "team" ? "tpl.pubTeam" : "tpl.pubPublic")}</strong>
                  <span className="muted small">{t(k === "team" ? "tpl.pubTeamHint" : "tpl.pubPublicHint")}</span>
                </span>
                <span className="tpl-scope-tick" aria-hidden="true">{scope === k && <Icon name="check" size={13} />}</span>
              </button>
            ))}
          </div>
          {scope === "team" && spaces !== null && (
            spaces.length === 0 ? <p className="note-line small"><Icon name="info" size={13} /> <span>{t("tpl.pubNoWorkspace")}</span></p>
              : rights?.teamPlan === false ? <p className="note-line small warn-text"><Icon name="lock" size={13} /> <span>{t("tpl.pubTeamPlan")}</span></p>
              : (
                <label className="field tpl-publish-ws">
                  <span className="field-label">{t("tpl.pubWorkspace")}</span>
                  <select className="input" value={wsId} onChange={(e) => setWsId(e.target.value)}>
                    {spaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                  </select>
                </label>
              )
          )}
          {scope === "public" && !publicOk && <p className="note-line small warn-text"><Icon name="lock" size={13} /> <span>{t("tpl.pubPublicOff")}</span></p>}
          <div className="tpl-publish-go">
            <button type="button" className="btn btn-primary" disabled={!canGo} onClick={() => void publish()}><Icon name="send" size={14} /> {t(busy ? "common.working" : "tpl.pubGo")}</button>
          </div>
        </>
      ) : (
        <div className="tpl-published" role="status">
          <p className="tpl-published-head"><Icon name="check" size={15} /> <span>{t("tpl.pubDone")}</span> <span className="chip">{scopeText(t, done)}</span></p>
          <div className="tpl-link-row">
            <input className="input tpl-link" readOnly value={linkOf(done)} aria-label={t("tpl.pubLink")} onFocus={(e) => e.currentTarget.select()} />
            <CopyButton text={linkOf(done)} label={t("tpl.pubCopy")} className="btn btn-primary" />
          </div>
          <p className="muted small">{t("tpl.pubAfter")}</p>
        </div>
      )}
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
    </section>
  );
}
