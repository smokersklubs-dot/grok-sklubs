import type { Locale } from "../shared.js";
import type { ToolOutput } from "./tools.js";
import { q } from "../db.js";
import { byLocale, type LocaleTexts } from "../lang/index.js";
import { libraryEntries, readLibrarySkill } from "../skillslibrary.js";
import { findProductionSkill } from "../videoproduction.js";
import { sectionsOf } from "../skillhealth.js";
import { guideIndex, findGuide } from "./guides.js";
import { individualMethods, designReferences, guideKey } from "./workmethods.js";
import { briefs } from "./methodbriefs.js";
import { contextualMethods } from "./methodcues.js";
import { coaching } from "./coaching.js";
import { visibleLesson, type LessonText } from "./lessonvisibility.js";
import { tokenize } from "./recall.js";
import { hasCjk } from "./cjk.js";
import type { Trigger } from "./turn-request.js";

const noise = new Set(tokenize("fais faire mets mettre faut veux voudrais aide peux peut besoin utilise créer crée ajoute donne écris make want need help create use please merci bonjour salut hello hi continue ok suite reprends reprend tout travail travaux travaille petit nouveau autre outil méthode méthodes compétences skill skills Sklubot bot"));
const terms = (s: string) => new Set(tokenize(s.slice(0, 2400)).filter(w => !noise.has(w) && !/^\d+$/.test(w)));
// Unlike guideKey (used for stable ASCII guide IDs), lookup keys preserve scripts such as Chinese,
// Japanese, Arabic and Devanagari. Fold Latin accents only; marks in other scripts can carry meaning.
const methodKey = (s: string) => s.normalize("NFKC").normalize("NFD")
  .replace(/(\p{Script=Latin})\p{M}+/gu, "$1").normalize("NFC").toLowerCase()
  .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
// Greetings are complete utterances here, not stop-word fragments inside a real task. In CJK,
// an innocent bigram of a greeting may occur in a method title; don't allocate procedure tokens for that.
const greetingKeys = new Set(["bonjour", "salut", "hello", "hi", "hola", "hallo", "ciao", "olá", "你好", "您好", "こんにちは", "こんばんは", "مرحبا", "أهلا", "नमस्ते"].map(methodKey));
type Entry = {
  id: string;
  source: "skill" | "guide" | "reference";
  title: LocaleTexts<string>;
  titleKeys: string[];
  keywords: Set<string>;
  names: Set<string>;
  details: Set<string>;
};

let index: Entry[] | undefined;
function methods() {
  if (index) return index;
  const bundled = libraryEntries().map((entry): Entry => ({
    id: entry.id, source: "skill", title: entry.title, titleKeys: Object.values(entry.title).filter(Boolean).map(methodKey), keywords: terms(briefs[entry.id]?.keywords ?? ""),
    names: terms([entry.id, ...Object.values(entry.title)].join(" ")),
    details: terms(entry.summary.fr + " " + entry.summary.en),
  }));
  const guides = [...guideIndex(), ...individualMethods, ...designReferences].map((guide): Entry => ({
    id: guide.id, source: guide.name.startsWith("opendesign/") ? "reference" : "guide",
    title: { fr: guide.name, en: guide.name }, titleKeys: [methodKey(guide.name)], keywords: guide.id === "recherche-synthese"
      ? terms("recherche rechercher cherche chercher vérifier sources research investigate search") : new Set(),
    names: terms(guide.name), details: terms(guide.description),
  }));
  return index = [...bundled, ...guides];
}

/** Query text is used for scoring only. The model sees exclusively shipped content. */
export function rankMethods(query: string, search = false) {
  const words = [...terms(query)].slice(0, 48);
  const key = methodKey(query.slice(0, 2400));
  if (!key || (!search && greetingKeys.has(key))) return [];
  const contextual = contextualMethods(guideKey(query.slice(0, 2400)));
  const matches: { entry: Entry; score: number }[] = [];
  for (const entry of methods()) {
    if (!search && entry.source === "reference") continue;
    const titles = entry.titleKeys;
    const exact = entry.id === key || titles.includes(key);
    // The title of a method explicitly mentioned in a non-Latin request is stronger evidence than
    // a shared generic bigram such as “video”. Keep word boundaries for space-delimited scripts.
    const mentionsTitle = titles.some(title => title.length >= 2 && /[^\p{Script=Latin}\p{N}-]/u.test(title) &&
      (hasCjk(title) ? key.includes(title) : `-${key}-`.includes(`-${title}-`)));
    let score = exact ? 1000 : contextual.has(entry.id) ? 36 : mentionsTitle ? 24 : 0;
    for (const word of words) {
      if (entry.keywords.has(word)) score += 12;
      else if (entry.names.has(word)) score += 5;
      else if (entry.details.has(word)) score += 1;
    }
    if (score >= (search ? 1 : 5)) matches.push({ entry, score });
  }
  return matches.sort((a, b) => b.score - a.score);
}

function methodName(entry: Entry) {
  return entry.source === "skill" ? "sklubot/" + entry.id : entry.id;
}
function tool(entry: Entry) {
  return entry.source === "skill" ? "skill_read" : "guide_read";
}

