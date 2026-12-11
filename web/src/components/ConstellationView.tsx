/**
 * « Constellation de l'équipe »: the whole team as a live map, reached from Commandement (tab « Constellation »). Every
 * bot is its own small character (cached images on one canvas), the master bot bigger in the centre, the others each on
 * their own around it; a badge for its role and the mark of the model it thinks with; its live state as a quiet mark
 * (working: it breathes, a mint arc runs round it and it shows now and then what it does; waiting for you: a soft blue
 * ring that pulses and a dot; resting: dimmed; writing: « … »). One clean line per bot shows the team's structure (a tree
 * around the master: « relié à »); real work shows ON it: the way between two bots that worked together lately is softly
 * lit, and a glowing packet travels along it when a message passes (a small document for a hand-off). Hovering or
 * focusing a bot lights the ways to its real partners and dims the rest. Short side lines tie each bot to its neighbours,
 * so the whole team is one web, and a soft fluid flows along every line (outwards from the master when nothing passes,
 * the way the work goes on lit lines). Now and then a bot says a little phrase: what it is really doing (its current
 * task as the command view gives it), « Envoyé à Nova ✓ » when its message passes, else a short status for its role.
 *
 * Real data only: the command view (GET /api/command: cards, sections, links — messages between bots, failures handed
 * over, shared group chats), the store's live states and unread counts (the sidebar's rule, lib/botactivity.ts), and the
 * event stream: a bot's message to a teammate (a `rows` event whose message has origin bot) sends a dot; a reply being
 * written (streaming) shows « … ». A hand-off has no event of its own: it shows when the view reloads (lastAt grew).
 * Accessible: arrows move between bots, Enter opens the chat, an announcement says who is focused, and « Voir en liste »
 * gives the same facts as a list.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useT, type Key } from "../i18n";
import { useStore } from "../store";
import { onServerEvent } from "../events";
import type { CommandCard, CommandView } from "../types";
import { activityOf } from "../lib/botactivity";
import { isLiveLink, teamOf } from "../lib/command";
import { badgeOf, CONSTELLATION_FILTERS, edgesOf, filterCounts, freshOf, listRows, matchesFilter, neighbour, routeOf, type ConstellationFilter, type Direction, type ListRow, type NodeState } from "../lib/constellation";
import { activityPhrase } from "./Transcript";
import { BotAvatar } from "./Avatar";
import { Icon } from "./Icon";
import { Empty, IconButton, useTick } from "./ui";
import { ConstellationCanvas, type ConstellationBot, type ConstellationHandle } from "./constellation/ConstellationCanvas";
import { ModelMark, useModelWords } from "./constellation/ModelMark";
import { modelInfoOf, type ModelInfo } from "../lib/modelbrand";
import { useReducedMotion } from "../lib/useReducedMotion";
import "../styles/constellation.css";

const COMPOSING_MS = 6000;
const KEYS: Record<string, Direction> = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" };

/** Who is writing a reply right now (streaming messages seen on the stream), each mark fading after a few seconds. */
function useComposing(): Record<string, number> {
  const [marks, setMarks] = useState<Record<string, number>>({});
  useEffect(() => onServerEvent((ev) => {
    if (ev.type !== "rows") return;
    const last = ev.rows.filter((r) => r.body.kind === "message" && r.body.role === "assistant").pop();
    if (!last || last.body.kind !== "message") return;
    const streaming = !!last.body.streaming;
    setMarks((m) => {
      if (streaming) return { ...m, [ev.botId]: Date.now() };
      if (!(ev.botId in m)) return m;
      const { [ev.botId]: _gone, ...rest } = m;
      return rest;
    });
  }), []);
  const now = useTick(2000, Object.keys(marks).length > 0);
  return useMemo(() => Object.fromEntries(Object.entries(marks).filter(([, at]) => now - at < COMPOSING_MS)), [marks, now]);
}

export interface ConstellationRow extends ListRow { card: CommandCard; model: ModelInfo | null }

