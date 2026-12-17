import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { api, errText } from "../api";
import { useT, type Key } from "../i18n";
import { useStore } from "../store";
import { TEMPLATE_CATEGORIES, TEMPLATE_ICONS } from "../types";
import type { CatalogueBot, CatalogueInstallReport, LibraryCategory, LibrarySkill, TemplateCategory } from "../types";
import { filterItems, presentCategories } from "../lib/catalogue";
import { Avatar } from "./Avatar";
import { Icon, type IconName } from "./Icon";
import { LibraryCard } from "./SkillsLibrary";
import { CatalogueCommunity } from "./CatalogueCommunity";
import { ErrorNote, Modal } from "./ui";
import "./GrokImport.css";
import "./TeamTemplates.css";
import "./SkillsLibrary.css";
import "./Catalogue.css";

/* « Catalogue de bots et compétences » (server/src/botcatalogue.ts, docs/CATALOGUE.md): ready-made bots and skills for
   small businesses and creators, filtered by category and searched; one click installs a bot (careful, its own skills
   as drafts, its routines paused) or adds a skill, then says what to connect. Everything is included. */

type Tab = "bots" | "skills" | "community";
const SKILL_CATEGORIES: LibraryCategory[] = ["method", "writing", "design", "animation", "seo", "business", "tools"];

function BotCard({ bot, busy, onInstall }: { bot: CatalogueBot; busy: boolean; onInstall: () => void }) {
  const t = useT();
  const icon = (TEMPLATE_ICONS as readonly string[]).includes(bot.icon) ? (bot.icon as IconName) : "users";
  return (
    <li className="cat-card">
      <div className="cat-card-head">
        <Avatar shape={bot.look.shape ?? "pebble"} color={bot.look.color ?? "slate"} name={bot.name} character={bot.look.character} size={44} />
        <div className="cat-card-title">
          <h3>{bot.title}</h3>
          <p className="cat-meta">
            <span className="cat-who"><Icon name={icon} size={13} /> {bot.name}</span>
            {bot.category && <span className="chip">{t(`tpl.cat.${bot.category}` as Key)}</span>}
            {bot.installed > 0 && <span className="cat-installed"><Icon name="check" size={12} /> {t("cat.installed", { n: bot.installed })}</span>}
          </p>
        </div>
      </div>
      <p className="cat-pitch">{bot.description}</p>
      <p className="cat-role"><span className="cat-label">{t("cat.role")}</span> {bot.role}</p>
      {bot.apps.length > 0 && <p className="cat-apps"><Icon name="plug" size={13} /> <span className="cat-label">{t("cat.connect")}</span> {bot.apps.join(", ")}</p>}
      <details className="cat-more">
        <summary>{t("cat.details")}</summary>
        {bot.personality && <p><span className="cat-label">{t("cat.personality")}</span> {bot.personality}</p>}
        <p className="cat-label">{t("cat.instructions")}</p>
        <pre className="cat-instructions">{bot.instructions}</pre>
        {bot.routines.length > 0 && <>
          <p className="cat-label">{t("cat.routines")}</p>
          <ul>{bot.routines.map((r) => <li key={r.name}>{r.name}{r.schedule && <span className="muted"> · {r.schedule}</span>}</li>)}</ul>
        </>}
        {(bot.skills.length > 0 || bot.ownSkills.length > 0) && <>
          <p className="cat-label">{t("cat.skills")}</p>
          <ul>{[...bot.skills.map((s) => s.title), ...bot.ownSkills].map((s) => <li key={s}>{s}</li>)}</ul>
        </>}
      </details>
      <div className="cat-actions">
        <button type="button" className="btn btn-small btn-primary" disabled={busy} onClick={onInstall} aria-label={`${t("cat.install")} : ${bot.title}`}>
          <Icon name="plus" size={14} /> {t(busy ? "common.working" : "cat.install")}
        </button>
      </div>
    </li>
  );
}

