import { setLive } from "../bus.js";
import { pendingAnswer, reviewDraft } from "./answerdraft.js";
import type { Block, TextBlock, TurnResult } from "../llm/index.js";
import type { Row } from "../shared.js";
import { bots, rows } from "../store.js";
import type { Turn } from "./loop.js";
import { watchOutput } from "./watch.js";
import { peerReplyNote } from "./reviewproof.js";
import { cautionShown, memoryReplyNote } from "./memoryproof.js";

/** What must be said under a reply whose claims nothing supports ("" most of the time). The reply itself is never cut. */
const cautions = (turn: Turn, text: string) => [memoryReplyNote(turn, text), peerReplyNote(turn, text)].filter(Boolean).join("\n\n");
const under = (text: string, note: string) => (note ? `${text.trimEnd()}\n\n${note}` : text);

/**
 * A one-line glimpse of what the bot is thinking, taken from its reasoning summary: the latest bold
 * heading if it writes them, else the start of its latest paragraph. Sent at most twice a second.
 */
export class Caption {
  private text = "";
  private last = 0;
  private shown = "";
  constructor(private turn: Turn) {}
  push(delta: string) {
    watchOutput(this.turn.bot.id);
    this.text = (this.text + delta).slice(-4000);
    if (Date.now() - this.last < 500) return;
    this.last = Date.now();
    const headings = [...this.text.matchAll(/\*\*([^*\n]{3,80})\*\*/g)];
    const line = headings.length ? headings[headings.length - 1][1] : (this.text.split(/\n\s*\n/).pop() ?? "").replace(/\s+/g, " ").trim().slice(0, 110);
    if (!line || line === this.shown || cautions(this.turn, line)) return;
    this.shown = line;
    setLive(this.turn.user.id, this.turn.bot.id, { caption: line });
  }
}

export class StreamingRow {
  private row: Row | null = null;
  private buffer = "";
  /** Text kept from earlier pieces of the same reply (a reply cut off by the output limit and continued). */
  private kept = "";
  private lastFlush = 0;
  /** A rewrite skipped (less than 120 ms since the last one) still goes out: the voice call reads it when the model stops
   * writing, for example to stream a tool call right after « Je regarde ça. ». */
  private flushTimer?: ReturnType<typeof setTimeout>;
  constructor(private turn: Turn) {}
  private flush() {
    clearTimeout(this.flushTimer);
    this.flushTimer = undefined;
    if (!this.row) return;
    rows.rewrite(this.turn.bot, this.row.generation, this.row.seq, { kind: "message", role: "assistant", text: this.buffer, streaming: true });
    this.lastFlush = Date.now();
  }
  get started() { return this.row !== null || this.draft.length > 0; }
  // An exact-length answer cannot be checked token by token. Other replies still stream normally.
  private draft = "";
  systemPrompt() {
    const format = pendingAnswer(this.turn);
    return format ? this.turn.system + "\n" + format.instruction : this.turn.system;
  }
  reviewFormat(result: TurnResult, mayRetry: boolean) {
    if (!pendingAnswer(this.turn)) return false;
    const draft = this.draft;
    this.draft = "";
    return reviewDraft(this.turn, result, draft, mayRetry);
  }
  /** Some providers return the complete text without emitting deltas. Keep earlier pieces of a cut-off answer. */
  acceptUnstreamedText(content: Block[]) {
    if (this.buffer !== this.kept) return;
    const returned = content.filter((b): b is TextBlock => b.type === "text").map((b) => b.text).join("\n");
    if (returned) this.push(returned);
  }
  /** The model history says the same as the chat, voice and downstream handoffs: the reply as written, with the same
   * caution under its last words. Provider state, tool calls and the other blocks are kept verbatim. */
  checkedHistory(content: Block[]): Block[] {
    const original = content.filter((b): b is TextBlock => b.type === "text").map(b => b.text).join("\n");
    if (!original) return content;
    const note = cautions(this.turn, this.buffer.trim()) || cautions(this.turn, original);
    if (!note) return content;
    const last = content.findLastIndex(b => b.type === "text" && !!b.text.trim());
    return content.map((b, i) => (i === last && b.type === "text" ? { ...b, text: under(b.text, note) } : b));
  }
  /** Keeps the row open for the continuation of a reply that was cut off; returns itself. */
  hold(): StreamingRow {
    clearTimeout(this.flushTimer); this.flushTimer = undefined;
    this.kept = this.buffer;
    if (this.row) rows.rewrite(this.turn.bot, this.row.generation, this.row.seq, { kind: "message", role: "assistant", text: this.buffer, streaming: true });
    return this;
  }
  /**
   * Takes back what a failed call had started to write. With earlier pieces kept, the row goes back to them; with
   * nothing kept, the row becomes a light notice saying the reply was interrupted.
   */
  rollback(note: string) {
    clearTimeout(this.flushTimer); this.flushTimer = undefined;
    this.draft = "";
    if (!this.row || this.buffer === this.kept) return;
    this.buffer = this.kept;
    if (this.kept) rows.rewrite(this.turn.bot, this.row.generation, this.row.seq, { kind: "message", role: "assistant", text: this.kept, streaming: true });
    else { rows.rewrite(this.turn.bot, this.row.generation, this.row.seq, { kind: "notice", tone: "info", text: note }); this.row = null; }
  }
  push(delta: string) {
    if (delta) watchOutput(this.turn.bot.id);
    if (pendingAnswer(this.turn)) { this.draft += delta; return; }
    this.buffer += delta;
    if (!this.row) {
      if (!this.buffer.trim()) return;
      this.row = rows.append(this.turn.bot, { kind: "message", role: "assistant", text: this.buffer, streaming: true });
      this.lastFlush = Date.now();
    } else if (Date.now() - this.lastFlush > 120) this.flush();
    else if (!this.flushTimer) {
      this.flushTimer = setTimeout(() => this.flush(), 120 - (Date.now() - this.lastFlush) + 1);
      this.flushTimer.unref?.();
    }
  }
  /** Closes the row and returns what was said, if anything. */
  finish(sources?: { url: string; title?: string }[]): string {
    clearTimeout(this.flushTimer); this.flushTimer = undefined;
    if (!this.row) return "";
    // Only here: while the reply is being written its text just grows, which the voice call and the live channels rely on.
    const written = this.buffer.trim();
    const said = under(written, cautions(this.turn, written));
    rows.rewrite(this.turn.bot, this.row.generation, this.row.seq, { kind: "message", role: "assistant", text: said, sources: sources?.length ? sources.slice(0, 12) : undefined });
    if (!this.turn.thread) bots.bumpUnread(this.turn.bot.id); // OBT-087: the count is the main chat's; a thread shows a dot (threadseen.ts)
    if (said !== written) cautionShown(this.turn, this.row);
    this.row = null;
    this.buffer = "";
    this.kept = "";
    return said;
  }
}
