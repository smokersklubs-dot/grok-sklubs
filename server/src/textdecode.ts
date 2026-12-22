/**
 * « Doit marcher » (24/11): a web page in any encoding is read as its author wrote it. The charset comes from the
 * Content-Type header, else from the page's own <meta charset> / <meta http-equiv> in its first 2 kB, else a byte order
 * mark, else UTF-8 (WHATWG Encoding: https://encoding.spec.whatwg.org/#concept-encoding-get ; Node's TextDecoder knows
 * the WHATWG labels: https://nodejs.org/api/util.html#class-utiltextdecoder). An unknown label falls back to UTF-8, and
 * broken bytes become U+FFFD instead of failing (fatal: false); NUL characters are dropped.
 */
export function charsetOf(contentType: string, head: Buffer): string | null {
  const fromHeader = /charset\s*=\s*["']?([\w.:-]+)/i.exec(contentType)?.[1];
  if (fromHeader) return fromHeader;
  if (head[0] === 0xef && head[1] === 0xbb && head[2] === 0xbf) return "utf-8";
  if (head[0] === 0xff && head[1] === 0xfe) return "utf-16le";
  if (head[0] === 0xfe && head[1] === 0xff) return "utf-16be";
  if (!/html|xml/i.test(contentType) && contentType) return null;
  const start = head.subarray(0, 2048).toString("latin1");
  return /<meta[^>]+charset\s*=\s*["']?([\w.:-]+)/i.exec(start)?.[1] ?? null;
}

export function decodeBytes(bytes: Buffer, contentType = ""): string {
  const label = charsetOf(contentType, bytes) ?? "utf-8";
  let decoder: TextDecoder;
  try { decoder = new TextDecoder(label, { fatal: false }); } catch { decoder = new TextDecoder("utf-8", { fatal: false }); }
  return decoder.decode(bytes).replace(/\u0000/g, "");
}

/** A page, a feed or a service's answer is read up to this many bytes. */
export const PAGE_BYTES = 10_000_000;
/** The answer of a service the user connected, which may hold a picture, a sound or a long list. */
export const ANSWER_BYTES = 100_000_000;

/**
 * The first `max` bytes of an answer, counted once decompressed, whatever its headers announce: past them the download
 * stops and its connection is closed. A reader that refuses a larger file asks for one byte more than its limit.
 */
export async function firstBytes(res: Response, max = PAGE_BYTES): Promise<Buffer> {
  const reader = res.body?.getReader(), parts: Uint8Array[] = [];
  for (let size = 0; reader && size < max;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(parts);
    parts.push(value.subarray(0, max - size));
    size += value.byteLength;
  }
  await reader?.cancel().catch(() => {});
  return Buffer.concat(parts);
}
/** res.text() and res.json(), read up to `max` bytes; a JSON answer that is longer is not complete, so it is refused. */
export const firstText = async (res: Response, max = PAGE_BYTES): Promise<string> => new TextDecoder().decode(await firstBytes(res, max));
export const firstJson = async (res: Response, max = PAGE_BYTES): Promise<unknown> => JSON.parse(await firstText(res, max));

/**
 * The same answer for a reader that is not ours (the MCP client): past `max` bytes it breaks off with an error and its
 * connection is closed. A stream of events may last for hours: what is counted there is the event under way.
 */
export function boundedAnswer(res: Response, max = ANSWER_BYTES): Response {
  if (!res.body) return res;
  const events = /^\s*text\/event-stream\b/i.test(res.headers.get("content-type") ?? "");
  let size = 0, tail: Uint8Array = new Uint8Array(0);
  const body = res.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(part, out) {
      size += part.byteLength;
      if (events) { // an empty line ends an event; it may be cut between two parts
        const seen = Buffer.concat([tail, part]), end = Math.max(seen.lastIndexOf("\n\n"), seen.lastIndexOf("\n\r\n"), seen.lastIndexOf("\r\r"));
        if (end >= 0) size = seen.length - end;
        tail = seen.subarray(-2);
      }
      if (size > max) throw new Error("The answer is too long.");
      out.enqueue(part);
    },
  }));
  return Object.defineProperty(new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers }), "url", { value: res.url });
}

/** A page as text, in its own encoding; `cut` when it goes on past PAGE_BYTES. */
export async function decodedPage(res: Response): Promise<{ text: string; cut: boolean }> {
  const bytes = await firstBytes(res, PAGE_BYTES + 1);
  return { text: decodeBytes(bytes.subarray(0, PAGE_BYTES), res.headers.get("content-type") ?? ""), cut: bytes.length > PAGE_BYTES };
}
