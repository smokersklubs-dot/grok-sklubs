/**
 * Reading what someone else wrote (a page, a feed, a letter, a message) in one pass.
 *
 * The usual expressions (a comment, a <script>…</script> block, a tag) look for an ending from every opening they meet.
 * When that ending is missing, each opening reads the rest of the text again, on the one thread that serves everyone.
 * The rule here: an ending that is not found after a place is not found after any later place either, so it is looked for
 * once. The results are those of the expression written above each function (htmlscan.test.ts compares the two).
 */

/** Where `re` is found at or after a place: the last answer serves for every place between the one asked for and it. */
export function finder(text: string, re: RegExp) {
  let asked = 0, at = -1, to = -1, none = Infinity;
  return (from: number): { at: number; to: number } | null => {
    if (from < none && (from < asked || from > at)) {
      re.lastIndex = asked = from;
      const m = re.exec(text);
      if (m) { at = m.index; to = re.lastIndex; } else none = from;
    }
    return from < none ? { at, to } : null;
  };
}

/** The text up to its last `end`, where an expression that stops at the first `end` finds one from every opening. */
export const upToLast = (text: string, end: string): string => { const at = text.lastIndexOf(end); return at < 0 ? "" : text.slice(0, at + end.length); };

/** text.replace(re, by), for an expression that stops at the first `end` (a tag: ">", a comment: "-->"). */
export function replaceTo(text: string, end: string, re: RegExp, by: string | ((...m: string[]) => string)): string {
  const head = upToLast(text, end);
  return head ? head.replace(re, by as string) + text.slice(head.length) : text;
}
/** text.replace(/<[^>]+>/g, by) */
export const dropTags = (text: string, by = " "): string => replaceTo(text, ">", /<[^>]+>/g, by);
/** /<([^>]+)>/.exec(text)?.[1] : the address of "Name <address>". */
export const angled = (text: string): string | undefined => /<([^>]+)>/.exec(upToLast(text, ">"))?.[1];
/** text.replace(/<!--[\s\S]*?-->/g, by) */
export const dropComments = (text: string, by = " "): string => replaceTo(text, "-->", /<!--[\s\S]*?-->/g, by);

export interface Block { /** in lower case */ name: string; /** what `tag` caught in the opening tag */ parts: string[]; body: string; all: string; at: number }
export interface BlockRule {
  /** The opening tag is read up to its ">", and the body starts there; an expression (`open` then has one name): the whole opening tag must fit it. */
  tag?: boolean | RegExp;
  /** </name > ends it too. */
  loose?: boolean;
  /** Fewest characters in the body. */
  min?: number;
  /** A body that does not fit is no block: the reading goes on from inside it. */
  fits?: (body: string) => boolean;
}
/**
 * text.matchAll(/<(name)[\s\S]*?<\/\1>/gi), or with `tag` /<(name)[^>]*>([\s\S]*?)<\/\1>/gi. `open` is the beginning of the
 * opening tag: "<" and one group of plain names, with what must follow them if anything (/<(script|style)\b/).
 */
export function* blocks(text: string, open: RegExp, rule: BlockRule = {}): Generator<Block> {
  const opening = new RegExp(open.source, "gi"), whole = rule.tag instanceof RegExp ? new RegExp(rule.tag.source, "iy") : null;
  const tagEnd = finder(text, />/g), ends = new Map<string, ReturnType<typeof finder>>();
  const closing = (name: string) => { let f = ends.get(name); if (!f) ends.set(name, f = finder(text, new RegExp(`</${name}${rule.loose ? "\\s*" : ""}>`, "gi"))); return f; };
  for (;;) {
    const o = opening.exec(text);
    if (!o) return;
    const name = o[1].toLowerCase();
    let from = opening.lastIndex, parts: string[] = [], within = text.length;
    if (rule.tag) {
      const end = tagEnd(from);
      if (!end) return;
      from = within = end.to;
    }
    // A quoted ">" may take an expression past the tag's own ">": when no block starts there, it is read again up to that one.
    for (const page of whole ? [text, text.slice(0, within)] : [text]) {
      if (whole) {
        opening.lastIndex = within; // read from another opening inside it, this same tag would give the same answer
        whole.lastIndex = o.index;
        const m = whole.exec(page);
        if (!m) break;
        from = whole.lastIndex; parts = m.slice(1);
      }
      const end = closing(name)(from + (rule.min ?? 0));
      const body = end ? text.slice(from, end.at) : "";
      if (end && (!rule.fits || rule.fits(body))) {
        opening.lastIndex = end.to;
        yield { name, parts, body, all: text.slice(o.index, end.to), at: o.index };
        break;
      }
      if (from <= within) break;
    }
  }
}
/** The same blocks replaced, like text.replace(…, by). */
export function replaceBlocks(text: string, open: RegExp, by: string | ((b: Block) => string), rule?: BlockRule): string {
  let out = "", done = 0;
  for (const b of blocks(text, open, rule)) { out += text.slice(done, b.at) + (typeof by === "string" ? by : by(b)); done = b.at + b.all.length; }
  return done ? out + text.slice(done) : text;
}

