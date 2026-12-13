import { setLive } from "../bus.js";
import type { Block, TextBlock } from "../llm/index.js";
import type { Row } from "../shared.js";
import { bots, rows } from "../store.js";
import type { Turn } from "./loop.js";
import { watchOutput } from "./watch.js";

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
    if (!line || line === this.shown) return;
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
  constructor(private turn: Turn) {}
  get started() { return this.row !== null; }
  /** Some providers return the complete text without emitting deltas. Keep earlier pieces of a cut-off answer. */
  acceptUnstreamedText(content: Block[]) {
    if (this.buffer !== this.kept) return;
    const returned = content.filter((b): b is TextBlock => b.type === "text").map((b) => b.text).join("\n");
    if (returned) this.push(returned);
  }
  /** Keeps the row open for the continuation of a reply that was cut off; returns itself. */
  hold(): StreamingRow {
    this.kept = this.buffer;
    if (this.row) rows.rewrite(this.turn.bot, this.row.generation, this.row.seq, { kind: "message", role: "assistant", text: this.buffer, streaming: true });
    return this;
  }
  /**
   * Takes back what a failed call had started to write. With earlier pieces kept, the row goes back to them; with
   * nothing kept, the row becomes a light notice saying the reply was interrupted.
   */
  rollback(note: string) {
    if (!this.row || this.buffer === this.kept) return;
    this.buffer = this.kept;
    if (this.kept) rows.rewrite(this.turn.bot, this.row.generation, this.row.seq, { kind: "message", role: "assistant", text: this.kept, streaming: true });
    else { rows.rewrite(this.turn.bot, this.row.generation, this.row.seq, { kind: "notice", tone: "info", text: note }); this.row = null; }
  }
  push(delta: string) {
    if (delta) watchOutput(this.turn.bot.id);
    this.buffer += delta;
    if (!this.row) {
      if (!this.buffer.trim()) return;
      this.row = rows.append(this.turn.bot, { kind: "message", role: "assistant", text: this.buffer, streaming: true });
      this.lastFlush = Date.now();
    } else if (Date.now() - this.lastFlush > 120) {
      rows.rewrite(this.turn.bot, this.row.generation, this.row.seq, { kind: "message", role: "assistant", text: this.buffer, streaming: true });
      this.lastFlush = Date.now();
    }
  }
  /** Closes the row and returns what was said, if anything. */
  finish(sources?: { url: string; title?: string }[]): string {
    if (!this.row) return "";
    const said = this.buffer.trim();
    rows.rewrite(this.turn.bot, this.row.generation, this.row.seq, { kind: "message", role: "assistant", text: said, sources: sources?.length ? sources.slice(0, 12) : undefined });
    if (!this.turn.thread) bots.bumpUnread(this.turn.bot.id); // OBT-087: the count is the main chat's; a thread shows a dot (threadseen.ts)
    this.row = null;
    this.buffer = "";
    this.kept = "";
    return said;
  }
}
