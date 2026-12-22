import type { Key } from "../i18n";

/**
 * « Ce que reçoit ce bot »: a bot's instructions are shown as they are, but their headings are written for the model, in
 * English (server/src/agent/prompt.ts and the blocks it gathers). Each is shown here with a title in the reader's
 * language; a heading the owner wrote stays as it is. Checked against the server's headings by
 * server/test/prompt-part-titles.test.ts.
 */
type Part = { key: Key } & (
  | { is: string }
  /** The heading holds a name: after `from` (after the last `then`, when given), up to `to`, which ends the heading — unless `more` says that something else follows. */
  | { from: string; to: string; then?: string; more?: true }
  /** Known by its beginning: the rest is said to the model only. */
  | { begins: string });

const PARTS: Part[] = [
  { is: "Who the bot is", key: "memx.partIntro" },
  { is: "For this message", key: "memx.partTurn" },
  { from: "Standing instructions from ", to: " (they come first)", key: "memx.part.standing" },
  { from: "Standing instructions ", then: " gave ", to: ", the bot you work for (they apply to your work too)", key: "memx.part.parent" },
  { is: "How to talk", key: "memx.part.talk" },
  { is: "Who you are talking to", key: "memx.part.outsider" },
  { is: "Brand kit (written by the owner)", key: "brand.title" },
  { from: "Brand kit — ", to: " (written by the owner)", key: "brand.title" },
  { begins: "Validated facts (", key: "facts.title" },
  { from: "Instructions from ", to: " for every bot", key: "memx.part.everyBot" },
  { from: "Your shared role: ", to: "", key: "care.role.title" },
  { from: "Who you are: ", to: "", key: "memx.part.identity" },
  { is: "How you work", key: "memx.part.work" },
  { is: "How you write", key: "memx.part.write" },
  { begins: "About the user (shared profile", key: "memx.part.about" },
  { from: "Rules from ", to: " (their own words — always follow them", more: true, key: "memx.part.rules" },
  { is: "Automatic review", key: "memx.part.review" },
  { from: "How ", to: " writes", key: "memx.part.style" },
  { is: "Your skills", key: "memx.part.skills" },
  { is: "Skills shared by your teammates", key: "memx.part.sharedSkills" },
  { is: "Task guides", key: "memx.part.guides" },
  { begins: "Your API connectors (", key: "memx.part.api" },
  { from: "Project instructions — ", to: "", key: "sections.instructions" },
  { from: "Team memory — ", to: " (written by people of this ", more: true, key: "board.tab.team" },
  { from: "Team brief — ", to: " (the team's goals", more: true, key: "brief.title" },
  { is: "Method", key: "memx.part.method" },
  { begins: "Last rules (", key: "memx.part.last" },
  { is: "Right now", key: "memx.part.now" },
  { begins: "Short replies (", key: "short.title" },
  { is: "Your routines", key: "memx.part.routines" },
  { is: "Lessons from your own past work", key: "memx.part.lessons" },
  { is: "Where you left off", key: "memx.part.left" },
  { is: "What you remember", key: "memx.part.remember" },
];

/** The server cuts a long heading and ends it with « … »: this much of `to` must be there to know it. */
const KNOWN = 6;
/** The name a heading holds, or null when it is another heading: « How Léa writes » is the server's, « How Léa writes e-mails » the owner's. */
function nameIn(title: string, p: Extract<Part, { from: string }>): string | null {
  if (!title.startsWith(p.from)) return null;
  let end = p.more ? title.indexOf(p.to, p.from.length) : title.endsWith(p.to) ? title.length - p.to.length : -1;
  if (end < 0 && title.endsWith("…")) {
    const cut = title.slice(0, -1);
    for (let n = p.to.length; n >= KNOWN && end < 0; n--) if (cut.endsWith(p.to.slice(0, n))) end = cut.length - n;
  }
  if (end < p.from.length) return null;
  const name = title.slice(p.from.length, end);
  if (!p.then) return name;
  const at = name.lastIndexOf(p.then);
  return at < 0 ? null : name.slice(at + p.then.length);
}

/** The title of a part of the instructions, for the person who reads them. */
export function promptPartTitle(title: string, t: (key: Key, vars?: Record<string, string | number>) => string): string {
  for (const p of PARTS) {
    if ("is" in p ? title === p.is : "begins" in p && title.startsWith(p.begins)) return t(p.key);
    if (!("from" in p)) continue;
    const name = nameIn(title, p);
    if (name !== null) return p.key.startsWith("memx.") ? t(p.key, { name }) : `${t(p.key)} — ${name}`; // a title taken from its own screen has no place for the name
  }
  return title;
}