export function readAppMethod(name: string, locale: Locale, args: Record<string, unknown>): ToolOutput | null {
  if (name === "sklubot") {
    const results = typeof args.query === "string" ? rankMethods(args.query, true).slice(0, 8) : [];
    const lines = results.map(({ entry }) => tool(entry) + " · " + methodName(entry) + " · " + byLocale(locale, entry.title));
    return { content: lines.join("\n") || "Search Sklubot methods with a specific query.", summary: "Sklubot" };
  }
  const key = name.replace(/^sklubot\//, "");
  if (!key || key.length > 200 || /[\\/]/.test(key)) return null;
  const normalized = methodKey(key);
  if (!normalized) return null;
  const entries = libraryEntries();
  const matches = entries.filter(e => Object.values(e.title).some(title => title && methodKey(title) === normalized));
  // The stable ID or an explicit production alias identifies a skill even if localized titles collide.
  const id = findProductionSkill(key) ?? entries.find(e => e.id === key)?.id ?? (matches.length === 1 ? matches[0].id : undefined);
  if (!id) return null;
  const skill = readLibrarySkill(id, locale);
  if (!skill) return null;
  if (args.file !== undefined) {
    const file = skill.files.find(f => f.path === args.file);
    return file ? { content: file.content, summary: file.path } : { content: "Unknown Sklubot file.", isError: true };
  }
  if (args.section !== undefined) {
    const sections = sectionsOf(skill.body);
    const key = String(args.section).trim();
    const part = /^\d+$/.test(key) ? sections[Number(key) - 1] : sections.find(s => guideKey(s.title) === guideKey(key));
    return part ? { content: part.text, summary: part.title } : { content: "Unknown Sklubot section.", isError: true };
  }
  const files = skill.files.map(f => "- " + f.path);
  return { summary: skill.title, content: [skill.body, ...files].join("\n") };
}

function excerpt(entry: Entry, locale: Locale) {
  const brief = briefs[entry.id];
  if (brief) return byLocale(locale, brief);
  if (entry.id === "recherche-synthese") return byLocale(locale, {
    fr: "Cherche les sources primaires datées, confronte les résultats et relie chaque affirmation à sa preuve. Distingue faits, inférences et points ouverts.",
    en: "Find dated primary sources, compare results and trace claims to evidence. Separate facts, inferences and open questions.",
  });
  const body = entry.source === "skill" ? readLibrarySkill(entry.id, locale)?.body : findGuide(entry.id)?.body;
  const lines = (body ?? "").split("\n").map(line => line.trim()).filter(line =>
    line.length > 30 && !/^[#>\x60|]|^https?:/.test(line));
  const steps = lines.filter(line => /^\d+[.)] |^[-*] /.test(line));
  const text = (steps.length ? steps : lines).slice(0, 3).join(" ").replace(/https?:\/\/\S+/g, "");
  if (text.length <= 340) return text;
  const head = text.slice(0, 340);
  const stop = head.lastIndexOf(". ");
  return stop >= 60 ? head.slice(0, stop + 1) : byLocale(locale, entry.title);
}

// Adapt the checks for this account from goal outcomes. Never repeat private objectives,
// model-written conclusions or user data to another bot, even within the same team.
function pastChecks(owner: string, botId: string, query: string, locale: Locale) {
  const words = terms(query);
  if (words.size < 2 || !q.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='work_lessons'")) return "";
  const history = q.all<LessonText & { outcome: string }>(
    "SELECT objective, outcome, summary, next_steps, reason, lesson, proof FROM work_lessons WHERE user_id = ? AND bot_id = ? AND status != 'rejected' ORDER BY at DESC, id DESC LIMIT 60", owner, botId);
  const visible = visibleLesson(botId);
  let failed = 0, succeeded = 0;
  for (const item of history) {
    if (!visible(item)) continue;
    const common = [...terms(item.objective)].filter(w => words.has(w));
    if (common.length < 2) continue;
    if (item.outcome === "success") succeeded++;
    else failed++;
    if (failed + succeeded === 5) break;
  }
  if (failed >= 2 && failed >= succeeded) return byLocale(locale, {
    fr: "Des objectifs similaires ont bloqué. Vérifie le prérequis sur un exemple minimal, préserve le dernier résultat valide et change d’approche si l’échec se répète.",
    en: "Similar goals stalled. Check prerequisites on one small case, preserve the last valid result and change approach on repeated failure.",
  });
  if (succeeded >= 2) return byLocale(locale, {
    fr: "Pour ce travail récurrent, compare les entrées à la version précédente disponible et contrôle les écarts avant livraison.",
    en: "For this recurring task compare inputs with the previous version if available and check differences before delivery.",
  });
  return "";
}

export function appMethodBrief(query: string, locale: Locale, owner?: string, botId?: string) {
  const matches = rankMethods(query);
  const top = matches[0];
  if (!top) return "";
  const selected = matches.filter(m => m.score >= top.score * 0.6).slice(0, 2);
  const lines = selected.map(({ entry }) => tool(entry) + " " + methodName(entry) + " — " + excerpt(entry, locale));
  const rule = byLocale(locale, {
    fr: "Méthodes Sklubot. Adapte les étapes à la demande et aux accès accordés. Vérifie le résultat et signale tout blocage.",
    en: "Sklubot methods. Adapt steps to the request and existing permissions. Verify the result and report blockers.",
  });
  return [rule, ...lines, owner && botId && coaching(botId).version === 2 ? pastChecks(owner, botId, query, locale) : ""].filter(Boolean).join("\n");
}

export function methodForTurn(trigger: Trigger | undefined, user: { id: string; locale: Locale }, botId?: string) {
  if (!trigger || trigger.kind === "resume") return "";
  if (trigger.kind === "user") {
    if (trigger.skill) return "";
    return appMethodBrief(trigger.text, user.locale, trigger.api || trigger.member ? undefined : user.id, botId);
  }
  if (trigger.tainted || (trigger.kind !== "routine" && trigger.report)) return "";
  return appMethodBrief(trigger.text, user.locale);
}