function Done({ report, onClose }: { report: CatalogueInstallReport; onClose: () => void }) {
  const t = useT();
  const s = useStore.getState();
  return (
    <section className="grok-section grok-done cat-done" role="status">
      <div className="callout is-ok"><Icon name="check" size={16} /> <span>{t("cat.done", { name: report.bot.name })}</span></div>
      <ul className="grok-done-list">
        {report.skills.length > 0 && <li>{t("cat.doneSkills", { list: report.skills.join(", ") })}</li>}
        {report.drafts > 0 && <li>{t("grok.doneSkills", { n: report.drafts })}</li>}
        {report.routines > 0 && <li>{t("cat.doneRoutines", { n: report.routines })}</li>}
      </ul>
      {report.apps.length > 0 ? (
        <div className="cat-todo">
          <h3>{t("cat.toConnect")}</h3>
          <ul className="cat-app-list">{report.apps.map((a) => <li key={a}><Icon name="plug" size={14} /> {a}</li>)}</ul>
          <p className="muted small">{t("cat.connectHint")}</p>
        </div>
      ) : <p className="muted small">{t("cat.nothingToConnect")}</p>}
      <div className="cat-done-actions">
        {report.apps.length > 0 && <button type="button" className="btn btn-small" onClick={() => { onClose(); s.openAppSettings("connectors"); }}><Icon name="plug" size={14} /> {t("cat.openConnections")}</button>}
        <button type="button" className="btn btn-small" onClick={() => { onClose(); s.openBotSettings(report.bot.id, "routines"); }}><Icon name="clock" size={14} /> {t("cat.openRoutines")}</button>
        <button type="button" className="btn btn-small btn-primary" onClick={() => { onClose(); s.selectBot(report.bot.id); }}><Icon name="chat" size={14} /> {t("cat.openChat", { name: report.bot.name })}</button>
      </div>
    </section>
  );
}

