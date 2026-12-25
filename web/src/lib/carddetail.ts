import type { Key } from "../i18n";

/** Cards whose detail the server writes as « argument: value » lines (agent/loop.ts describeArgs), with the label shown for each argument. */
const LABELS = new Map<string, Map<string, Key>>([
  ["bot_create", new Map<string, Key>([["name", "card.arg.name"], ["role", "card.arg.role"], ["instructions", "card.arg.instructions"], ["model", "card.arg.model"]])],
]);

/** A card's detail with its labels in the reader's language. Each label once, at the start of a line: what follows in a value is the bot's own text (the server sets its lines back). */
export function cardDetail(detail: string, tool: string, t: (key: Key) => string): string {
  const labels = LABELS.get(tool);
  if (!labels) return detail;
  const seen = new Set<string>();
  return detail.split("\n").map((line) => {
    const end = line.indexOf(": "), name = line.slice(0, Math.max(0, end)), key = labels.get(name);
    if (!key || seen.has(name)) return line;
    seen.add(name);
    return t(key) + line.slice(end + 1);
  }).join("\n");
}
