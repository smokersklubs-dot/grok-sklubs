import type { Trigger, Turn } from "./loop.js";
import { publicLinksIn } from "./links.js";
import { pageAddress } from "../researchevidence.js";
import { screen } from "../pastedsecrets.js";
import { rows } from "../store.js";
import { tr } from "../i18n.js";

// Only an explicit first-party reading request can start a check. No URLs
// extracted from model output, previously visited sites or untrusted pages.
export function requestedPages(trigger: Trigger): string[] {
  if (trigger.kind !== "user" || trigger.channel || trigger.api || trigger.goal || trigger.member ||
      trigger.continuation || trigger.voice || trigger.skill || trigger.attachments?.length) return [];
  const text = trigger.text.trim();
  if (text.length > 2000 || !/^(?:compare|lis|résume|analyse|read|summarize|analyze)(?:\s+(?:(?:ces|cette|ce|les|le|la|the|these|this|deux|trois|two|three|[123])\s+){0,2}(?:pages?|liens?|sites?|sources?|links?|urls?|websites?))?\s*:?\s+https:\/\//iu.test(text) ||
      /[\x00-\x08<>@\\]|(?:\b(?:ne|pas|sans|jamais|no|not|never|without|avoid|except|unless|sauf|if|si)\b)|n[’']/iu.test(text)) return [];
  const links = publicLinksIn(text, 4);
  if (!links.length || links.length > 3 || (text.match(/https?:\/\//gi) ?? []).length !== links.length ||
      links.some(url => !pageAddress(url) || url.length > 400) || screen(text, "fr").secrets.length) return [];
  return links;
}

type Check = { targets: string[]; read: Set<string> };
const checks = new WeakMap<object, Check>();

export function trackPages(turn: object, urls: string[]) {
  if (urls.length) checks.set(turn, { targets: urls, read: new Set() });
}

// Only the built-in tools know the actual address and visible text. A reported
// title, a link in the answer, or a second visit to another path is not a read.
export function recordPage(turn: unknown, url: string, text: string) {
  if (!turn || typeof turn !== "object" || !text.trim()) return;
  const check = checks.get(turn);
  if (!check) return;
  try {
    const actual = new URL(url);
    actual.hash = "";
    if (check.targets.includes(actual.href)) check.read.add(actual.href);
  } catch { /* browser error or local document */ }
}

export function alreadyRead(turn: object, url: unknown) {
  if (typeof url !== "string") return false;
  try { return checks.get(turn)?.read.has(new URL(url).href) ?? false; }
  catch { return false; }
}

export function remainingPages(turn: object) {
  const check = checks.get(turn);
  return check?.targets.filter(url => !check.read.has(url)) ?? [];
}

export function readInstructions(turn: object): string {
  const todo = remainingPages(turn);
  return todo.length ? "\n[Read only the following remaining public pages sequentially with browser_open then page_read on each before switching. An open tab is not a read. Use only actual tool calls, never XML in the reply. Cite each page actually read. State any access problem and do not invent results. " + JSON.stringify(todo) + "]" : "";
}

export function checkReadReport(turn: Turn) {
  const missing = remainingPages(turn);
  if (!missing.length || turn.missingReport || turn.waitsUser || turn.signal.aborted || turn.loopStop) return;
  const check = checks.get(turn)!;
  turn.missingReport = true;
  turn.lastText = "";
  const positions = missing.map(url => check.targets.indexOf(url) + 1).join(", ");
  rows.append(turn.bot, {kind:"notice", tone:"warn", text: tr(turn.user.locale,
    "I could not confirm reading every page. Check these links in your message before relying on the result: {pages}.",
    { pages: positions })}, turn.thread);
}
