/**
 * « Sklubot au travail »: the right-hand panel of the demo window, like the app's own (DetailsPanel.tsx): the bot's
 * character, name and role, then its tabs Activité / Tâches / Bibliothèque with the app's labels. It lives with the
 * scenario (lib/workDemo.ts): the tab follows what is happening; Activité has the app's sections in its order (À venir
 * with the live step, Pépites, Incidents, Ordinateur with its screen preview, Se connecter à un site, Mon ordinateur
 * (MyComputer.tsx), the folded « Appel vocal » — the GitHub rows are left out), Tâches the « Promo de samedi » task from
 * 0/4 to 4/4, Bibliothèque the files as they are made. While the researcher browses the web, the panel shows its details
 * and its computer awake; once the owner has decided, Activité again, the owner's own computer now linked.
 * On a phone a third column does not fit: WorkPanelStrip is the same tabs, compact, above the chat.
 */
import { useT, type Key } from "../../i18n";
import { B, computerLinkedAt, doneAt, panelOnResearcher, panelTabAt, type BeatName } from "../../lib/workDemo";
import { Icon, type IconName } from "../Icon";
import { ATLAS, Face, LEAD, NOVA, type Look } from "./cast";

type T = ReturnType<typeof useT>;
interface Line { at: BeatName; who: Look; icon: IconName; text: (t: T) => string }
/** The live steps, oldest first, with the beat each appears at. */
const FEED: Line[] = [
  { at: "sent", who: LEAD, icon: "bulb", text: (t) => t("activity.planning") },
  { at: "meta", who: LEAD, icon: "brain", text: (t) => t("activity.remembering") },
  { at: "hand1", who: LEAD, icon: "users", text: (t) => t("activity.checkingWith", { name: ATLAS.name }) },
  { at: "hand2", who: LEAD, icon: "users", text: (t) => t("activity.checkingWith", { name: NOVA.name }) },
  { at: "wait", who: ATLAS, icon: "globe", text: (t) => t("activity.searching") },
  { at: "step2", who: NOVA, icon: "edit", text: (t) => t("activity.writing") },
  { at: "step3", who: ATLAS, icon: "external", text: (t) => t("activity.browsing") },
  { at: "back1", who: ATLAS, icon: "file", text: (t) => `${t("activity.saving")} · ${t("ln.work.doc1")}` },
  { at: "back2", who: NOVA, icon: "mail", text: (t) => t("ln.work.act.draft") },
  { at: "approve", who: LEAD, icon: "hand", text: (t) => t("activity.waiting") },
  { at: "decided", who: LEAD, icon: "check", text: (t) => t("ln.work.approved") },
];
const SUBS: { key: Key; at: BeatName }[] = [
  { key: "ln.work.sub1", at: "task1" }, { key: "ln.work.sub2", at: "back1" }, { key: "ln.work.sub3", at: "back2" }, { key: "ln.work.sub4", at: "decided" },
];
const FILES: { key: Key; at: BeatName; who: Look; icon: IconName }[] = [
  { key: "ln.work.doc1", at: "back1", who: ATLAS, icon: "file" },
  { key: "ln.work.doc2", at: "back2", who: NOVA, icon: "mail" },
];
const TABS: { id: ReturnType<typeof panelTabAt>; key: Key }[] = [
  { id: "activity", key: "details.tab.activity" }, { id: "tasks", key: "details.tab.tasks" }, { id: "library", key: "details.tab.library" },
];

/** The owner's own computer, once linked (a device's name, as Sklubot Relais reports it: not translated). */
const MY_DEVICE = "MacBook Pro";

const chipOf = (beat: number): Key => (beat >= B.decided ? "task.chip.done" : beat >= B.approve ? "task.chip.needs_input" : "task.chip.working");

