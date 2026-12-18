import { GithubActivity } from "./GithubActivity";
import { isGemHuntPrompt } from "../../../server/src/clientshared/gemhunt";
import { LibraryList } from "./LibraryFiles"; import { MemberChatsNote } from "./MemberChats"; import { AboutMePanel } from "./AboutMe";
import { AppEventsSection } from "./ChatPlus";
import { useCallback, useEffect, useMemo, useState } from "react";
import { IncidentsSection } from "./Incidents";
import { api, enc, errText } from "../api";
import { t, useT } from "../i18n";
import { useStore } from "../store";
import { useCheer } from "../lib/cheer";
import type { Bot, FileEntry, Gem, Routine } from "../types";
import { accentStyle } from "../lib/colors";
import { botTitle, dateTime, fileSize, hostName, relTime, sortTasks } from "../lib/format";
import { callPossible, endCall, startCall } from "../lib/call";
import { useScreen } from "../lib/screen"; import { consumeScreenFocus, SCREEN_FOCUS_EVENT } from "../lib/autoscreen";
import { useLiveReconnect } from "../lib/liveReconnect";
import { createControlLease, type LeaseAnswer } from "../lib/controlLease";
import { canCall, canSpeak, makeUtterance, useVoices } from "../lib/speech";
import { BotAvatar } from "./Avatar";
import { SubscriptionBadge } from "./Brain";
import { LiveScreen } from "./LiveScreen";
import { ClickTrail } from "./ClickTrail";
import { ScreenFrame } from "./ScreenFrame";
import { MyComputerSection } from "./MyComputer";
import { JobsList } from "./GoalsAndJobs";
import { SignInSite } from "./SignInSite";
import { TeamFolderSection } from "./DiskAndTeamFolder";
import { Icon, Spinner } from "./Icon";
import { ReadAloudToggle } from "./ListenControls";
import { BotVoicePicker } from "./VoicePicker";
import { Empty, ErrorNote, IconButton, Loading, Toggle } from "./ui";

type Tab = "activity" | "tasks" | "library";

export function routineWhen(r: Routine): string {
  if (!r.enabled) return t("routine.paused");
  if (r.trigger === "webhook") return r.describe || t("routine.webhookWhen"); // a ready-made one (« Paiement Stripe ») says what it waits for
  if (r.native) return r.describe;
  if (r.trigger === "watch") return r.watch ? t(r.watch.kind === "url" ? "routine.watchUrl" : r.watch.kind === "folder" ? "routine.watchFolder" : "routine.watchFile", { target: r.watch.kind === "url" ? hostName(r.watch.target) : r.watch.target }) : t("routine.watchWhen");
  if (r.trigger === "once") return r.runAt ? t("routine.once", { date: dateTime(r.runAt, r.timezone || undefined) }) : t("routine.onceNoDate");
  return r.describe || r.schedule;
}

export function TriggerChip({ trigger }: { trigger: Routine["trigger"] }) {
  const t = useT();
  return (
    <span className="chip">
      <Icon name={trigger === "webhook" ? "hook" : trigger === "watch" ? "eye" : trigger === "email" ? "mail" : trigger === "slack" ? "chat" : trigger === "calendar" ? "calendar" : "clock"} size={12} />
      {t(`routine.trigger.${trigger}`)}
    </span>
  );
}

/* ---------- Activity tab sections ---------- */

function Upcoming({ bot }: { bot: Bot }) {
  const routines = useStore((s) => s.bundles[bot.id]?.routines);
  const { toggleRoutine, openBotSettings } = useStore.getState();
  const t = useT();
  const [error, setError] = useState<string | null>(null);
  return (
    <section className="section">
      <div className="section-head">
        <h3>{t("details.upcoming")}</h3>
        <button type="button" className="link" onClick={() => openBotSettings(bot.id, "routines")}>{t("details.manage")}</button>
      </div>
      {!routines && <Loading />}
      {routines && routines.length === 0 && (
        <p className="muted small">{t("details.noRoutines")}</p>
      )}
      {routines && routines.length > 0 && (
        <ul className="list">
          {routines.map((r) => (
            <li key={r.id} className="list-row" title={r.prompt}>
              <div className="list-row-text">
                <span className="list-row-title truncate">{r.name}</span>
                <span className="list-row-sub truncate">{routineWhen(r)}</span>
              </div>
              <Toggle
                checked={r.enabled}
                label={t(r.enabled ? "routine.pause" : "routine.resume", { name: r.name })}
                onChange={(next) => {
                  setError(null);
                  toggleRoutine(r, next).catch((e: unknown) => setError(errText(e)));
                }}
              />
            </li>
          ))}
        </ul>
      )}
      <ErrorNote>{error}</ErrorNote>
    </section>
  );
}

