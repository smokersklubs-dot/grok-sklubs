import type { Trigger } from "./loop.js";
import { pageAddress } from "../researchevidence.js";
import { screen } from "../pastedsecrets.js";

/**
 * Bounded autonomous reading from ONE source page the owner named ("Explore https://… and find …").
 *
 * - Only the owner's own direct request starts it (no member, API, channel, goal, voice, skill, attachment or continuation).
 * - The links come from the real document of the source page (pagelinks.ts), never from the model, the page text or an
 *   earlier visit. A link is admissible only on the same HTTPS origin, as a plain public page address: no query string,
 *   fragment, port or credentials, no file download, no login / account / payment / action wording.
 * - It must share a word with what the owner asked; with no such link nothing is followed. At most MAX_FOLLOWED links,
 *   so three pages with the source, and the followed pages are never searched for more links (no recursion).
 * - Nothing here grants a right or opens a page: it only chooses which real links the existing browser tools are asked to read.
 */
export const MAX_FOLLOWED = 2;

export function discoveryRequest(trigger: Trigger): { source: string; goal: string } | null {
  if (trigger.kind !== "user" || trigger.channel || trigger.api || trigger.goal || trigger.member ||
      trigger.continuation || trigger.voice || trigger.skill || trigger.attachments?.length) return null;
  const text = trigger.text.trim();
  if (text.length > 600 || /[\x00-\x08<>@\\]/.test(text) ||
      /(?:\b(?:ne|pas|sans|jamais|no|not|never|without|avoid|except|unless|sauf|if|si)\b)|n[’']/iu.test(text) ||
      (text.match(/https?:\/\//gi) ?? []).length !== 1) return null;
  const m = /^(?:explore|explorer|parcours|parcourir|browse)(?:\s+(?:la\s+page|le\s+site|cette\s+page|ce\s+site|la\s+source|the\s+page|the\s+site|this\s+page|this\s+site|the\s+source))?\s*:?\s+(https:\/\/\S+)([^\n]*)$/iu.exec(text);
  if (!m) return null;
  const raw = m[1].replace(/[.,;:!?…»)\]]+$/u, "");
  const source = raw.length <= 400 ? pageAddress(raw) : null;
  const goal = m[2].trim();
  if (!source || !safePath(new URL(source)) || goal.length > 300 || screen(text, "fr").secrets.length) return null;
  return { source, goal };
}

const STOP = new Set(["trouve", "trouver", "cherche", "chercher", "find", "search", "list", "liste", "lister", "pages", "page", "site", "avec", "dans", "pour", "sont", "quel", "quels", "quelle", "quelles", "what", "which", "that", "this", "from", "with", "about", "explore", "puis", "then", "and", "les", "des", "une", "aussi", "also"]);
const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const stem = (t: string) => (t.length > 6 ? t.slice(0, 6) : t.slice(0, Math.max(4, t.length - 1)));
export function goalWords(goal: string): string[] {
  return [...new Set(norm(goal).split(/[^a-z0-9]+/).filter(w => w.length >= 4 && !STOP.has(w)))].slice(0, 12);
}

// Action, identity, secret and money wording, in the owner's languages: such a link is never followed.
const BLOCKED = /(?:^|[^a-z0-9])(?:log[\s_-]?in|log[\s_-]?out|sign[\s_-]?(?:in|up|out|on)|register|registration|account|auth|oauth|sso|password|passwd|reset|token|session|checkout|cart|basket|payment|billing|admin|download|upload|delete|remove|unsubscribe|subscribe|submit|callback|webhook|api|dashboard|settings|profile|order|buy|purchase|connexion|connecter|deconnexion|inscription|compte|mot[\s_-]?de[\s_-]?passe|panier|paiement|commande|acheter|telecharger|supprimer|abonner|desabonner|envoyer|identifiant)(?:$|[^a-z0-9])/;
const FILE = /\.(?!html?$)[a-z0-9]{1,5}$/i;

export function safePath(u: URL): boolean {
  let path: string;
  try { path = decodeURIComponent(u.pathname); } catch { return false; }
  if (u.protocol !== "https:" || u.port || u.username || u.password || u.search || path.length > 200 ||
      /[%\\?#@;\x00-\x1f]|\/[a-zA-Z0-9_-]{32,}(?:\/|$)/.test(path) ||
      FILE.test(path.replace(/(?<!\/)\/+$/, "").split("/").pop() ?? "")) return false;
  return !BLOCKED.test(norm(path)) && !screen(u.href, "fr").secrets.length;
}

/** The real links of the source page (pagelinks.ts) that may be read next, best match first. Never invents an address. */
export function selectLinks(raw: unknown, source: string, goal: string): string[] {
  const words = goalWords(goal);
  if (!words.length || !Array.isArray(raw)) return [];
  let origin: string, own: string;
  try { const s = new URL(source); origin = s.origin; own = s.href; } catch { return []; }
  const seen = new Set([own]);
  const scored: { url: string; score: number }[] = [];
  raw.slice(0, 300).forEach((item: unknown) => {
    const { href, text } = (item ?? {}) as { href?: unknown; text?: unknown };
    if (typeof href !== "string" || href.length > 400) return;
    let u: URL;
    try { u = new URL(href); } catch { return; }
    if (u.origin !== origin || !safePath(u)) return;
    u.hash = "";
    const url = pageAddress(u.href);
    if (!url || seen.has(url)) return;
    const label = typeof text === "string" ? text.slice(0, 120) : "";
    let path = u.pathname;
    try { path = decodeURIComponent(path); } catch { return; }
    const hay = norm(`${label} ${path.replace(/[/_.-]+/g, " ")}`);
    if (BLOCKED.test(norm(label)) || BLOCKED.test(norm(path.replace(/[/_.]+/g, " ")))) return;
    const score = words.filter(w => hay.includes(stem(w))).length;
    if (!score) return;
    seen.add(url);
    scored.push({ url, score });
  });
  // Do not fill spare slots with a weak match on the shared parent directory.
  const best = Math.max(0, ...scored.map(s => s.score));
  return scored.filter(s => s.score === best).slice(0, MAX_FOLLOWED).map(s => s.url);
}