export function WorkPanel({ beat }: { beat: number }) {
  const t = useT();
  const tab = panelTabAt(beat);
  const atlas = panelOnResearcher(beat);
  const who = atlas ? ATLAS : LEAD;
  // The latest live step (the researcher's own while the panel follows it), shown under « À venir ».
  const last = FEED.filter((l) => beat >= B[l.at] && (!atlas || l.who === ATLAS)).at(-1);
  const done = doneAt(beat);
  const awake = atlas;
  const linked = computerLinkedAt(beat);
  return (
    <aside className="wd-panel">
      <div className="wd-panel-top"><Icon name="settings" size={16} /><Icon name="close" size={16} /></div>
      <div className="wd-panel-id" key={who.name}>
        <Face b={who} size={56} state={atlas ? "working" : beat >= B.approve && beat < B.decided ? "waiting" : "idle"} />
        <b>{who.name}</b>
        <span>{t(who.role)}</span>
      </div>
      <div className="wd-tabs">{TABS.map((x) => <span key={x.id} className={`wd-tab ${tab === x.id ? "is-active" : ""}`}>{t(x.key)}</span>)}</div>
      <div className="wd-panel-body">
        <div className={`wd-pane wd-pane-activity ${tab === "activity" ? "is-on" : ""}`}>
          <section className="wd-sec">
            <div className="wd-section-head"><b>{t("details.upcoming")}</b><span className="wd-link">{t("details.manage")}</span></div>
            {beat < B.task || !last ? <p className="wd-muted">{t("details.noRoutines")}</p> : (
              <div className="wd-row" key={last.at}>
                <span className="wd-feed-icon"><Icon name={last.icon} size={13} /></span>
                <span className="wd-feed-text"><b>{t("ln.work.task")}</b><span>{last.who.name} · {last.text(t)}</span></span>
                <span className={`wd-toggle ${beat >= B.decided ? "" : "is-on"}`} />
              </div>
            )}
          </section>
          <section className="wd-sec">
            <div className="wd-section-head"><b>{t("gems.title")}</b></div>
            <span className="wd-ghost-btn"><Icon name="star" size={13} />{t("gems.start")}</span>
          </section>
          <section className="wd-sec">
            <div className="wd-section-head"><b>{t("incidents.title")}</b></div>
            <p className="wd-muted">{t("incidents.empty")}</p>
          </section>
          <section className="wd-sec wd-pc">
            <div className="wd-section-head"><b>{t("details.computer")}</b></div>
            <div className={`wd-screen-card ${awake ? "is-awake" : ""}`}>
              <span className={`wd-thumb ${awake ? "is-awake" : ""}`}>
                {awake ? (
                  <span className="wd-cmp" data-step={beat >= B.step3 ? 2 : beat >= B.step2 ? 1 : 0}>
                    <span className="wd-screen-bar"><i /><i /><i /><span /></span>
                    {[62, 88, 47, 74].map((w, i) => <span key={i} className="wd-cmp-row"><i /><b style={{ width: `${w}%` }} /></span>)}
                  </span>
                ) : <Icon name="monitor" size={20} />}
              </span>
              <span className="wd-screen-text">
                <b>{t("details.linuxOf", { name: who.name })}</b>
                <span className={`wd-pc-state ${awake ? "is-awake" : ""}`}>{t(awake ? "cst.state.working" : "computer.asleep")}</span>
              </span>
            </div>
            <span className="wd-ghost-btn"><Icon name="key" size={13} />{t("signinSite.button")}</span>
          </section>
          <section className="wd-sec wd-mine-pc">
            <div className="wd-section-head"><b>{t("relay.mine")}</b><span className="wd-link">{t("details.manage")}</span></div>
            {linked ? (
              <div className="wd-screen-card wd-relay" key="linked">
                <span className="wd-thumb"><Icon name="monitor" size={18} /></span>
                <span className="wd-screen-text">
                  <b>{MY_DEVICE}<span className="wd-badge"><Icon name="check" size={10} />{t("ln.work.linked")}</span></b>
                  <span className="wd-pc-state is-awake">{t("relay.online")}</span>
                </span>
              </div>
            ) : (
              <>
                <p className="wd-muted is-3">{t("relay.noneHint")}</p>
                <span className="wd-small-btn"><Icon name="plus" size={13} />{t("relay.link")}</span>
              </>
            )}
          </section>
          <p className="wd-disclosure">{t("voice.heading")}</p>
        </div>
        <div className={`wd-pane ${tab === "tasks" ? "is-on" : ""}`}>
          <div className="wd-section-head"><b>{t("sidebar.tasks")}</b><span className="wd-link">{t("details.seeAll")}</span></div>
          {beat < B.task ? <p className="wd-empty-note">{t("details.tasksEmpty", { name: LEAD.name })}</p> : (
            <div className={`wd-mini-task ${done === 4 ? "is-done" : ""}`}>
              <div className="wd-mini-task-top"><Icon name={done === 4 ? "tasks" : "ring"} size={16} /><b>{t("ln.work.task")}</b><span className="wd-mini-count">{done}/4</span></div>
              <span className="wd-mini-chip">{t(chipOf(beat))}</span>
              <span className="wd-bar">{[0, 1, 2, 3].map((i) => <i key={i} className={i < done ? "is-on" : ""} />)}</span>
              <ul className="wd-subs">{SUBS.map((s) => <li key={s.key} className={beat >= B[s.at] ? "is-done" : ""}>{beat >= B[s.at] ? <Icon name="check" size={12} /> : <span className="wd-step-dot" />}{t(s.key)}</li>)}</ul>
            </div>
          )}
        </div>
        <div className={`wd-pane ${tab === "library" ? "is-on" : ""}`}>
          <div className="wd-section-head"><b>{t("library.root")}</b></div>
          {beat < B.back1 ? <p className="wd-empty-note">{t("library.emptyRoot", { name: LEAD.name })}</p> : (
            <ul className="wd-files">
              {FILES.filter((f) => beat >= B[f.at]).map((f) => (
                <li key={f.key}><span className="wd-file-icon"><Icon name={f.icon} size={15} /></span><span className="wd-feed-text"><b>{t(f.key)}</b><span>{f.who.name} · {t(f.who.role)}</span></span></li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </aside>
  );
}

/** The phone's version: the three tabs above the chat, the active one with its latest line. */
export function WorkPanelStrip({ beat }: { beat: number }) {
  const t = useT();
  const tab = panelTabAt(beat);
  const last = [...FEED].reverse().find((l) => beat >= B[l.at]);
  const file = [...FILES].reverse().find((f) => beat >= B[f.at]);
  const line = tab === "tasks" ? (beat >= B.task ? `${t("ln.work.task")} · ${doneAt(beat)}/4 · ${t(chipOf(beat))}` : t("details.tab.tasks"))
    : tab === "library" ? (file ? t(file.key) : t("library.root"))
    : last ? `${last.who.name} · ${last.text(t)}` : t("ln.work.prev.lead");
  return (
    <div className="wd-pstrip">
      <div className="wd-tabs">{TABS.map((x) => <span key={x.id} className={`wd-tab ${tab === x.id ? "is-active" : ""}`}>{t(x.key)}</span>)}</div>
      <p className="wd-pstrip-line" key={line}><Icon name={tab === "tasks" ? "ring" : tab === "library" ? "file" : last?.icon ?? "bulb"} size={13} /><span>{line}</span></p>
    </div>
  );
}
