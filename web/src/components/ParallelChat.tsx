import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { api, enc, errText } from "../api";
import { useT } from "../i18n";
import { IDLE_LIVE, useStore } from "../store";
import type { Row } from "../types";
import { useSideChat } from "../lib/sidechat";
import { enterSends, touchKeyboard, useEnterMode } from "../lib/enterkey";
import { sendKeysFor } from "../../../mobile/shared/sendKey";
import { BotAvatar } from "./Avatar";
import { Icon } from "./Icon";
import { ActivityLine, buildItems, RowItems } from "./Transcript";
import { useSimpleMode } from "../lib/simplemode"; import { groupBotStatus } from "../../../server/src/clientshared/botstatus"; // statut du bot épuré
import { IconButton } from "./ui";
import { MAX_MESSAGE_CHARS, messageLength } from "../../../server/src/clientshared/messagelimit"; // the one message limit, same as the server's

const EMPTY: Row[] = [];

/**
 * A second conversation of the SAME bot, beside the first (sweep reports Timon T29 / Agent Zero): the thread under one
 * message of the main chat, which the bot works on in its own lane — so both run at once, up to the bot's 3 tasks
 * (server agent/lanes.ts). « botId~new »: nothing yet — the first message starts it (POST /bots/:id/parallel, server
 * convshareroutes.ts) and the column becomes « botId~<seq> ». Shown in the side columns (SideChat.tsx), 1 100 px and wider.
 */
export function ParallelChat({ id, botId, seq }: { id: string; botId: string; seq: number | null }) {
  const t = useT();
  const bot = useStore((s) => s.bots[botId]);
  const rows = useStore((s) => s.threads[botId]?.rows ?? EMPTY);
  const botLive = useStore((s) => s.live[botId]) ?? IDLE_LIVE;
  const enterMode = useEnterMode((s) => s.mode);
  const lane = seq !== null ? botLive.tasks?.find((x) => x.thread === seq) : undefined;
  const live = seq === null ? IDLE_LIVE : lane && botLive.thread !== seq ? { ...botLive, running: lane.running, activity: lane.activity, awaiting: lane.awaiting, startedAt: lane.startedAt, thread: seq, caption: null } : botLive.thread === seq ? botLive : IDLE_LIVE;
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const sendingNow = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const parent = seq !== null ? rows.find((r) => r.seq === seq && !r.thread) : undefined;
  const replies = useMemo(() => (seq === null ? EMPTY : rows.filter((r) => r.thread === seq)), [rows, seq]);
  const running = live.thread === seq && live.running;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const head = useMemo(() => (parent ? buildItems([parent], false) : []), [parent, t]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const items = useMemo(() => (seq === null ? [] : buildItems(rows, running, seq)), [rows, running, seq, t]);
  const simple = useSimpleMode((s) => s.simple);
  const liveStatus = useMemo(() => (simple ? groupBotStatus(replies).liveSeq : null), [simple, replies]); // statut épuré : pas de doublon avec la ligne ouverte
  const showActivity = live.thread === seq && liveStatus === null && (live.running || !!live.awaiting);
  useLayoutEffect(() => { const el = scroller.current; if (el) el.scrollTop = el.scrollHeight; }, [items.length, showActivity, replies.length]);
  if (!bot) return null;
  const side = useSideChat.getState();
  const length = messageLength(text);
  const send = async () => {
    const sent = text;
    const words = text.trim();
    if (!words || sendingNow.current || length.over) return;
    sendingNow.current = true;
    setSending(true); setError(null);
    try {
      if (seq === null) {
        const r = await api<{ row: Row; thread: number }>("POST", `/bots/${enc(botId)}/parallel`, { text: words });
        useStore.getState().addRows(botId, [r.row]);
        const current = useSideChat.getState();
        current.set(current.ids.map((x) => (x === id ? `${botId}~${r.thread}` : x)));
      } else {
        const keys = sendKeysFor(`${botId}/thread/${seq}`);
        const r = await api<{ row: Row }>("POST", `/bots/${enc(botId)}/messages`, { text: words, thread: seq, clientKey: keys.keyFor(words) });
        keys.done();
        useStore.getState().addRows(botId, [r.row]);
      }
      setText(current => current === sent ? "" : current);
    } catch (e) { setError(errText(e)); } finally { sendingNow.current = false; setSending(false); }
  };
  const title = parent?.body.kind === "message" ? parent.body.text.replace(/\s+/g, " ").trim() : "";
  return (
    <section className="main side-chat parallel-chat" aria-label={t("parallel.label", { name: bot.name })}>
      <header className="side-chat-head">
        <BotAvatar bot={bot} size={28} />
        <span className="parallel-title">
          <strong className="truncate">{bot.name}</strong>
          <span className="muted small truncate">{seq === null ? t("parallel.new") : title ? t("parallel.about", { text: title.length > 50 ? `${title.slice(0, 50)}…` : title }) : t("parallel.second")}</span>
        </span>
        {running && <span className="dot-inline dot-pulse" title={t("side.working")} />}
        <span className="spacer" />
        <IconButton icon="close" label={t("side.close")} onClick={() => side.remove(id)} />
      </header>
      <div className="chat-body-row side-chat-body">
        <div className="thread-body parallel-body" ref={scroller}>
          <div className="transcript-inner thread-inner">
            {seq === null ? <p className="muted small parallel-empty">{t("parallel.emptyHint", { name: bot.name })}</p> : (
              <>
                {parent && <div className="thread-parent"><RowItems items={head} bot={bot} mode="thread" /></div>}
                <RowItems items={items} bot={bot} mode="thread" />
                {showActivity && <ActivityLine bot={bot} live={live} rows={replies} />}
              </>
            )}
          </div>
        </div>
      </div>
      <form className="side-chat-composer" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <textarea className="input parallel-input" rows={1} value={text} readOnly={sending && seq === null} placeholder={t("parallel.placeholder", { name: bot.name })} aria-label={t("parallel.placeholder", { name: bot.name })} aria-invalid={length.over || undefined}
          onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (enterSends(e, enterMode, touchKeyboard()) && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }} />
        <button type="submit" className="btn btn-accent" disabled={sending || !text.trim() || length.over} aria-label={length.over ? t("composer.tooLongSend") : t("passage.send")}><Icon name="send" size={15} /></button>
      </form>
      {length.showCounter && <p className={`composer-count${length.over ? " is-over" : ""}`}>{length.over ? t("composer.tooLong", { n: length.chars.toLocaleString(), max: MAX_MESSAGE_CHARS.toLocaleString() }) : t("composer.charCount", { n: length.chars.toLocaleString(), max: MAX_MESSAGE_CHARS.toLocaleString() })}</p>}
      {error && <p className="thread-error" role="alert">{error}</p>}
    </section>
  );
}