export default function ConstellationView({ view, cards }: { view: CommandView; cards: CommandCard[] }) {
  const t = useT();
  const storeBots = useStore((s) => s.bots);
  const call = useStore((s) => s.call);
  const composing = useComposing();
  const now = useTick(15_000);
  const [filter, setFilter] = useState<ConstellationFilter>("all");
  const [query, setQuery] = useState("");
  const [asList, setAsList] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [pinned, setPinned] = useState(false);
  const [, setCam] = useState(0);
  const map = useRef<ConstellationHandle>(null);

  const groupOrder = useMemo(() => [...view.sections.map((s) => s.id), "none", "shared"], [view.sections]);
  const usedGroups = new Set(cards.map((c) => teamOf(c)));
  const groups = useMemo(() => {
    const solo = usedGroups.size === 1 && usedGroups.has("none");
    return groupOrder.filter((g) => usedGroups.has(g)).map((g) => ({ id: g, label: solo ? "" : g === "none" ? t("command.filter.noSection") : g === "shared" ? t("command.filter.shared") : view.sections.find((s) => s.id === g)?.name ?? "" }));
  }, [groupOrder, [...usedGroups].join(), t]); // eslint-disable-line react-hooks/exhaustive-deps
  const groupName = (id: string) => groups.find((g) => g.id === id)?.label ?? "";

  // One row per bot: its state (the sidebar's rule), whether it writes, what it does now, its badge.
  const rows: ConstellationRow[] = useMemo(() => cards.map((c) => {
    const state: NodeState = activityOf({ id: c.botId, unread: storeBots[c.botId]?.unread ?? 0 }, c.live);
    const speaking = c.botId in composing || (call?.botId === c.botId && call.status === "live" && call.speaking) || c.live.activity?.kind === "messaging";
    const task = c.live.awaiting?.reason || c.live.caption || (c.live.running ? activityPhrase(c.live, [], now) : "") || c.mission?.title || "";
    return { id: c.botId, name: c.name, label: c.label, state, speaking, task, group: teamOf(c), primary: c.primary, card: c, model: modelInfoOf(c.model) };
  }), [cards, storeBots, composing, call, now]);
  const byId = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);
  const counts = useMemo(() => filterCounts(rows), [rows]);

  const bots: ConstellationBot[] = useMemo(() => rows.map((r) => ({
    id: r.id, name: r.name, group: r.group, primary: r.primary, shape: r.card.shape, color: r.card.color, character: r.card.character,
    state: r.state, speaking: r.speaking, match: matchesFilter(r, filter, query), badge: badgeOf(r.label, r.primary), photoId: r.id, model: r.model,
  })), [rows, filter, query]);
  const shownIds = useMemo(() => new Set(rows.map((r) => r.id)), [rows]);
  const edges = useMemo(() => edgesOf(view.links, shownIds), [view.links, shownIds]);
  const liveEdges = useMemo(() => new Set(edges.filter((e) => isLiveLink(e, now)).map((e) => e.id)), [edges, now]);

  // Travelling dots: messages between bots as they arrive, and hand-offs or messages found newer at a reload.
  const edgesRef = useRef(edges);
  edgesRef.current = edges;
  // Little phrases (engine.ts say): what a bot is really doing, or a short status for its role, never made-up facts.
  const live = useRef({ t, rows, byId });
  live.current = { t, rows, byId };
  const nameOf = (id: string) => live.current.byId.get(id)?.name ?? useStore.getState().bots[id]?.name ?? "";
  useEffect(() => onServerEvent((ev) => {
    if (ev.type !== "rows") return;
    const room = useStore.getState().bots[ev.botId]?.kind === "room" ? ev.botId : null;
    for (const r of ev.rows) {
      const b = r.body;
      if (b.kind !== "message" || b.streaming || b.origin?.kind !== "bot" || !seen(ev.botId, r.seq)) continue;
      // The packet travels along the team's structure, from the sender to each bot that receives it.
      const hops = routeOf(edgesRef.current, b.origin.id, ev.botId, room);
      if (hops.length) for (const h of hops) map.current?.pulse(h.forward ? h.edge.a : h.edge.b, h.forward ? h.edge.b : h.edge.a);
      else if (!room) map.current?.pulse(b.origin.id, ev.botId);
      if (!room) map.current?.say(b.origin.id, live.current.t("cst.say.sent", { name: nameOf(ev.botId) }));
    }
  }), []);
  const lastSeen = useRef(new Map<string, number>());
  useEffect(() => {
    for (const l of freshOf(lastSeen.current, view.links)) {
      map.current?.pulse(l.from, l.to, l.kind === "handoff" ? "handoff" : "message");
      if (l.kind === "handoff") map.current?.say(l.from, live.current.t("cst.say.handoff", { name: nameOf(l.to) }));
    }
    lastSeen.current = new Map(view.links.map((l) => [l.id, l.lastAt]));
  }, [view.links]);

  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced || asList) return;
    const tick = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      const { t: tr, rows: all } = live.current;
      const busy = all.filter((r) => r.state !== "idle" && matchesFilter(r, filter, query));
      for (let i = 0; i < 6 && busy.length; i++) {
        const r = busy.splice(Math.floor(Math.random() * busy.length), 1)[0];
        const text = r.state === "waiting" ? tr("cst.say.waiting") : r.speaking ? tr("cst.say.writing") : r.task || tr(`cst.say.role.${badgeOf(r.label, r.primary)}` as Key);
        if (map.current?.say(r.id, text)) break;
      }
    }, 1500);
    return () => window.clearInterval(tick);
  }, [reduced, asList, filter, query]);

  const open = useCallback((id: string) => { if (useStore.getState().bots[id]) useStore.getState().selectBot(id); }, []);
  const onActivate = useCallback((id: string, how: "mouse" | "touch") => {
    // A tap shows the bot first (no hover on a touch screen); a second tap, or a click, opens its chat.
    if (how === "touch" && !(pinned && focus === id)) { setFocus(id); setPinned(true); return; }
    open(id);
  }, [pinned, focus, open]);
  const onKey = (e: KeyboardEvent<HTMLCanvasElement>) => {
    const pts = map.current?.points() ?? [];
    let next: string | null = null;
    if (KEYS[e.key]) next = neighbour(pts, focus, KEYS[e.key]);
    else if (e.key === "Home") next = neighbour(pts, null, "up");
    else if ((e.key === "Enter" || e.key === " ") && focus) { e.preventDefault(); open(focus); return; }
    else if (e.key === "Escape") { setFocus(null); setPinned(false); return; }
    else if (e.key === "+" || e.key === "=") map.current?.zoomBy(1.25);
    else if (e.key === "-") map.current?.zoomBy(0.8);
    else if (e.key === "0") map.current?.fit();
    else return;
    e.preventDefault();
    if (next) { setFocus(next); setPinned(true); map.current?.reveal(next); }
  };
  // The focused bot must stay one that is shown.
  useEffect(() => { if (focus && !bots.some((b) => b.id === focus && b.match)) { setFocus(null); setPinned(false); } }, [bots, focus]);

  const tipId = (pinned && focus) || hover;
  const tipRow = tipId ? byId.get(tipId) : undefined;
  const at = tipId ? map.current?.screenOf(tipId) : null;
  const stateWord = (s: NodeState) => t(`cst.state.${s}` as Key);
  const modelWords = useModelWords();
  const focusedRow = focus ? byId.get(focus) : undefined;
  const shown = bots.filter((b) => b.match).length;

  if (!cards.length) return <div className="cst-empty"><Empty icon="users" title={t("command.empty.title")}>{t("command.empty.text")}</Empty></div>;
  return (
    <div className="cst">
      <div className="cst-bar">
        <label className="cst-search">
          <Icon name="search" size={15} />
          <input className="input input-small" type="search" value={query} placeholder={t("cst.search")} aria-label={t("cst.searchLabel")} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <div className="cst-chips" role="group" aria-label={t("sidebar.activity.label")}>
          {CONSTELLATION_FILTERS.map((f) => (
            <button key={f} type="button" className={`cst-chip ${f !== "all" ? `is-${f}` : ""} ${filter === f ? "is-on" : ""}`} aria-pressed={filter === f} onClick={() => setFilter(filter === f && f !== "all" ? "all" : f)}>
              {f !== "all" && <span className="cst-chip-dot" aria-hidden="true" />}
              {t(`sidebar.activity.${f}` as Key)}<span className="cst-chip-n">{counts[f]}</span>
            </button>
          ))}
        </div>
        <button type="button" className="btn btn-small cst-list-btn" aria-pressed={asList} onClick={() => setAsList(!asList)}>
          <Icon name={asList ? "sparkle" : "menu"} size={14} />{t(asList ? "cst.list.hide" : "cst.list.show")}
        </button>
      </div>
      <p className="sr-only" role="status" aria-live="polite">{query || filter !== "all" ? t("cst.shown", { n: shown }) : ""}</p>

      {asList ? (
        <ConstellationList rows={rows} groupOrder={groupOrder} filter={filter} query={query} groupName={groupName} stateWord={stateWord} onOpen={open} />
      ) : (
        <div className="cst-stage">
          <ConstellationCanvas
            ref={map}
            bots={bots}
            edges={edges}
            liveEdges={liveEdges}
            groups={groups}
            interactive
            focus={focus}
            label={t("cst.label", { n: rows.length })}
            describedBy="cst-help"
            onHover={(id) => { setHover(id); if (id) setPinned(false); }}
            onActivate={onActivate}
            onCamera={() => setCam((n) => n + 1)}
            onEmpty={() => { setPinned(false); setFocus(null); }}
            onKeyDown={onKey}
            onBlur={() => setHover(null)}
          />
          <p id="cst-help" className="sr-only">{t("cst.help")}</p>
          <p className="sr-only" role="status" aria-live="polite">{focusedRow ? `${t("cst.announce", { name: focusedRow.name, state: stateWord(focusedRow.state), task: focusedRow.task || t("cst.noTask") })}${focusedRow.model ? ` ${t("cst.model.aria", { model: modelWords(focusedRow.model) })}.` : ""}` : ""}</p>
          {shown === 0 && <p className="cst-nomatch">{t("cst.noMatch")}</p>}
          <div className="cst-zoom" role="group" aria-label={t("cst.zoom")}>
            <IconButton icon="zoomIn" label={t("cst.zoomIn")} onClick={() => map.current?.zoomBy(1.3)} />
            <IconButton icon="zoomOut" label={t("cst.zoomOut")} onClick={() => map.current?.zoomBy(1 / 1.3)} />
            <IconButton icon="fit" label={t("cst.fit")} onClick={() => map.current?.fit()} />
          </div>
          <Legend />
          {tipRow && at && (
            <div className={`cst-tip ${pinned && focus === tipRow.id ? "is-pinned" : ""} ${at.y < 150 ? "is-below" : ""}`} style={{ left: at.x, top: at.y < 150 ? at.y + at.r + 10 : at.y - at.r - 10 }} role={pinned ? "dialog" : "tooltip"} aria-label={tipRow.name}>
              <div className="cst-tip-head">
                <BotAvatar bot={{ id: tipRow.id, shape: tipRow.card.shape, color: tipRow.card.color, name: tipRow.name, primary: tipRow.primary, character: tipRow.card.character }} size={28} missionState={tipRow.card.state} />
                <div className="cst-tip-id">
                  <p className="cst-tip-name">{tipRow.name}</p>
                  {(tipRow.label || groupName(tipRow.group)) && <p className="cst-tip-role">{[tipRow.label, groupName(tipRow.group)].filter(Boolean).join(" · ")}</p>}
                </div>
              </div>
              <p className={`cst-state is-${tipRow.state}`}><span className="cst-state-dot" aria-hidden="true" />{stateWord(tipRow.state)}{tipRow.speaking && <span className="cst-typing"> · {t("cst.writing")}</span>}</p>
              <p className="cst-tip-task">{tipRow.task || t("cst.noTask")}</p>
              {tipRow.model && <p className="cst-tip-model"><ModelMark model={tipRow.model} size={18} /><span aria-hidden="true">{modelWords(tipRow.model)}</span></p>}
              {pinned && focus === tipRow.id && <button type="button" className="btn btn-small btn-primary cst-tip-open" onClick={() => open(tipRow.id)}><Icon name="chat" size={14} />{t("cst.open")}</button>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const seenRows = new Set<string>();
/** A message is counted once, even when the stream sends it again (a later revision of the same row). */
function seen(botId: string, seq: number): boolean {
  const k = `${botId}:${seq}`;
  if (seenRows.has(k)) return false;
  if (seenRows.size > 2000) seenRows.clear();
  seenRows.add(k);
  return true;
}

function Legend() {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <div className={`cst-legend ${open ? "is-open" : ""}`}>
      <button type="button" className="cst-legend-btn" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="info" size={14} />{t("cst.legend.title")}</button>
      {open && (
        <ul className="cst-legend-list">
          <li><span className="cst-mark is-working" aria-hidden="true" />{t("cst.state.working")}</li>
          <li><span className="cst-mark is-waiting" aria-hidden="true" />{t("cst.state.waiting")}</li>
          <li><span className="cst-mark is-idle" aria-hidden="true" />{t("cst.state.idle")}</li>
          <li><span className="cst-mark is-typing" aria-hidden="true">…</span>{t("cst.legend.writing")}</li>
          <li><span className="cst-mark is-link" aria-hidden="true" />{t("cst.legend.link")}</li>
          <li><span className="cst-mark is-dot" aria-hidden="true" />{t("cst.legend.dot")}</li>
          <li><span className="cst-mark is-flow" aria-hidden="true" />{t("cst.legend.flow")}</li>
          <li><span className="cst-mark is-doc" aria-hidden="true" />{t("cst.legend.handoff")}</li>
          <li><span className="cst-mark is-action" aria-hidden="true"><Icon name="search" size={10} /></span>{t("cst.legend.action")}</li>
          <li><span className="cst-mark is-model" aria-hidden="true"><Icon name="sparkle" size={9} /></span>{t("cst.legend.model")}</li>
          <li><span className="cst-mark is-say" aria-hidden="true">…</span>{t("cst.legend.say")}</li>
        </ul>
      )}
    </div>
  );
}

/** « Voir en liste »: the same bots, states, tasks and teams, as buttons that open each chat. */
export function ConstellationList({ rows, groupOrder, filter, query, groupName, stateWord, onOpen }: {
  rows: ConstellationRow[]; groupOrder: string[]; filter: ConstellationFilter; query: string;
  groupName: (id: string) => string; stateWord: (s: NodeState) => string; onOpen: (id: string) => void;
}) {
  const t = useT();
  const modelWords = useModelWords();
  const list = listRows(rows, groupOrder, filter, query);
  if (!list.length) return <p className="cst-nomatch is-list">{t("cst.noMatch")}</p>;
  return (
    <div className="cst-list">
      {list.map((g) => (
        <section key={g.group} className="cst-list-group" aria-label={groupName(g.group) || t("command.title")}>
          {groupName(g.group) && <h2 className="cst-list-head">{groupName(g.group)}<span className="cst-chip-n">{g.rows.length}</span></h2>}
          <ul>
            {g.rows.map((r) => (
              <li key={r.id}>
                <button type="button" className="cst-row" onClick={() => onOpen(r.id)}>
                  <BotAvatar bot={{ id: r.id, shape: r.card.shape, color: r.card.color, name: r.name, primary: r.primary, character: r.card.character }} size={34} badge={r.primary} missionState={r.card.state} />
                  <span className="cst-row-main">
                    <span className="cst-row-name">{r.name}{r.label && <span className="cst-row-role"> · {r.label}</span>}</span>
                    {r.model && <span className="cst-row-model"><ModelMark model={r.model} size={16} /><span aria-hidden="true">{modelWords(r.model)}</span></span>}
                    <span className="cst-row-task">{r.task || t("cst.noTask")}</span>
                  </span>
                  <span className={`cst-state is-${r.state}`}><span className="cst-state-dot" aria-hidden="true" />{stateWord(r.state)}{r.speaking && <span className="cst-typing"> · {t("cst.writing")}</span>}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
