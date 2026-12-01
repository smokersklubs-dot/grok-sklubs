/**
 * Reasoning written into the reply's text (audit magpie, À faire n° 8, line 62). Some open models — several of
 * OpenRouter's ":free" ones among them — write their thinking inline as `<think>…</think>` (or `<thinking>…</thinking>`)
 * at the very start of their answer, instead of the separate `reasoning_content` field (openai-compat.ts). That block is
 * never shown as the reply: it goes to the turn's reasoning view (`onReasoning`, the caption under the bot's name), and
 * only what follows the closing tag is the answer, streamed and stored.
 *
 * Only a block that opens the reply (leading spaces allowed) is taken: a tag written later — in a code sample about such
 * tags, say — stays as written. A block never closed (the answer was cut off) is all reasoning.
 */
const OPEN = /^\s*<(think|thinking)>/i;
/** The longest opening tag ("<thinking>"), with room for leading spaces before we decide. */
const DECIDE_AT = 64;

export class ThinkSplitter {
  private state: "start" | "think" | "text" = "start";
  private buf = "";
  private close = "";
  /** The answer's text, without the reasoning block. */
  text = "";
  /** The reasoning taken out of it. */
  reasoning = "";
  constructor(private onText?: (d: string) => void, private onReasoning?: (d: string) => void) {}

  private emitText(d: string) { if (!d) return; this.text += d; this.onText?.(d); }
  private emitReasoning(d: string) { if (!d) return; this.reasoning += d; this.onReasoning?.(d); }

  push(delta: string): void {
    if (this.state === "text") return this.emitText(delta);
    this.buf += delta;
    if (this.state === "start") {
      const m = OPEN.exec(this.buf);
      if (m) { this.state = "think"; this.close = `</${m[1].toLowerCase()}>`; this.buf = this.buf.slice(m[0].length); }
      // Still possibly the start of an opening tag: wait for more.
      else if (this.buf.length < DECIDE_AT && /^\s*(<[a-z]{0,8})?$/i.test(this.buf)) return;
      else { this.state = "text"; const b = this.buf; this.buf = ""; return this.emitText(b); }
    }
    // Inside the block: everything up to the closing tag is reasoning; keep a tail that may be the start of the tag.
    const lower = this.buf.toLowerCase();
    const at = lower.indexOf(this.close);
    if (at >= 0) {
      this.emitReasoning(this.buf.slice(0, at));
      const rest = this.buf.slice(at + this.close.length).replace(/^\s+/, "");
      this.buf = "";
      this.state = "text";
      return this.emitText(rest);
    }
    const keep = this.close.length - 1;
    if (this.buf.length > keep) { this.emitReasoning(this.buf.slice(0, this.buf.length - keep)); this.buf = this.buf.slice(-keep); }
  }

  /** The end of the stream: what is still held goes where it belongs. */
  end(): void {
    if (this.state === "think") this.emitReasoning(this.buf);
    else this.emitText(this.buf);
    this.buf = "";
    this.state = "text";
  }
}

/** The same split on a whole text (an answer that did not stream). */
export function splitThink(text: string): { text: string; reasoning: string } {
  const s = new ThinkSplitter();
  s.push(text);
  s.end();
  return { text: s.text, reasoning: s.reasoning };
}
