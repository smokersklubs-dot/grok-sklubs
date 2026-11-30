import { listJournal, type JournalFilter } from "./journal.js";
import { bots } from "./store.js";
import type { JournalEntry } from "./shared.js";

/**
 * « Demander au journal » (sweep reports: next to « Pourquoi ? »): a free question about the activity journal, answered
 * FROM its entries only — read-only, nothing is changed, no model is asked and no tool runs. The question's words pick the
 * entries: a period (« aujourd'hui », « hier », « cette semaine », « ce mois-ci » — today, yesterday, this week, this
 * month; else the last 30 days), a bot named in it, a kind of decision (« refusé », « approuvé », « sans demander »), a kind
 * of action (« e-mail », « paiement », « supprimé », « publié », « fichier », « navigateur »…) and any other word found in
 * an entry's action, tool, quote or reason. The answer gives the counts and cites the matching entries by number
 * (#123), newest first, at most 12: each one is a line of the journal the owner can open. Our own code.
 */
export const ASK_MAX_CITED = 12;
const DAY = 86_400_000;
export interface JournalAnswer {
  question: string; from: number; to: number; period: "today" | "yesterday" | "week" | "month" | "default";
  bot: string | null; decision: string | null; kinds: string[]; words: string[];
  matched: number; byDecision: Record<string, number>; cited: JournalEntry[];
}

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const KINDS: { kind: string; words: RegExp; tool: RegExp }[] = [
  { kind: "mail", words: /\b(e-?mails?|mails?|courriels?|messages? envoyes?)\b/, tool: /mail|email|smtp|gmail|outlook/ },
  { kind: "pay", words: /\b(paie(ment)?s?|paye|achats?|payments?|paid|buy|bought)\b/, tool: /pay|checkout|purchase|stripe|charge/ },
  { kind: "delete", words: /\b(supprim\w*|effac\w*|delet\w*|remov\w*)\b/, tool: /delete|remove|trash|erase/ },
  { kind: "post", words: /\b(publi\w*|post\w*|slack|telegram|discord)\b/, tool: /post|publish|slack|telegram|discord|tweet/ },
  { kind: "file", words: /\b(fichiers?|files?|documents?)\b/, tool: /file|drive|docs?_|upload/ },
  { kind: "browser", words: /\b(navigateur|site|web|browser|page)\b/, tool: /browser|web|page|fetch/ },
  { kind: "calendar", words: /\b(agenda|calendrier|rendez-vous|calendar|meeting|reunion)\b/, tool: /calendar|event|meet/ },
];
const DECISION_WORDS: [RegExp, string][] = [
  [/\b(refus\w*|bloqu\w*|denied|refused|blocked)\b/, "denied"],
  [/\b(approuv\w*|valid\w*|approved|accepted)\b/, "approval"],
  [/\b(sans demander|without asking|tout seul|on its own)\b/, "words"],
];
const STOP = new Set("a au aux avec ce ces cette de des du en est et il ils je la le les leur lui ma mes mon ne ni nos notre on ou par pas pour qu que qui quoi quand quel quelle quels quelles sa se ses son sur ta tes ton tu un une vos votre y combien comment pourquoi est-ce fait fais a-t-il ont the a an and are did do does for from has have how i in is it its me my of on or that the this to was what when which who why with you your today yesterday week month aujourd hui hier semaine mois ci dernier derniere derniers bot bots journal".split(" "));

export function askJournal(userId: string, raw: unknown, at = Date.now()): JournalAnswer {
  const question = String(raw ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  const s = fold(question);
  const start = new Date(at); start.setHours(0, 0, 0, 0);
  let period: JournalAnswer["period"] = "default", from = at - 30 * DAY, to = at;
  if (/\b(aujourd'?hui|today|ce matin|this morning)\b/.test(s)) { period = "today"; from = start.getTime(); }
  else if (/\b(hier|yesterday)\b/.test(s)) { period = "yesterday"; from = start.getTime() - DAY; to = start.getTime(); }
  else if (/\b(cette semaine|this week|7 jours|7 days|semaine)\b/.test(s)) { period = "week"; from = at - 7 * DAY; }
  else if (/\b(ce mois|this month|30 jours|30 days|mois|month)\b/.test(s)) { period = "month"; from = at - 30 * DAY; }
  const mine = bots.list(userId, true).filter((b) => b.kind === "agent");
  const bot = mine.find((b) => new RegExp(`(^|[^\\p{L}\\p{N}])${fold(b.name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}\\p{N}])`, "u").test(s)) ?? null;
  const decision = DECISION_WORDS.find(([r]) => r.test(s))?.[1] ?? null;
  const kinds = KINDS.filter((k) => k.words.test(s));
  const botWords = new Set(bot ? fold(bot.name).split(/\s+/) : []);
  const words = [...new Set(s.split(/[^\p{L}\p{N}_-]+/u).filter((w) => w.length >= 3 && !STOP.has(w) && !botWords.has(w) && !kinds.some((k) => k.words.test(w)) && !DECISION_WORDS.some(([r]) => r.test(w)) && !/^\d+$/.test(w)))].slice(0, 6);
  const f: JournalFilter = { from, to, ...(bot ? { botId: bot.id } : {}), ...(decision && decision !== "words" ? { decision } : {}), limit: 5000 };
  const candidates = listJournal(userId, f).filter((e) => {
    if (decision === "words" && e.decision !== "words" && e.decision !== "reviewer" && e.decision !== "free") return false;
    const tool = fold(`${e.tool} ${e.label}`);
    return !kinds.length || kinds.some((k) => k.tool.test(tool) || k.words.test(tool));
  });
  // Other words narrow the answer only when the journal has them (a verb like « envoyés » is not in an entry's text).
  const textOf = (e: JournalEntry) => fold(`${e.tool} ${e.label} ${e.quote} ${e.reason}`);
  const useful = words.filter((w) => candidates.some((e) => textOf(e).includes(w)));
  const all = useful.length ? candidates.filter((e) => useful.some((w) => textOf(e).includes(w))) : candidates;
  all.sort((x, y) => y.at - x.at || y.id - x.id);
  const byDecision: Record<string, number> = {};
  for (const e of all) byDecision[e.decision] = (byDecision[e.decision] ?? 0) + 1;
  return { question, from, to, period, bot: bot?.name ?? null, decision, kinds: kinds.map((k) => k.kind), words: useful, matched: all.length, byDecision, cited: all.slice(0, ASK_MAX_CITED) };
}