export function CatalogueModal({ onClose, tab: initialTab = "bots" }: { onClose: () => void; tab?: Tab }) {
  const t = useT();
  const uid = useId();
  const loadBots = useStore((s) => s.loadBots);
  const [tab, setTab] = useState<Tab>(initialTab);
  const [bots, setBots] = useState<CatalogueBot[] | null>(null);
  const [skills, setSkills] = useState<LibrarySkill[] | null>(null);
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState<TemplateCategory | "all">("all");
  const [skillCat, setSkillCat] = useState<LibraryCategory | "all">("all");
  const [busy, setBusy] = useState<string | null>(null);
  const [report, setReport] = useState<CatalogueInstallReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [communityCount, setCommunityCount] = useState(0);
  const onCommunityCount = useCallback((n: number) => setCommunityCount(n), []);

  useEffect(() => {
    let alive = true;
    api<{ bots: CatalogueBot[] }>("GET", "/catalogue").then((r) => { if (alive) setBots(r.bots); }).catch((e) => { if (alive) { setBots([]); setError(errText(e)); } });
    api<{ items: { status: string }[] }>("GET", "/community").then((r) => { if (alive) setCommunityCount(r.items.filter((i) => i.status === "listed").length); }).catch(() => undefined);
    api<{ skills: LibrarySkill[] }>("GET", "/skills-library").then((r) => { if (alive) setSkills(r.skills.filter((s) => s.starter)); }).catch((e) => { if (alive) { setSkills([]); setError(errText(e)); } });
    return () => { alive = false; };
  }, [tick]);

  const shownBots = useMemo(() => filterItems(bots ?? [], cat, query, (b) => [b.title, b.description, b.name, b.role, b.tags.join(" "), b.apps.join(" ")]), [bots, cat, query]);
  const botCats = useMemo(() => presentCategories(TEMPLATE_CATEGORIES, bots ?? []), [bots]);
  const shownSkills = useMemo(() => filterItems(skills ?? [], skillCat, query, (s) => [s.title, s.summary, (s.needs ?? []).join(" ")]), [skills, skillCat, query]);
  const skillCats = useMemo(() => presentCategories(SKILL_CATEGORIES, skills ?? []), [skills]);

  const install = async (id: string) => {
    setBusy(id); setError(null);
    try {
      const r = await api<{ report: CatalogueInstallReport }>("POST", `/catalogue/bots/${encodeURIComponent(id)}/install`);
      setReport(r.report);
      await loadBots().catch(() => undefined);
      setTick((n) => n + 1);
    } catch (e) { setError(errText(e)); } finally { setBusy(null); }
  };

  return (
    <Modal title={t("cat.title")} onClose={onClose} size="lg" className="grok-modal tpl-modal cat-modal">
      <div className="modal-body grok-body">
        {report ? <Done report={report} onClose={onClose} /> : (
          <>
            <p className="muted small">{t("cat.intro")}</p>
            <div className="seg-tabs tpl-tabs" role="tablist" aria-label={t("cat.tabs")}>
              {(["bots", "skills", "community"] as Tab[]).map((k) => (
                <button key={k} id={`${uid}${k}`} type="button" role="tab" aria-selected={tab === k} aria-controls={`${uid}panel`} className={`seg-tab ${tab === k ? "is-active" : ""}`} onClick={() => setTab(k)}>
                  <Icon name={k === "bots" ? "users" : k === "skills" ? "book" : "globe"} size={14} /> {k === "community" ? t("cat.tab.community", { n: communityCount }) : t(k === "bots" ? "cat.tab.bots" : "cat.tab.skills", { n: (k === "bots" ? bots : skills)?.length ?? 0 })}
                </button>
              ))}
            </div>
            <section className="grok-section" id={`${uid}panel`} role="tabpanel" aria-labelledby={`${uid}${tab}`}>
              <div className="tpl-search">
                <Icon name="search" size={15} />
                <input className="input" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t(tab === "bots" ? "cat.searchBots" : tab === "skills" ? "cat.searchSkills" : "comm.search")} aria-label={t(tab === "bots" ? "cat.searchBots" : tab === "skills" ? "cat.searchSkills" : "comm.search")} />
              </div>
              {tab === "bots" && botCats.length > 1 && (
                <div className="tpl-cats" role="group" aria-label={t("tpl.filterLabel")}>
                  {(["all", ...botCats] as const).map((c) => (
                    <button key={c} type="button" className={`tpl-cat ${cat === c ? "is-active" : ""}`} aria-pressed={cat === c} onClick={() => setCat(c)}>{t(`tpl.cat.${c}` as Key)}</button>
                  ))}
                </div>
              )}
              {tab === "skills" && skillCats.length > 1 && (
                <div className="tpl-cats" role="group" aria-label={t("skl.cat.filter")}>
                  {(["all", ...skillCats] as const).map((c) => (
                    <button key={c} type="button" className={`tpl-cat ${skillCat === c ? "is-active" : ""}`} aria-pressed={skillCat === c} onClick={() => setSkillCat(c)}>
                      {c === "all" ? t("skl.cat.all", { n: skills?.length ?? 0 }) : t(`skl.cat.${c}` as Key)}
                    </button>
                  ))}
                </div>
              )}
              {tab === "bots" && (bots === null ? <p className="muted small">{t("cat.loading")}</p> : shownBots.length === 0 ? <p className="muted small">{t("cat.none")}</p> : (
                <ul className="cat-grid">{shownBots.map((b) => <BotCard key={b.id} bot={b} busy={busy === b.id} onInstall={() => void install(b.id)} />)}</ul>
              ))}
              {tab === "community" && <CatalogueCommunity query={query} onCount={onCommunityCount} />}
              {tab === "skills" && (skills === null ? <p className="muted small">{t("cat.loading")}</p> : shownSkills.length === 0 ? <p className="muted small">{t("cat.none")}</p> : (
                <ul className="skl-grid cat-skills">{shownSkills.map((s) => <LibraryCard key={s.id} skill={s} onAdded={() => setTick((n) => n + 1)} />)}</ul>
              ))}
            </section>
          </>
        )}
        <ErrorNote onDismiss={() => setError(null)}>{error}</ErrorNote>
      </div>
      <div className="modal-foot grok-foot">
        {report
          ? <><button type="button" className="btn btn-ghost" onClick={() => setReport(null)}><Icon name="arrowLeft" size={14} /> {t("cat.back")}</button><button type="button" className="btn btn-primary" onClick={onClose}>{t("common.close")}</button></>
          : <button type="button" className="btn btn-ghost" onClick={onClose}>{t("common.close")}</button>}
      </div>
    </Modal>
  );
}