interface GemEntry { botId: string; botName: string; at: number; reason: string; gem: Gem | null }

/** Gems this bot found (its euphoric moments), and the daily gem hunt that looks for them. */
function GemsSection({ bot }: { bot: Bot }) {
  const t = useT();
  const routines = useStore((s) => s.bundles[bot.id]?.routines);
  const cheerTick = useCheer((c) => c.until[bot.id] ?? 0);
  const [gems, setGems] = useState<GemEntry[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api<{ gems: GemEntry[] }>("GET", "/gems").then((r) => { if (live) setGems(r.gems.filter((g) => g.botId === bot.id)); }).catch(() => { if (live) setGems([]); });
    return () => { live = false; };
  }, [bot.id, cheerTick]);
  // Audit 13: the gem hunt's instruction is now in the owner's language; it is known by its memory query (clientshared/gemhunt.ts).
  const huntRoutine = routines?.find((r) => isGemHuntPrompt(r.prompt));
  const hunting = !!huntRoutine;
  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      await api("POST", `/bots/${enc(bot.id)}/gem-hunt`, { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, time: "08:40" });
      await useStore.getState().loadBundle(bot.id);
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="section">
      <div className="section-head">
        <h3>{t("gems.title")}</h3>
      </div>
      {gems && gems.length === 0 && <p className="muted small">{t("gems.none")}</p>}
      {gems && gems.length > 0 && (
        <ul className="list gem-list">
          {gems.slice(0, 6).map((g) => (
            <li key={g.at} className="list-row" title={g.gem?.why ?? ""}>
              <span className="gem-star" aria-hidden="true"><Icon name="star" size={13} /></span>
              <div className="list-row-text">
                <span className="list-row-title truncate">{g.reason}</span>
                <span className="list-row-sub truncate">
                  {g.gem ? `${t(`gem.kind.${g.gem.kind}`)} · ${g.gem.score}/100${g.gem.value ? ` · ${g.gem.value}` : ""} · ` : ""}{relTime(g.at)}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
      {routines && !hunting && (
        <button type="button" className="btn btn-ghost btn-small gem-hunt-btn" disabled={busy} onClick={start}>
          <Icon name="star" size={14} /> {t(busy ? "gems.starting" : "gems.start")}
        </button>
      )}
      {huntRoutine && <p className="muted small">{huntRoutine.describe ? t("gems.huntingWhen", { when: huntRoutine.describe }) : t("gems.hunting")}{" "}
        <button type="button" className="link" onClick={() => useStore.getState().openBotSettings(bot.id, "routines")}>{t("gems.change")}</button></p>}
      <ErrorNote>{error}</ErrorNote>
    </section>
  );
}

function Members({ room }: { room: Bot }) {
  const bots = useStore((s) => s.bots);
  const loadBots = useStore((s) => s.loadBots);
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const members = room.memberIds.map((id) => bots[id]).filter((b): b is Bot => !!b);
  const candidates = Object.values(bots).filter((b) => b.kind === "agent" && !room.memberIds.includes(b.id));

  const save = async (botIds: string[]) => {
    setBusy(true);
    setError(null);
    try {
      await api("PUT", `/rooms/${room.id}/members`, { botIds });
      await loadBots();
      setAdding(false);
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="section">
      <div className="section-head">
        <h3>{t("details.members")}</h3>
        {busy && <Spinner size={14} />}
      </div>
      {members.length === 0 ? (
        <p className="muted small">{t("details.noMembers")}</p>
      ) : (
        <ul className="list">
          {members.map((m) => (
            <li key={m.id} className="list-row">
              <BotAvatar bot={m} size={28} named />
              <div className="list-row-text">
                <span className="list-row-title truncate">{m.name}</span>
                {m.label && <span className="list-row-sub truncate">{m.label}</span>}
              </div>
              <IconButton
                icon="close"
                size={15}
                label={t("details.removeMember", { name: m.name })}
                title={members.length <= 2 ? t("details.needTwo") : t("details.removeMember", { name: m.name })}
                disabled={busy || members.length <= 2}
                onClick={() => void save(room.memberIds.filter((id) => id !== m.id))}
              />
            </li>
          ))}
        </ul>
      )}
      {adding ? (
        candidates.length === 0 ? (
          <p className="muted small">{t("details.allIn")}</p>
        ) : (
          <ul className="list list-pick">
            {candidates.map((c) => (
              <li key={c.id}>
                <button type="button" className="list-row list-row-btn" disabled={busy} onClick={() => void save([...room.memberIds, c.id])}>
                  <BotAvatar bot={c} size={24} />
                  <span className="list-row-title truncate">{botTitle(c)}</span>
                  <Icon name="plus" size={15} />
                </button>
              </li>
            ))}
          </ul>
        )
      ) : (
        <button type="button" className="btn btn-small" onClick={() => setAdding(true)}>
          <Icon name="plus" size={14} /> {t("details.addBot")}
        </button>
      )}
      <p className="muted small">{t("details.mentionHint")}</p>
      <ErrorNote>{error}</ErrorNote>
    </section>
  );
}

/** True while the browser tab is visible. */
function useTabVisible(): boolean {
  const [visible, setVisible] = useState(() => document.visibilityState === "visible");
  useEffect(() => {
    const on = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
  return visible;
}

function ComputerSection({ bot }: { bot: Bot }) {
  const computer = useStore((s) => s.computer);
  const viewerOpen = useStore((s) => !!s.viewerBotId);
  const { openViewer, showToast } = useStore.getState();
  const t = useT();
  const tabVisible = useTabVisible();
  const desktop = computer?.desktops.find((d) => d.botId === bot.id);
  const engine = computer ? computer.browser : true;
  const linux = computer?.kind === "linux";
  // A small watch-only live stream while the computer is open and the panel can be seen (this section
  // only exists on the Activity tab). The polled screenshot stays the fallback if the stream fails.
  const liveKey = `${bot.id}-${desktop?.open}`;
  const [liveFailedFor, setLiveFailedFor] = useState<string | null>(null);
  const [liveUp, setLiveUp] = useState(false);
  const live = linux && !!desktop?.open && tabVisible && !viewerOpen && liveFailedFor !== liveKey;
  const { url, status, refresh } = useScreen(bot.id, 4000, engine && !(live && liveUp));
  const [busy, setBusy] = useState<"tidy" | "wake" | null>(null);
  const online = useStore((s) => s.online);

  const tidy = async () => {
    setBusy("tidy");
    try {
      await api("POST", `/bots/${bot.id}/desktop/tidy`);
      showToast(t("details.tidied"));
    } catch (e) {
      showToast(t("details.tidyFailed", { error: errText(e) }));
    }
    setBusy(null);
    refresh();
  };
  const wake = async () => {
    setBusy("wake");
    // Audit 4: a failed wake says why and what to do (the server's text for a full disk already holds the remedy).
    try { await api("POST", `/bots/${bot.id}/desktop/wake`); } catch (e) { showToast(t("details.wakeFailed", { error: errText(e) })); }
    setBusy(null);
    refresh();
  };

  const asleep = status === "none" && !(live && liveUp);
  // Driving from the panel: only in the panel's own full screen (B-8.3). Outside it, "take control" opens the large view.
  const [panelControl, setPanelControl] = useState(false);
  // L149: the numbered control lease (lib/controlLease.ts).
  const lease = useMemo(() => createControlLease((b) => (b.on
    ? api<LeaseAnswer>("POST", `/bots/${bot.id}/desktop/control`, b)
    : api<LeaseAnswer>("POST", `/bots/${bot.id}/desktop/handback`, b.epoch !== undefined ? { epoch: b.epoch } : undefined))), [bot.id]);
  useEffect(() => {
    if (!panelControl) return;
    void lease.take();
    const timer = window.setInterval(() => void lease.renew(), 30_000);
    return () => window.clearInterval(timer);
  }, [panelControl, lease]);
  const handBackFromPanel = useCallback(() => {
    setPanelControl(false);
    void lease.handBack();
  }, [lease]);
  // The thumbnail is read-only. Once the live panel closes, it cannot retain control of the bot.
  const showThumbnail = () => {
    setLiveUp(false);
    setLiveFailedFor(liveKey);
    if (panelControl) handBackFromPanel();
  };
  const recon = useLiveReconnect(liveKey, showThumbnail);
  const resetFromPanel = async () => {
    await api("POST", `/bots/${bot.id}/desktop/tidy`);
    setLiveUp(false);
    recon.retryNow();
  };
  const text = !engine
    ? t("computer.noneTitle")
    : live && liveUp
      ? desktop?.url || t("computer.awake")
      : status === "ok"
        ? desktop?.url || (linux ? t("computer.awake") : t("details.desktopOpen"))
        : status === "none"
          ? linux ? t("computer.asleep") : t("details.noDesktop")
          : online === false
            ? t("details.serverLost") // audit R4: the server, not the bot's desktop, is out of reach
            : status === "error"
              ? t("details.unreachable")
              : t("details.checking");
  return (
    <section className="section">
      <div className="section-head">
        <h3>{t("details.computer")}</h3>
      </div>
      <div className="screen-card-wrap">
        {live && (
          <ScreenFrame bot={bot} variant="panel" live={liveUp} control={panelControl} className="screen-hero"
            onTakeControl={(full) => (full ? setPanelControl(true) : openViewer(bot.id, { control: true }))}
            onHandBack={handBackFromPanel} onReset={resetFromPanel}>
            <LiveScreen
              key={recon.key}
              botId={bot.id}
              control={panelControl}
              label={t("viewer.screenAlt", { name: bot.name })}
              onConnect={() => { setLiveUp(true); recon.connected(); }}
              onClose={() => { setLiveUp(false); recon.dropped(); }}
              onAuthRefused={showThumbnail}
            />
            {liveUp && <ClickTrail botId={bot.id} />}
            {!liveUp && !recon.gaveUp && <span className="screen-hero-wait"><span className="dot-inline dot-pulse" /></span>}
            {!liveUp && recon.gaveUp && <span className="screen-hero-wait"><button type="button" className="btn btn-small" onClick={recon.retryNow}>{t("viewer.reconnect")}</button></span>}
            {/* The picture swallows clicks: a clear layer over it opens the large view (not while driving). */}
            {liveUp && !panelControl && <button type="button" className="screen-hero-open" onClick={() => openViewer(bot.id)} aria-label={t("details.openComputer", { name: bot.name })} />}
          </ScreenFrame>
        )}
        <button type="button" className="screen-card" onClick={() => openViewer(bot.id)} aria-label={t("details.openComputer", { name: bot.name })}>
          {!live && (
            <span className="screen-thumb">
              {url ? <img src={url} alt="" /> : status === "loading" && engine ? <span className="dot-inline dot-pulse" /> : <Icon name="monitor" size={22} />}
            </span>
          )}
          <span className="screen-card-text">
            <span className="list-row-title">{t(linux ? (bot.computerMode === "shared" ? "details.linuxShared" : "details.linuxOf") : "details.desktopOf", { name: bot.name })}</span>
            <span className="list-row-sub truncate">
              {live && liveUp && <span className="dot-inline dot-awake" />}
              {text}
            </span>
          </span>
        </button>
        {engine && !live && (
          <div className="screen-actions" role="group" aria-label={t("details.screenActions")}>
            <IconButton icon="expand" size={14} label={t("details.watch")} onClick={() => openViewer(bot.id)} />
            <IconButton icon="cursor" size={14} label={t("details.takeControl")} onClick={() => openViewer(bot.id, { control: true })} />
            {linux && !asleep && (
              <IconButton icon="tidy" size={14} label={t("details.tidy")} disabled={busy !== null} className={busy === "tidy" ? "is-busy" : ""} onClick={() => void tidy()} />
            )}
            {linux && asleep && (
              <IconButton icon="bolt" size={14} label={t("details.wake")} disabled={busy !== null} className={busy === "wake" ? "is-busy" : ""} onClick={() => void wake()} />
            )}
          </div>
        )}
      </div>
      {online === false && <p className="muted small" role="status">{t("details.serverLostHint")} <button type="button" className="btn btn-small" onClick={() => { void import("../events").then((m) => m.retryEvents()); refresh(); }}><Icon name="refresh" size={12} /> {t("common.tryAgain")}</button></p>}
      {linux && engine && bot.kind === "agent" && <SignInSite botId={bot.id} name={bot.name} />}
      {linux && bot.kind === "agent" && <JobsList botId={bot.id} />}
    </section>
  );
}

const RATES = [0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.5];

function VoiceSection({ bot }: { bot: Bot }) {
  const voices = useVoices();
  const inCall = useStore((s) => s.call?.botId === bot.id);
  const upsertBot = useStore((s) => s.upsertBot);
  const t = useT();
  const [error, setError] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const speech = canSpeak();
  const callable = callPossible();
  const voice = bot.voice;

  const names = useMemo(() => {
    const list = [...new Set(voices.map((v) => v.name))];
    if (voice.name && !list.includes(voice.name)) list.unshift(voice.name);
    return list;
  }, [voices, voice.name]);
  const langs = useMemo(() => {
    const list = [...new Set(voices.map((v) => v.lang).filter(Boolean))].sort();
    if (voice.lang && voice.lang !== "auto" && !list.includes(voice.lang)) list.unshift(voice.lang);
    return list;
  }, [voices, voice.lang]);
  const rates = RATES.includes(voice.rate) ? RATES : [...RATES, voice.rate].sort((a, b) => a - b);

  const save = async (patch: Partial<Bot["voice"]>) => {
    const before = bot;
    const next = { ...voice, ...patch };
    upsertBot({ ...bot, voice: next });
    setError(null);
    try {
      const r = await api<{ bot: Bot }>("PATCH", `/bots/${bot.id}`, { voice: next });
      upsertBot(r.bot);
    } catch (e) {
      const cur = useStore.getState().bots[bot.id];
      if (cur) upsertBot({ ...cur, voice: before.voice });
      setError(errText(e));
    }
  };

  const preview = () => {
    if (!speech) return;
    window.speechSynthesis.cancel();
    const u = makeUtterance(t("voice.sample", { name: bot.name }), voice);
    u.onend = u.onerror = () => setPreviewing(false);
    setPreviewing(true);
    window.speechSynthesis.speak(u);
  };

  const off = !speech ? t("voice.unsupported") : undefined;
  return (
    <details className="section voice-disclosure">
      <summary>{t("voice.heading")}</summary>
      <div className="form-grid" title={off}>
        <label className="field-label" htmlFor={`voice-${bot.id}`}>{t("voice.voice")}</label>
        <div className="row-gap">
          <select id={`voice-${bot.id}`} className="input input-small" value={voice.name} disabled={!speech} onChange={(e) => void save({ name: e.target.value })}>
            <option value="">{t("voice.default")}</option>
            {names.map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
          <button type="button" className="btn btn-small" onClick={preview} disabled={!speech || previewing} title={off ?? t("voice.hear")}>
            <Icon name="play" size={12} /> {t(previewing ? "voice.playing" : "voice.preview")}
          </button>
        </div>
        <label className="field-label" htmlFor={`rate-${bot.id}`}>{t("voice.speed")}</label>
        <select id={`rate-${bot.id}`} className="input input-small" value={String(voice.rate)} disabled={!speech} onChange={(e) => void save({ rate: Number(e.target.value) })}>
          {rates.map((r) => (
            <option key={r} value={String(r)}>{r === 1 ? t("voice.normal") : `${r}×`}</option>
          ))}
        </select>
        <label className="field-label" htmlFor={`lang-${bot.id}`}>{t("voice.language")}</label>
        <select id={`lang-${bot.id}`} className="input input-small" value={voice.lang || "auto"} disabled={!speech} onChange={(e) => void save({ lang: e.target.value })}>
          <option value="auto">{t("voice.auto")}</option>
          {langs.map((l) => (
            <option key={l} value={l}>{l}</option>
          ))}
        </select>
      </div>
      <ErrorNote>{error}</ErrorNote>
      <ReadAloudToggle bot={bot} />
      {!bot.access && <BotVoicePicker bot={bot} />}
      <button
        type="button"
        className={`btn btn-block ${inCall ? "btn-danger" : "btn-accent"}`}
        disabled={!callable}
        title={callable ? undefined : t("composer.voiceUnsupported")}
        onClick={() => (inCall ? endCall() : startCall(bot.id))}
      >
        <Icon name={inCall ? "phoneOff" : "wave"} size={16} /> {t(inCall ? "composer.endCall" : "composer.startCall")}
      </button>
    </details>
  );
}

/* ---------- Tasks tab ---------- */

function TasksTab({ bot }: { bot: Bot }) {
  const tasks = useStore((s) => s.bundles[bot.id]?.tasks);
  const setView = useStore((s) => s.setView);
  const t = useT();
  const sorted = useMemo(() => (tasks ? sortTasks(tasks) : null), [tasks]);
  return (
    <section className="section">
      <div className="section-head">
        <h3>{t("sidebar.tasks")}</h3>
        <button type="button" className="link" onClick={() => setView("tasks")}>{t("details.seeAll")}</button>
      </div>
      {!sorted && <Loading />}
      {sorted && sorted.length === 0 && <Empty icon="tasks">{t("details.tasksEmpty", { name: bot.name })}</Empty>}
      {sorted && sorted.length > 0 && (
        <ul className="list">
          {sorted.map((task) => (
            <li key={task.id} className={`list-row task-mini is-${task.state}`}>
              <Icon name={task.state === "done" ? "tasks" : "ring"} size={17} />
              <div className="list-row-text">
                <span className="list-row-title">{task.title}</span>
                {task.note && <span className="list-row-sub">{task.note}</span>}
                <span className="list-row-sub">{t(`task.chip.${task.state}`)} · {relTime(task.updatedAt)}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ---------- Library tab ---------- */

export function LibraryTab({ bot }: { bot: Bot }) {
  const [path, setPath] = useState("");
  const [entries, setEntries] = useState<FileEntry[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const t = useT();

  useEffect(() => {
    let dead = false;
    setLoading(true);
    setError(null);
    api<{ entries: FileEntry[] }>("GET", `/bots/${bot.id}/files?path=${enc(path)}`)
      .then((r) => {
        if (dead) return;
        setEntries([...r.entries].sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)));
      })
      .catch((e: unknown) => {
        if (dead) return;
        setEntries(null);
        setError(errText(e));
      })
      .finally(() => {
        if (!dead) setLoading(false);
      });
    return () => {
      dead = true;
    };
  }, [bot.id, path, tick]);

  const parts = path ? path.split("/") : [];

  return (
    <section className="section">
      <div className="section-head">
        <nav className="crumbs" aria-label={t("library.path")}>
          <button type="button" className="link" onClick={() => setPath("")} aria-current={parts.length === 0 ? "page" : undefined}>{t("library.root")}</button>
          {parts.map((p, i) => (
            <span key={i} className="crumb">
              <Icon name="chevronRight" size={12} />
              <button type="button" className="link" onClick={() => setPath(parts.slice(0, i + 1).join("/"))} aria-current={i === parts.length - 1 ? "page" : undefined}>
                {p}
              </button>
            </span>
          ))}
        </nav>
        <IconButton icon="refresh" size={15} label={t("library.refresh")} className={loading ? "is-spinning" : ""} onClick={() => setTick((n) => n + 1)} />
      </div>
      {loading && !entries && <Loading />}
      {error && (
        <Empty icon="alert" title={t("library.loadFailed")}>{error}</Empty>
      )}
      {!error && entries && entries.length === 0 && (
        <Empty icon="folder">
          {path ? t("library.emptyFolder") : t("library.emptyRoot", { name: bot.name })}
        </Empty>
      )}
      {!error && entries && entries.length > 0 && <LibraryList bot={bot} path={path} entries={entries} onOpenDir={setPath} reload={() => setTick((n) => n + 1)} />}{/* platform item 7 (LibraryFiles.tsx) */}
      <TeamFolderSection />
    </section>
  );
}

/* ---------- Panel ---------- */

/** L64: brings the live screen into view when the bot starts using its browser (lib/autoscreen.ts). */
function useScreenFocus(botId: string | undefined, setTab: (t: Tab) => void) {
  useEffect(() => {
    if (!botId) return;
    const focus = () => {
      if (!consumeScreenFocus(botId)) return;
      setTab("activity");
      window.requestAnimationFrame(() => document.querySelector(".details .screen-card-wrap")?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
    };
    focus();
    window.addEventListener(SCREEN_FOCUS_EVENT, focus);
    return () => window.removeEventListener(SCREEN_FOCUS_EVENT, focus);
  }, [botId, setTab]);
}

export function DetailsPanel() {
  const bot = useStore((s) => (s.selectedId ? s.bots[s.selectedId] : undefined));
  const { toggleDetails, openBotSettings } = useStore.getState();
  const [tab, setTab] = useState<Tab>("activity");
  const t = useT();
  useScreenFocus(bot?.id, setTab); // L64: the bot started using its browser (lib/autoscreen.ts)
  if (!bot) return null;
  const isRoom = bot.kind === "room";
  // Wave 6: a bot someone shares with you — only what you may see: who owns it, your role, the call button.
  if (bot.access) {
    const a = bot.access;
    return (
      <aside className="details" style={accentStyle(bot.color, bot.character?.customColor)} aria-label={t("details.aria", { name: bot.name })}>
        <div className="details-top">
          <IconButton icon="close" label={t("chat.hideDetails")} onClick={() => toggleDetails(false)} />
        </div>
        <div className="details-id">
          <BotAvatar bot={bot} size={72} badge interactive />
          <h2>{bot.name}</h2>
          {bot.label && <p>{bot.label}</p>}
        </div>
        <div className="details-body">{/* scrolls: « Ce que le bot sait de moi » below can be long */}
        <section className="section">
          <p className="small"><Icon name="users" size={13} /> {t("ws.sharedTitle", { owner: a.ownerName, ws: a.workspaceName })}</p>
          <p className="muted small">{t("ws.summaryRole", { role: t(`ws.role.${a.role}`) })} — {t(`ws.perm.${a.role}`)}</p>
          {a.privateChats && <MemberChatsNote ownerName={a.ownerName} />}
          {a.canTalk && (
            <button type="button" className="btn btn-block btn-accent" onClick={() => startCall(bot.id)}>
              <Icon name="wave" size={16} /> {t("composer.startCall")}
            </button>
          )}
        </section>
        <AboutMePanel bot={bot} />{/* V1-040/045 « Ce que le bot sait de moi » (AboutMe.tsx) */}
        </div>
      </aside>
    );
  }
  const tabs: { id: Tab; label: string }[] = [
    { id: "activity", label: t("details.tab.activity") },
    { id: "tasks", label: t("details.tab.tasks") },
    { id: "library", label: t("details.tab.library") },
  ];
  return (
    <aside className="details" style={accentStyle(bot.color, bot.character?.customColor)} aria-label={t("details.aria", { name: bot.name })}>
      <div className="details-top">
        <IconButton icon="settings" label={t("chat.botSettings")} onClick={() => openBotSettings(bot.id)} />
        <IconButton icon="close" label={t("chat.hideDetails")} onClick={() => toggleDetails(false)} />
      </div>
      <div className="details-id">
        <BotAvatar bot={bot} size={72} badge interactive />
        <h2>{bot.name}</h2>
        {bot.label && <p>{bot.label}</p>}
        {!isRoom && <SubscriptionBadge model={bot.model} />}
      </div>
      <div className="tabs" role="tablist" aria-label={t("details.tabs")}>
        {tabs.map((x) => (
          <button key={x.id} type="button" role="tab" aria-selected={tab === x.id} className={`tab ${tab === x.id ? "is-active" : ""}`} onClick={() => setTab(x.id)}>
            {x.label}
          </button>
        ))}
      </div>
      <div className="details-body" role="tabpanel">
        {tab === "activity" && (
          <>
            <Upcoming bot={bot} />
            {!isRoom && !bot.access && <GithubActivity key={"gh"+bot.id} bot={bot.id}/>}
            {!isRoom && <GemsSection key={`g${bot.id}`} bot={bot} />}
            {!isRoom && <IncidentsSection key={`i${bot.id}`} bot={bot} />}
            {!isRoom && !bot.access && <AppEventsSection key={`ae${bot.id}`} bot={bot} />}{/* L184 apps' own notices (ChatPlus.tsx) */}
            {isRoom && <Members room={bot} />}
            {!isRoom && <ComputerSection key={`c${bot.id}`} bot={bot} />}
            {!isRoom && !bot.disabledTools.includes("mycomputer") && <MyComputerSection />}
            {!isRoom && <VoiceSection key={`v${bot.id}`} bot={bot} />}
          </>
        )}
        {tab === "tasks" && <TasksTab bot={bot} />}
        {tab === "library" && <LibraryTab key={bot.id} bot={bot} />}
      </div>
    </aside>
  );
}
