import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { api, errText } from "../api";
import { useT } from "../i18n";
import { IDLE_LIVE, useStore } from "../store";
import type { Row } from "../types";
import { accentStyle } from "../lib/colors";
import { Icon } from "./Icon";
import { ActivityLine, buildItems, RowItems } from "./Transcript";
import { useSimpleMode } from "../lib/simplemode"; import { groupBotStatus } from "../../../server/src/clientshared/botstatus"; // statut du bot épuré
import { IconButton } from "./ui";
import { ThreadTools } from "./ThreadTools"; // rename / archive / delete this thread, and the other threads (server threadmeta.ts)
import { sendKeysFor } from "../../../mobile/shared/sendKey";
import { SIDE_MIN_WIDTH, useSideChat } from "../lib/sidechat"; // « Ouvrir à côté »: this thread as a second conversation beside the chat
import { MAX_MESSAGE_CHARS, messageLength } from "../../../server/src/clientshared/messagelimit"; // the one message limit, same as the server's

const EMPTY: Row[] = [];

/** A side conversation on one message: the message, its replies, and a small composer. */
export function ThreadPanel({ botId, seq }: { botId: string; seq: number }) {
  const bot = useStore((s) => s.bots[botId]);
  const rows = useStore((s) => s.threads[botId]?.rows ?? EMPTY);
  const botLive = useStore((s) => s.live[botId]) ?? IDLE_LIVE;
  // Lanes (server agent/lanes.ts): while several tasks run, this thread's own task state is in `tasks`.
  const lane = botLive.tasks?.find((x) => x.thread === seq);
  const live = lane && botLive.thread !== seq ? { ...botLive, running: lane.running, activity: lane.activity, awaiting: lane.awaiting, startedAt: lane.startedAt, thread: seq, caption: null } : botLive;
  const closeThread = useStore((s) => s.closeThread);
  const t = useT();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tools, setTools] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  const parent = rows.find((r) => r.seq === seq && !r.thread);
  const replies = useMemo(() => rows.filter((r) => r.thread === seq), [rows, seq]);
  const here = live.thread === seq;
  const running = here && live.running;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const head = useMemo(() => (parent ? buildItems([parent], false) : []), [parent, t]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const items = useMemo(() => buildItems(rows, running, seq), [rows, running, seq, t]);
  const last = replies[replies.length - 1]?.body;
  const streaming = last?.kind === "message" && !!last.streaming;
  const simple = useSimpleMode((s) => s.simple);
  const liveStatus = useMemo(() => (simple ? groupBotStatus(replies).liveSeq : null), [simple, replies]); // statut épuré : pas de doublon avec la ligne ouverte
  const showActivity = here && liveStatus === null && ((live.running && !streaming) || !!live.awaiting);

  useEffect(() => {
    input.current?.focus();
  }, [seq]);
  // OBT-087: a reply shown here is read — the thread's dot goes off (server threadseen.ts).
  const lastSeq = replies[replies.length - 1]?.seq ?? 0;
  useEffect(() => {
    if (lastSeq) void api("POST", `/bots/${encodeURIComponent(botId)}/threads/${seq}/read`).catch(() => undefined);
  }, [botId, seq, lastSeq]);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [items.length, showActivity, replies.length]);

  if (!bot) return null;

  const length = messageLength(text);
  const send = async () => {
    const words = text.trim();
    if (!words || sending || length.over) return;
    setSending(true);
    setError(null);
    try {
      const keys = sendKeysFor(`${botId}/thread/${seq}`); // the same key if this reply is sent again after a lost answer
      const r = await api<{ row: Row }>("POST", `/bots/${botId}/messages`, { text: words, thread: seq, clientKey: keys.keyFor(words) });
      keys.done();
      useStore.getState().addRows(botId, [r.row]);
      setText("");
    } catch (e) {
      setError(errText(e));
    } finally {
      setSending(false);
      input.current?.focus();
    }
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    } else if (e.key === "Escape") closeThread();
  };

  return (
    <aside className="details thread-panel" style={accentStyle(bot.color, bot.character?.customColor)} aria-label={t("thread.title", { name: bot.name })}>
      <div className="details-top thread-top">
        <span className="thread-title">
          <Icon name="thread" size={16} />
          <strong>{t("thread.heading")}</strong>
          <span className="thread-sub truncate">{bot.name}</span>
        </span>
        {window.innerWidth >= SIDE_MIN_WIDTH && !bot.access && bot.kind === "agent" && <IconButton icon="panel" label={t("parallel.besideThread")} onClick={() => { useSideChat.getState().add(`${botId}~${seq}`); closeThread(); }} />}
        {!bot.access && <IconButton icon="more" label={t("threadx.label")} onClick={() => setTools((v) => !v)} />}
        <IconButton icon="close" label={t("thread.close")} onClick={closeThread} />
      </div>
      {tools && <ThreadTools botId={botId} seq={seq} onGone={closeThread} />}
      <div className="thread-body" ref={scroller}>
        <div className="transcript-inner thread-inner">
          {parent ? <div className="thread-parent"><RowItems items={head} bot={bot} mode="thread" /></div> : <p className="muted small">{t("thread.parentGone")}</p>}
          <div className="thread-divider"><span>{replies.filter((r) => r.body.kind === "message").length ? t("thread.replies") : t("thread.none")}</span></div>
          <RowItems items={items} bot={bot} mode="thread" />
          {showActivity && <ActivityLine bot={bot} live={live} rows={replies} />}
        </div>
      </div>
      <form
        className="thread-compose"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <label className="sr-only" htmlFor="thread-input">{t("thread.placeholder")}</label>
        <textarea
          id="thread-input"
          ref={input}
          className="input thread-input"
          rows={2}
          value={text}
          placeholder={t("thread.placeholder")}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
        />
        <button type="submit" className="btn btn-primary btn-icon" disabled={!text.trim() || sending || length.over} aria-label={length.over ? t("composer.tooLongSend") : t("thread.send")} title={length.over ? t("composer.tooLongSend") : t("thread.send")}>
          <Icon name="send" size={16} />
        </button>
      </form>
      {length.showCounter && <p className={`composer-count${length.over ? " is-over" : ""}`}>{length.over ? t("composer.tooLong", { n: length.chars.toLocaleString(), max: MAX_MESSAGE_CHARS.toLocaleString() }) : t("composer.charCount", { n: length.chars.toLocaleString(), max: MAX_MESSAGE_CHARS.toLocaleString() })}</p>}
      {error && <p className="thread-error" role="alert">{error}</p>}
    </aside>
  );
}
