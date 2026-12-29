/**
 * The longest chat message a person may send, in characters — one number for the server
 * (routes.ts, convshareroutes.ts, agent/editmessage.ts), the web composer and the mobile
 * composer, so the box and the refusal always agree.
 *
 * Why 32,000: about 8,000–11,000 tokens of French or English (3–4 characters per token),
 * i.e. a long brief, a full specification or a pasted chapter — far beyond a normal message,
 * yet only ~5 % of the default 200,000-token context window (config.ts), leaving the history,
 * the tools and the reply their room. The old silent ceiling was 100,000 characters
 * (~25,000–33,000 tokens, re-sent with the history on every later turn: real cost and latency
 * for no visible gain). Anything longer belongs in a file: the web composer already turns a
 * paste over 8,000 characters into a .txt attachment (web/src/lib/attachplus.ts), which the
 * bot reads whole and which this limit does not touch.
 *
 * Counted the way the server counts: the trimmed text's length (UTF-16 code units, so most
 * emoji count for 2). Attachments are not counted.
 */
export const MAX_MESSAGE_CHARS = 32_000;

/** From here the composer shows a discreet counter (the last 4,000 characters). */
export const MESSAGE_COUNTER_FROM = MAX_MESSAGE_CHARS - 4_000;

/**
 * The refusal the server sends (413). Written in English like every `fail()` text: it is the
 * key of the server dictionaries (errorsi18n.ts for French, lang/ for the others), so the
 * reader gets it in their language. The number is written out because `fail()` texts carry
 * no placeholders; a test keeps it in step with MAX_MESSAGE_CHARS.
 */
export const MESSAGE_TOO_LONG = "That message is too long (32,000 characters at most). Shorten it, or attach the text as a file.";

/** The length that counts against the limit: the trimmed text, as the server measures it. */
export const messageChars = (text: string): number => text.trim().length;

export interface MessageLength {
  /** Characters that count (trimmed). */
  chars: number;
  /** Over the limit: sending is blocked, with a clear message, never a silent truncation. */
  over: boolean;
  /** Close enough to the limit that the counter shows. */
  showCounter: boolean;
}

export function messageLength(text: string): MessageLength {
  const chars = messageChars(text);
  return { chars, over: chars > MAX_MESSAGE_CHARS, showCounter: chars >= MESSAGE_COUNTER_FROM };
}