/**
 * text.matchAll(whole), for an expression that begins with `open` then [^>]* : when it fits nowhere in a tag, it fits from
 * no other opening inside that same tag, and the reading goes on after it.
 */
export function* tags(text: string, open: RegExp, whole: RegExp): Generator<RegExpExecArray> {
  const opening = new RegExp(open.source, "gi"), here = new RegExp(whole.source, "iy"), closed = whole.source.endsWith(">");
  const tagEnd = finder(text, />/g);
  for (;;) {
    const o = opening.exec(text);
    if (!o) return;
    const end = tagEnd(o.index);
    if (!end && closed) return;
    here.lastIndex = o.index;
    const m = here.exec(text);
    if (m) { yield m; opening.lastIndex = here.lastIndex; } else if (end) opening.lastIndex = end.to; else return;
  }
}
/** Whether one of these tags is there: whole.test(text). */
export const hasTag = (text: string, open: RegExp, whole: RegExp): boolean => !tags(text, open, whole).next().done;
/** The same tags replaced, like text.replace(whole, by). */
export function replaceTags(text: string, open: RegExp, whole: RegExp, by: (m: RegExpExecArray) => string): string {
  let out = "", done = 0;
  for (const m of tags(text, open, whole)) { out += text.slice(done, m.index) + by(m); done = m.index + m[0].length; }
  return done ? out + text.slice(done) : text;
}
/**
 * text.matchAll(whole), for an expression that begins inside a run of the same characters (a name before "@") and needs
 * something after that run: when it does not fit from the first `open` of a run, it fits from no other one of that run.
 */
export function* inRuns(text: string, open: RegExp, run: RegExp, whole: RegExp): Generator<RegExpExecArray> {
  const opening = new RegExp(open.source, `g${whole.flags.replace(/[gy]/g, "")}`), here = new RegExp(whole.source, `y${whole.flags.replace(/[gy]/g, "")}`), rest = new RegExp(run.source, here.flags);
  for (let o = opening.exec(text); o; o = opening.exec(text)) {
    here.lastIndex = o.index;
    rest.lastIndex = opening.lastIndex;
    const m = here.exec(text);
    if (m) { yield m; opening.lastIndex = here.lastIndex; } else if (rest.exec(text)) opening.lastIndex = rest.lastIndex;
  }
}
const NAME = /[A-Za-z0-9._%+-]/, ADDRESS = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
/** The e-mail addresses written in a text: text.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g). */
export const addressesIn = (text: string): Generator<RegExpExecArray> => inRuns(text, NAME, /[A-Za-z0-9._%+-]*/, ADDRESS);
/** The same addresses replaced by `by`. */
export function replaceAddresses(text: string, by: string): string {
  let out = "", done = 0;
  for (const m of addressesIn(text)) { out += text.slice(done, m.index) + by; done = m.index + m[0].length; }
  return out + text.slice(done);
}

/**
 * A Markdown heading line, /^signs\s+(.+?)\s*#*\s*$/ : « ## Titre ## » gives « Titre » as its last group. The title is one
 * character, or ends where the last spaces and signs can begin: the line is read once.
 */
export const headingLine = (signs: string): RegExp => new RegExp(`^${signs}(?:\\s+(?!\\s)|\\s+(?=.[\\r\\u2028\\u2029]*$))(.|.+?(?<!\\s|#(?=#)))\\s*(?:#+\\s*)?$`);

/** `add` before the last </body> of the page, or at its end when it has none. */
export function beforeBodyEnd(html: string, add: string): string {
  let at = -1;
  for (const m of html.matchAll(/<\/body>/gi)) at = m.index;
  return at < 0 ? html + add : `${html.slice(0, at)}${add}</body>${html.slice(at + 7)}`;
}
