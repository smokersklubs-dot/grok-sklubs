import { useEffect, useMemo, useState } from "react";
import { api, errText } from "../api";
import { useT } from "../i18n";
import { sortedBots, useStore } from "../store";
import type { CommunityDetail, CommunityItem, CommunityList } from "../../../server/src/clientshared/community";
import { canShare, communityShown, type CommunityKindFilter, type ShareForm } from "../lib/community";
import { Icon } from "./Icon";
import { ConfirmButton, ErrorNote } from "./ui";

/* « Communauté » (server/src/community.ts, docs/COMMUNAUTE.md): what the accounts of this server chose to share. Every
   item shows its whole content and security check before it is installed as a private copy (a skill as a draft, an app
   without any data). Sharing needs a title and the consent box. The server operator sees hidden items and moderates. */

interface Source { id: string; label: string }

function Item({ item, moderator, onChanged, onError }: { item: CommunityItem; moderator: boolean; onChanged: () => void; onError: (e: string) => void }) {
  const t = useT();
  const bots = useStore((s) => s.bots);
  const agents = sortedBots(bots).filter((b) => b.kind === "agent");
  const [detail, setDetail] = useState<CommunityDetail | null>(null);
  const [picked, setBotId] = useState("");
  // The bots may arrive after the card: default to the first one until a bot is picked.
  const botId = agents.some((b) => b.id === picked) ? picked : agents[0]?.id ?? "";
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); try { await fn(); } catch (e) { onError(errText(e)); } finally { setBusy(false); } };
  const view = () => run(async () => setDetail(await api<CommunityDetail>("GET", `/community/${encodeURIComponent(item.id)}`)));
  const install = () => run(async () => {
    await api("POST", `/community/${encodeURIComponent(item.id)}/install`, { botId });
    const name = bots[botId]?.name ?? "";
    setDone(t(item.kind === "skill" ? "comm.installedSkill" : "comm.installedApp", { name }));
    onChanged();
  });
  const act = (path: string, body?: unknown, method = "POST") => run(async () => { await api(method as "POST", `/community/${encodeURIComponent(item.id)}${path}`, body); onChanged(); });
  return (
    <li className="cat-card">
      <div className="cat-card-title">
        <h3>{item.title}</h3>
        <p className="cat-meta">
          <span className="chip">{t(item.kind === "skill" ? "comm.badge.skill" : "comm.badge.app")}</span>
          <span className="cat-who"><Icon name="users" size={13} /> {t("comm.by", { name: item.author || t("comm.anon") })}</span>
          <span className="muted small">{t("comm.version", { n: item.version })} · {t("comm.installs", { n: item.installs })}</span>
          {item.mine && <span className="cat-installed"><Icon name="check" size={12} /> {t("comm.mine")}</span>}
        </p>
      </div>
      {item.summary && <p className="cat-pitch">{item.summary}</p>}
      {item.status === "hidden" && <p className="callout is-warn small">{t(item.hiddenReason === "operator" ? "comm.hidden.operator" : "comm.hidden.reports")}</p>}
      {moderator && item.reports > 0 && <p className="muted small">{t("comm.reports", { n: item.reports })}</p>}
      {detail ? (
        <div className="cat-more">
          <p className="cat-label">{detail.findings.length ? t("comm.findings", { n: detail.findings.length }) : t("comm.findingsNone")}</p>
          {detail.skill && <pre className="cat-instructions">{`${detail.skill.name}\n${detail.skill.description}\n\n${detail.skill.body}`}</pre>}
          {detail.app && <>{detail.app.files.length > 0 && <p className="muted small">{t("comm.files", { list: detail.app.files.join(", ") })}</p>}<pre className="cat-instructions">{detail.app.html}</pre></>}
        </div>
      ) : <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => void view()}><Icon name="eye" size={14} /> {t("comm.view")}</button>}
      {done && <p className="callout is-ok small" role="status"><Icon name="check" size={14} /> {done}</p>}
      <div className="cat-actions">
        {item.status === "listed" && agents.length > 0 && <>
          <label className="sr-only" htmlFor={`comm-bot-${item.id}`}>{t("comm.installTo")}</label>
          <select id={`comm-bot-${item.id}`} className="input input-small" value={botId} onChange={(e) => setBotId(e.target.value)} aria-label={t("comm.installTo")}>
            {agents.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
          <button type="button" className="btn btn-small btn-primary" disabled={busy || !botId} onClick={() => void install()} aria-label={`${t("comm.install")} : ${item.title}`}>
            <Icon name="plus" size={14} /> {t(busy ? "common.working" : "comm.install")}
          </button>
        </>}
        {!item.mine && (item.reported
          ? <span className="muted small">{t("comm.reported")}</span>
          : <ConfirmButton className="btn btn-small btn-ghost" label={t("comm.report")} confirmLabel={t("comm.reportConfirm")} onConfirm={() => act("/report", {})} />)}
        {moderator && (item.status === "listed"
          ? <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => void act("/moderate", { action: "hide" })}>{t("comm.hide")}</button>
          : <button type="button" className="btn btn-small btn-ghost" disabled={busy} onClick={() => void act("/moderate", { action: "restore" })}>{t("comm.restore")}</button>)}
        {(item.mine || moderator) && <ConfirmButton className="btn btn-small btn-ghost-danger" label={t(item.mine ? "comm.remove" : "comm.delete")} confirmLabel={t("comm.removeConfirm")} onConfirm={() => act("", undefined, "DELETE")} />}
      </div>
    </li>
  );
}

