/**
 * What a waiting card is about, in one line — for the « Décisions » list (audit visuel réel 29/12/2026 : 19 rows
 * all said « Une carte t'attend », because their cards carry no title). The title functions (inboxTitle) stay the
 * headline ; this is the line under it, taken from the card's own words, in the order a reader wants them :
 * why the bot asks, the reason it gives, the first line of the detail, a mail's snippet. Nothing is invented :
 * a card with none of these gets no summary, and the summary never repeats the title.
 */
const clean = (s: string): string => s.replace(/\s+/g, " ").trim();

const MAX = 140;

export function inboxSummary(card: Record<string, unknown>): string {
  const str = (k: string): string => (typeof card[k] === "string" ? clean(card[k] as string) : "");
  const title = str("title") || str("question") || str("objective") || str("name");
  const rawDetail = typeof card.detail === "string" ? card.detail : "";
  const detailFirstLine = rawDetail.split("\n").map(clean).filter(Boolean)[0] ?? "";
  for (const candidate of [str("why"), str("reason"), detailFirstLine, str("snippet"), str("quote")]) {
    if (!candidate || candidate === title) continue;
    return candidate.length > MAX ? `${candidate.slice(0, MAX - 1).trimEnd()}…` : candidate;
  }
  return "";
}
