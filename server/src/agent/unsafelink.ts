/**
 * S2 (sweep of agent-browser / chrome-devtools-mcp): a link whose address is `javascript:` (it runs code in the page),
 * `data:` (raw content, a classic phishing and script carrier) or `vbscript:` is never clicked by the bot in its own
 * browser — neither by reference (element_click, checked by the browser helper right before the click, see
 * screen-elements.ts UNSAFE_LINK) nor at a point (screen_click: the link under the point, read by computer.ts
 * targetScript when the click is bound, bind.ts). Browsers strip spaces and control characters around the scheme before
 * using it (https://url.spec.whatwg.org/#url-parsing: leading/trailing C0 control or space, ASCII tab or newline), so the
 * check strips them too.
 */
import type { ToolOutput } from "./tools.js";

export const UNSAFE_SCHEMES = ["javascript", "data", "vbscript"] as const;

/** The unsafe scheme of a link address, or "" (an ordinary link, or none). */
export function unsafeScheme(href: unknown): string {
  const h = String(href ?? "").replace(/[\u0000- ]/g, "").toLowerCase();
  const i = h.indexOf(":");
  if (i <= 0) return "";
  const s = h.slice(0, i);
  return (UNSAFE_SCHEMES as readonly string[]).includes(s) ? s : "";
}

/** The refusal, in words for the model. */
export const unsafeLinkWords = (scheme: string) =>
  `That link is a “${scheme}:” address: it ${scheme === "data" ? "opens raw content made by the page" : "runs code inside the page"} instead of opening a web page. I never click such links (javascript:, data: and vbscript: addresses). Nothing was clicked, and trying again will not help: tell the user what you wanted to open, or find a normal link.`;

/** screen_click: refused when the bound target (bind.ts seen_target, read just before) is such a link. */
export function unsafeClick(input: Record<string, unknown>): ToolOutput | null {
  const t = input.seen_target as { unsafeLink?: unknown } | null | undefined;
  const s = t && typeof t === "object" ? unsafeScheme(`${String(t.unsafeLink ?? "")}:`) : "";
  return s ? { content: unsafeLinkWords(s), isError: true, summary: "unsafe link refused" } : null;
}