function Share({ count, max, onShared, onError }: { count: number; max: number; onShared: () => void; onError: (e: string) => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<ShareForm & { summary: string; author: string }>({ kind: "", source: "", title: "", consent: false, summary: "", author: "" });
  const [sources, setSources] = useState<Source[]>([]);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    if (!form.kind) { setSources([]); return; }
    let alive = true;
    const load = form.kind === "skill"
      ? api<{ report: { skills: { skillId: string; name: string; botName: string }[] } }>("GET", "/skills/health").then((r) => r.report.skills.map((s) => ({ id: s.skillId, label: `${s.name} · ${s.botName}` })))
      : api<{ pages: { token: string; title: string; artifact: boolean }[] }>("GET", "/pages").then((r) => r.pages.filter((p) => p.artifact).map((p) => ({ id: p.token, label: p.title })));
    load.then((s) => { if (alive) setSources(s); }).catch((e) => { if (alive) onError(errText(e)); });
    return () => { alive = false; };
  }, [form.kind, onError]);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const submit = async () => {
    setBusy(true);
    try {
      const body = { kind: form.kind, title: form.title, summary: form.summary, authorLabel: form.author, consent: form.consent, ...(form.kind === "skill" ? { skillId: form.source } : { token: form.source }) };
      const r = await api<{ item: CommunityItem }>("POST", "/community", body);
      setDone(t("comm.share.done", { title: r.item.title }));
      setForm({ kind: "", source: "", title: "", consent: false, summary: "", author: "" }); setOpen(false);
      onShared();
    } catch (e) { onError(errText(e)); } finally { setBusy(false); }
  };
  return (
    <div className="cat-todo">
      {done && <p className="callout is-ok small" role="status"><Icon name="check" size={14} /> {done}</p>}
      {!open ? (
        <div className="comm-share-row">
          <button type="button" className="btn btn-small" onClick={() => { setOpen(true); setDone(null); }}><Icon name="upload" size={14} /> {t("comm.share.open")}</button>
          <span className="muted small">{t("comm.share.count", { n: count, max })}</span>
        </div>
      ) : (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); if (canShare(form)) void submit(); }}>
          <h3>{t("comm.share.title")}</h3>
          <p className="muted small">{t("comm.share.intro")}</p>
          <label className="field"><span>{t("comm.share.kind")}</span>
            <select className="input" value={form.kind} onChange={(e) => set({ kind: e.target.value as ShareForm["kind"], source: "" })}>
              <option value="">{t("comm.share.pick")}</option>
              <option value="skill">{t("comm.share.skill")}</option>
              <option value="app">{t("comm.share.app")}</option>
            </select>
          </label>
          {form.kind && <label className="field"><span>{t(form.kind === "skill" ? "comm.share.skill" : "comm.share.app")}</span>
            <select className="input" value={form.source} onChange={(e) => { const s = sources.find((x) => x.id === e.target.value); set({ source: e.target.value, title: form.title || (s?.label.split(" · ")[0] ?? "") }); }}>
              <option value="">{t("comm.share.pick")}</option>
              {sources.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </label>}
          <label className="field"><span>{t("comm.share.titleField")}</span><input className="input" maxLength={80} value={form.title} onChange={(e) => set({ title: e.target.value })} /></label>
          <label className="field"><span>{t("comm.share.summary")}</span><input className="input" maxLength={300} value={form.summary} onChange={(e) => set({ summary: e.target.value })} /></label>
          <label className="field"><span>{t("comm.share.author")}</span><input className="input" maxLength={60} value={form.author} onChange={(e) => set({ author: e.target.value })} /></label>
          <label className="check"><input type="checkbox" checked={form.consent} onChange={(e) => set({ consent: e.target.checked })} /> <span>{t("comm.share.consent")}</span></label>
          <div className="cat-actions">
            <button type="submit" className="btn btn-small btn-primary" disabled={busy || !canShare(form)}>{t(busy ? "common.working" : "comm.share.submit")}</button>
            <button type="button" className="btn btn-small btn-ghost" onClick={() => setOpen(false)}>{t("common.cancel")}</button>
          </div>
        </form>
      )}
    </div>
  );
}

export function CatalogueCommunity({ query, onCount }: { query: string; onCount: (n: number) => void }) {
  const t = useT();
  const [list, setList] = useState<CommunityList | null>(null);
  const [kind, setKind] = useState<CommunityKindFilter>("all");
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    api<CommunityList>("GET", "/community").then((r) => { if (alive) { setList(r); onCount(r.items.filter((i) => i.status === "listed").length); } })
      .catch((e) => { if (alive) { setList({ items: [], moderator: false, max: 20 }); setError(errText(e)); } });
    return () => { alive = false; };
  }, [tick, onCount]);
  const shown = useMemo(() => communityShown(list?.items ?? [], kind, query), [list, kind, query]);
  const refresh = () => setTick((n) => n + 1);
  return (
    <>
      <p className="muted small">{t("comm.intro")}</p>
      {list?.moderator && <p className="muted small"><Icon name="shield" size={13} /> {t("comm.moderator")}</p>}
      <div className="tpl-cats" role="group" aria-label={t("comm.search")}>
        {(["all", "skill", "app"] as const).map((k) => (
          <button key={k} type="button" className={`tpl-cat ${kind === k ? "is-active" : ""}`} aria-pressed={kind === k} onClick={() => setKind(k)}>{t(`comm.kind.${k}`)}</button>
        ))}
      </div>
      <Share count={(list?.items ?? []).filter((i) => i.mine).length} max={list?.max ?? 20} onShared={refresh} onError={setError} />
      {list === null ? <p className="muted small">{t("cat.loading")}</p> : shown.length === 0 ? <p className="muted small">{list.items.length ? t("cat.none") : t("comm.empty")}</p> : (
        <ul className="cat-grid">{shown.map((i) => <Item key={i.id} item={i} moderator={list.moderator} onChanged={refresh} onError={setError} />)}</ul>
      )}
      <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
    </>
  );
}
