/**
 * Reasoning written into the reply's text (audit magpie, À faire n° 8, line 62). Some open models — several of
 * OpenRouter's ":free" ones among them — write their thinking inline as `<think>…</think>` (or `<thinking>…</thinking>`)
 * at the very start of their answer, instead of the separate `reasoning_content` field (openai-compat.ts). That block is
 * never shown as the reply: it goes to the turn's reasoning view (`onReasoning`, the caption under the bot's name), and
 * only what follows the closing tag is the answer, streamed and stored.
 *
 * Only a block that opens the reply (leading spaces allowed) is taken: a tag written later — in a code sample about such
 * tags, say — stays as written. A block never closed (the answer was cut off) is all reasoning.
 *
 * Harmony/channel spellings (local deepseek/qwen through a wrong chat template): `<|channel|>thought … <channel|>final…`,
 * `<|start|>assistant<|channel|>analysis<|message|>…<|end|>`. Same rule: only at the opening of the reply is the
 * thought channel taken as reasoning and the final channel marker dropped; the client's chat never sees either.
 * `stripLeakedReasoning` is the whole-text safety net for paths that stored the raw text anyway (a routine result
 * posted from another lane): there the special channel tokens are removed wherever they appear, because they are
 * never user content.
 */
const OPEN_THINK = /^\s*<((?:think|thinking))>/i;
const OPEN_CHANNEL = /^\s*(?:<\|start\|>\s*assistant\s*)?<\|?channel\|?>\s*(?:thought|thinking|analysis)\s*(?:<\|message\|>)?/i;
const OPEN_FINAL = /^\s*(?:<\|start\|>\s*assistant\s*)?<\|?channel\|?>\s*final\s*(?:<\|message\|>)?/i;
/** Closers of a thought channel block, in the spellings the local templates actually emit. */
const CHANNEL_CLOSERS = ["<channel|>", "<|channel|>", "<|end|>", "<|endoftext|>"];
/** Space-stripped openings a reply may still be arriving as (split across chunks). */
const CANDIDATES: string[] = (() => {
  const out = ["<think>", "<thinking>", "<|start|>assistant"];
  for (const chan of ["<|channel|>", "<channel|>"])
    for (const word of ["thought", "analysis", "thinking", "final"]) {
      out.push(chan + word, chan + word + "<|message|>", "<|start|>assistant" + chan + word, "<|start|>assistant" + chan + word + "<|message|>");
    }
  return out;
})();

/** Is this buffer still possibly the start of a reasoning/final opening (more chunks may complete it)? */
function couldBeOpening(buf: string): boolean {
  const t = buf.replace(/\s+/g, "").toLowerCase();
  if (!t) return true;
  if (!t.startsWith("<")) return false;
  return CANDIDATES.some((c) => c.startsWith(t));
}

export class ThinkSplitter {
  private state: "start" | "think" | "text" = "start";
  private buf = "";
  private closers: string[] = [];
  /** The answer's text, without the reasoning block. */
  text = "";
  /** The reasoning taken out of it. */
  reasoning = "";
  constructor(private onText?: (d: string) => void, private onReasoning?: (d: string) => void) {}

  private emitText(d: string) { if (!d) return; this.text += d; this.onText?.(d); }
  private emitReasoning(d: string) { if (!d) return; this.reasoning += d; this.onReasoning?.(d); }

  /** Consume as much of the buffer as can be decided now; with `final`, everything left is decided. */
  private drain(final: boolean): void {
    for (;;) {
      if (this.state === "text") { const b = this.buf; this.buf = ""; this.emitText(b); return; }
      if (this.state === "start") {
        const fin = OPEN_FINAL.exec(this.buf);
        // A final marker only just completed might still grow a `<|message|>`: wait for the next chunk (not at the end).
        if (fin && (final || /message/i.test(fin[0]) || this.buf.slice(fin[0].length).trim() !== "")) {
          this.buf = this.buf.slice(fin[0].length); this.state = "text"; continue;
        }
        const think = OPEN_THINK.exec(this.buf);
        if (think) { this.closers = [`</${think[1].toLowerCase()}>`]; this.buf = this.buf.slice(think[0].length); this.state = "think"; continue; }
        const chan = OPEN_CHANNEL.exec(this.buf);
        if (chan) { this.closers = CHANNEL_CLOSERS; this.buf = this.buf.slice(chan[0].length); this.state = "think"; continue; }
        if (!final && couldBeOpening(this.buf)) return;
        this.state = "text"; continue;
      }
      // Inside a reasoning block: everything up to a closing tag is reasoning; keep a tail that may start the tag.
      const lower = this.buf.toLowerCase();
      let at = -1, closeLen = 0;
      for (const c of this.closers) { const i = lower.indexOf(c); if (i >= 0 && (at < 0 || i < at)) { at = i; closeLen = c.length; } }
      if (at >= 0) {
        this.emitReasoning(this.buf.slice(0, at));
        this.buf = this.buf.slice(at + closeLen).replace(/^\s+/, "");
        this.closers = [];
        this.state = "start";
        continue;
      }
      if (final) { this.emitReasoning(this.buf); this.buf = ""; this.state = "text"; return; }
      const keep = Math.max(...this.closers.map((c) => c.length)) - 1;
      if (this.buf.length > keep) { this.emitReasoning(this.buf.slice(0, this.buf.length - keep)); this.buf = this.buf.slice(-keep); }
      return;
    }
  }

  push(delta: string): void { this.buf += delta; this.drain(false); }

  /** The end of the stream: what is still held goes where it belongs. */
  end(): void {
    this.drain(true);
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

/**
 * The final answer only, for a text stored or posted whole: a leading reasoning block (any spelling) is dropped, and
 * stray channel special tokens anywhere in it are removed — they are never something a client should read. A `<think>`
 * tag in the middle of a genuine answer (a code sample) is kept, as in `splitThink`.
 */
export function stripLeakedReasoning(text: string): string {
  let t = splitThink(text).text;
  // A thought channel that opened mid-text (a lane that stored the raw stream): its block, closed or not, is not the reply.
  t = t.replace(/<\|?channel\|?>\s*(?:thought|thinking|analysis)\s*(?:<\|message\|>)?[\s\S]*?(?:<\|?channel\|?>|<\|end\|>|<\|endoftext\|>)/gi, "");
  t = t.replace(/<\|?channel\|?>\s*(?:thought|thinking|analysis)\s*(?:<\|message\|>)?[\s\S]*$/i, "");
  t = t.replace(/(?:<\|start\|>\s*assistant\s*)?<\|?channel\|?>\s*final\s*(?:<\|message\|>)?/gi, "");
  t = t.replace(/<\|(?:start\|>|end\|>|endoftext\|>|message\|>)/gi, "");
  return t.trim();
}
