import type { Claim, FactCategory } from "./facttypes.js";
import { dropComments, dropTags, replaceBlocks, replaceTo, upToLast } from "./htmlscan.js";

/**
 * « Contrôle des allégations » — made WITHOUT a model, so it runs offline, the same way every time, and is testable.
 * The idea comes from the owner's earlier studio (claims checked against a base of « faits validés » that only the owner
 * fills); this is our own code for Sklubot.
 *
 *  1. extractClaims: the commercial claims of a text — figures (percentages, ratings, counts of clients or sales,
 *     « 3 fois plus »), certifications and labels, client references (« ils nous font confiance », « utilisé par »),
 *     awards, guarantees, superlatives (« n°1 », « le meilleur », « leader »), origin (« fabriqué en »), environmental
 *     claims (« recyclable », « neutre en carbone ») and history (« depuis 1998 »). French and English first, with the
 *     common words of the other languages of the app. Each claim is the clause around its cue (the whole sentence for a
 *     list of client names).
 *  2. supportedBy: a claim is backed by a validated fact when the fact holds every anchor of the claim (its numbers, its
 *     acronyms such as ISO or FSC, the proper names such as a client's) AND is about a compatible kind AND shares enough
 *     of its words. Anything else is « non validé »: flagged, never removed.
 *  3. looksMarketing: whether a text reads as marketing or sales content (calls to action, « notre produit », hashtags,
 *     offers, product-page words, the brand's own name), so a figure in an ordinary answer is not flagged.
 *
 * An optional model pass (deepClaims) only ADDS claims the patterns missed; it is given an `ask` function by the caller
 * (the account's side model, agent/sidemodel.ts) and is never used in tests with a live model.
 */

const CODE = /```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)/g;

/** Lower case, without accents, typographic apostrophes and spaces made plain. */
export function norm(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[’‘`´]/g, "'").replace(/[  ]/g, " ").toLowerCase();
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", laquo: "«", raquo: "»", eacute: "é", egrave: "è", agrave: "à", ccedil: "ç", deg: "°", hellip: "…", mdash: "—", ndash: "–", euro: "€" };
const BLOCK = /<\/?(p|div|section|article|header|footer|main|aside|nav|li|ul|ol|h[1-6]|br|tr|td|th|table|blockquote|figcaption|figure|button|a|span|strong|em|b|i|label|option)\b[^>]*>/gi;

/** The visible words of an HTML document (scripts, styles and comments dropped; blocks become line breaks). */
export function htmlText(html: string): string {
  const shown = replaceBlocks(dropComments(html), /<(script|style|noscript|template|svg)\b/, " ", { loose: true });
  return dropTags(replaceTo(shown, ">", BLOCK, (m) => (/^<\/?(span|strong|em|b|i|a)\b/i.test(m) ? " " : "\n")))
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e: string) => e[0] === "#" ? String.fromCodePoint(parseInt(e[1] === "x" || e[1] === "X" ? e.slice(2) : e.slice(1), e[1] === "x" || e[1] === "X" ? 16 : 10) || 32) : ENTITIES[e.toLowerCase()] ?? m)
    .replace(/[ \t]+/g, " ");
}

const looksHtml = (s: string) => /<(html|body|div|p|h[1-6]|section|span|ul|li|a|main|header)\b[^>]*>/i.test(upToLast(s, ">"));

/** Plain text to check: HTML made visible, code blocks dropped. */
export function plainText(s: string): string {
  const t = looksHtml(s) ? htmlText(s) : s;
  return t.replace(CODE, "\n");
}

// ── 1. The cues, per kind (on norm()-ed text) ────────────────────────────────────────────────────────────────────
const W = "(?![\\p{L}\\p{N}])"; // end of word (Unicode)
const B = "(?<![\\p{L}\\p{N}])"; // start of word
/** Not after another number of the same row (« 1 2 3 clients »): that one is tried first, and reaches as far. */
const FIRST = `(?<!${B}\\d+[ .,]+)`;
const rx = (src: string) => new RegExp(src.replace(/\\b\(/g, `${B}(`).replace(/\)\\b/g, `)${W}`), "iu");

const UNITS = "clients?|customers?|utilisateurs?|utilisatrices?|users?|membres?|members?|abonnes?|subscribers?|followers?|ventes?|sales|vendus?|sold|commandes?|orders|avis|reviews?|etoiles?|stars?|pays|countries|magasins?|stores?|boutiques?|points de vente|employes?|salaries?|collaborateurs?|employees|experts?|partenaires?|partners|projets?|projects|entreprises?|companies|marques?|brands|produits?|products|references?|installations?|livraisons?|deliveries|telechargements?|downloads|kunden|clientes|millions?|milliards?|billions?|k|m";

export const CUES: Record<Exclude<FactCategory, "other">, RegExp[]> = {
  certification: [
    rx("\\b(certifi(e|ee|es|ees|cat|cats|cation|cations|ed|cate|cates|cado|cada|cados|cato|cata)?|zertifiziert|zertifizierte|zertifikat)\\b"),
    rx("\\b(iso|ifs|brc|fsc|pefc|gots|oeko-?tex|ecocert|demeter|qualiopi|haccp|gmp|fda|rge|b ?corp|label rouge|nf|ce|ab)\\b"),
    rx("\\b(labellise|labellisee|labellises|labelise|labelisee|label (bio|vert|qualite|eco|ecologique|europeen)|ecolabel|homologue|homologuee|homologues|accredite|accreditee|accredited|conforme (a|aux) (la )?norme|norme (iso|nf|en|ce))\\b"),
    rx("\\b(bio|biologique|biologiques|organic|organique|vegan|vegane|halal|casher|kosher|gluten[- ]free|sans gluten|cruelty[- ]free|bpa[- ]free|sans bpa|contact alimentaire|food[- ]?(grade|safe|contact))\\b"),
  ],
  figure: [
    /(?<!\d)\d+(?:[.,]\d+)?\s?%/u,
    rx(`\\b(\\+ ?|plus de |more than |over |pres de |nearly |almost |jusqu'a |up to )?${FIRST}\\d[\\d .,]*\\s?(${UNITS})\\b`),
    /\b\d(?:[.,]\d)?\s?\/\s?(?:5|10|20|100)\b/u,
    rx("\\b(\\d+(?:[.,]\\d+)? ?(x|fois|times|mal|veces|volte|vezes) (plus|moins|more|less|faster|cheaper|mas|mehr|piu|mais))\\b"),
    rx("\\b(\\d+(?:[.,]\\d+)? fois)\\b"),
  ],
  reference: [
    rx("\\b(ils nous (font|ont fait) confiance|elles nous font confiance|trusted by|they trust us|nos references|our clients include|clients? (comme|tels? que|such as|like|incluent|include)|utilise(e|s|es)? par|used by|choisi(e|s|es)? par|chosen by|recommande(e|s|es)? par|recommended by|approuve(e|s|es)? par|approved by|endorsed by|partenaire (officiel )?(de|du|des)|official partner|en partenariat avec|in partnership with|vu (a|dans|sur) (la )?(tv|tele|television)|as seen (on|in)|fournisseur (officiel )?(de|du|des)|vertrauen uns|confian en nosotros|si fidano di noi|confiam em nos)\\b"),
  ],
  award: [
    rx("\\b(laureat|laureate|laureats|recompense|recompensee|recompenses|recompensees|award|awards|award[- ]winning|winner|winners|won the|a remporte|remporte le|gagnant|gagnante|medaille|medal|trophee|trophy|elu|elue|elus|elues|voted|prime(e|s|es)? (par|au|a|aux|lors)|premio|premiado|premiata|preisgekront|ausgezeichnet)\\b"),
  ],
  guarantee: [
    rx("\\b(garanti|garantie|garanties|garantis|garanties|guarantee|guaranteed|guarantees|warranty|warranties|satisfait ou rembourse|satisfaits ou rembourses|money[- ]back|rembourse(e|s|es)? (si|en cas)|garantizado|garantizada|garantia|garantito|garantita|garanzia|garantido|garantida|garantiert)\\b"),
    /保证|保修|担保/u,
  ],
  superlative: [
    rx("\\b(n ?° ?1|no\\.? ?1|numero (un|1)|number one|nummer eins|numero uno|#1|leader|leaders|le meilleur|la meilleure|les meilleurs|les meilleures|meilleur du marche|the best|world'?s (best|first|leading|largest)|best[- ](in[- ]class|selling|seller)|unique au monde|seul(e|s|es)? (au monde|en france|en europe|sur le marche)|only one (in|on)|inegale(e|s|es)?|imbattable(s)?|incomparable(s)?|sans equivalent|le plus (grand|rapide|efficace|puissant|fiable|sur|sain|naturel|complet)|la plus (grande|rapide|efficace|puissante|fiable|sure|saine|naturelle|complete)|el mejor|la mejor|der beste|die beste|das beste|il migliore|la migliore|o melhor|a melhor|premier (fabricant|producteur|site|reseau|acteur|distributeur)|first (manufacturer|brand|company) (to|in))\\b"),
    /第一|最好|最佳|领先/u,
  ],
  origin: [
    rx("\\b(fabrique|fabriquee|fabriques|fabriquees|fabrication (francaise|europeenne|artisanale|locale|italienne|allemande|espagnole|portugaise)|made in|manufactured in|produced in|produit(e|s|es)? en (france|europe|italie|allemagne|espagne|portugal|suisse|belgique)|concu(e|s|es)? (et fabrique(e|s|es)? )?en (france|europe)|assemble(e|s|es)? en|origine (france|garantie|controlee)|100 ?% (francais|francaise|local|locale|europeen|europeenne|italien|made in)|hergestellt in|hecho en|fabricado en|fabbricato in|prodotto in|feito em|fabricado no|fabricado em)\\b"),
    /制造|产地/u,
  ],
  environment: [
    rx("\\b(recyclable|recyclables|recycle|recyclee|recycles|recyclees|recycled|compostable|compostables|biodegradable|biodegradables|neutre en carbone|carbon[- ]neutral|net[- ]zero|zero (dechet|waste|emission|plastique|plastic)|eco[- ]?(responsable|responsables|friendly|concu|concue|conception|logique|logiques)|sans plastique|plastic[- ]free|durable(s)? et (ethique|responsable)|sustainable|klimaneutral|nachhaltig|sostenible|sostenibile|sustentavel)\\b"),
  ],
  history: [
    rx("\\b((depuis|since|seit|desde|dal|dall'|fondee? en|founded in|cree(e)? en|est\\.?) (19|20)\\d\\d)\\b"),
    rx("\\b((plus de |over |more than )?\\d{1,3} ?\\+? ?(ans|years|jahre|anos|anni) (d'|de |of )?(experience|existence|expertise|savoir-faire|know-how|erfahrung|experiencia|esperienza))\\b"),
  ],
};

/** Acronyms that are claims only in capitals (« CE » is also « ce », « AB » too): checked on the original text. */
const CAPS_ONLY = new Set(["ce", "ab", "nf", "rge", "gmp", "fda", "ifs", "brc"]);
const KINDS = Object.keys(CUES) as Exclude<FactCategory, "other">[];
const GLOBAL = new Map<RegExp, RegExp>();
const global = (re: RegExp) => { let g = GLOBAL.get(re); if (!g) GLOBAL.set(re, (g = new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`))); g.lastIndex = 0; return g; };

/**
 * Where the cues of kind `k` are in `original` (its norm()-ed form is `n`), first one first. An acronym that is also a
 * short word (« ce », « ab ») counts only when written in capitals in the original.
 */
function cueHits(k: Exclude<FactCategory, "other">, original: string, n: string): number[] {
  const same = n.length === original.length;
  const out = new Set<number>();
  for (const re of CUES[k]) {
    for (const m of n.matchAll(global(re))) {
      const at = m.index ?? 0;
      const word = m[0].trim();
      if (k === "certification" && CAPS_ONLY.has(word)) {
        const caps = same ? original.slice(at, at + m[0].length).trim() === word.toUpperCase() : new RegExp(`(?<![\\p{L}])${word.toUpperCase()}(?![\\p{L}])`, "u").test(original);
        if (!caps) continue;
      }
      out.add(at);
    }
  }
  return [...out].sort((a, b) => a - b);
}
const cueAt = (k: Exclude<FactCategory, "other">, original: string, n: string) => cueHits(k, original, n)[0] ?? -1;

/** The kinds a piece of text speaks of. */
export function kindsOf(original: string): FactCategory[] {
  const n = norm(original);
  return KINDS.filter((k) => cueAt(k, original, n) >= 0);
}

// ── 2. Sentences, clauses, anchors and words ─────────────────────────────────────────────────────────────────────
/** Sentences of a text: line breaks, end punctuation, bullets and separators. */
export function sentences(text: string): string[] {
  return plainText(text)
    .split(/\r?\n+|(?<=[.!?…])\s+(?=[\p{Lu}\p{N}«"“#*-])|\s[·|•]\s|[。！？]/u)
    .map((s) => s.replace(/^[\s>*#\-–—•·]+/, "").replace(/(?<![\s*_])[\s*_]+$/, "").replace(/\*\*|__/g, "").replace(/\s+/g, " ").trim())
    .filter((s) => s.length >= 3);
}

/** The clause of `sentence` around a position (between commas, semicolons, colons, dashes or brackets); the sentence is cut once. */
function clausesOf(sentence: string): (at: number) => string {
  const seps = /[,;:()\[\]—–]|\s-\s|\s(?:et|and|und|y|e|ainsi que|as well as)\s/giu;
  const out: { text: string; end: number }[] = [];
  let start = 0, k = 0;
  for (const m of sentence.matchAll(seps)) {
    const i = m.index ?? 0;
    // A decimal comma (« 4,8/5 », « 10,5 % ») is not a separator.
    if (m[0] === "," && /\d/.test(sentence[i - 1] ?? "") && /\d/.test(sentence[i + 1] ?? "")) continue;
    out.push({ text: sentence.slice(start, i).trim(), end: i });
    start = i + m[0].length;
  }
  out.push({ text: sentence.slice(start).trim(), end: Infinity });
  return (at) => { if (k && out[k - 1].end >= at) k = 0; while (out[k].end < at) k++; return out[k].text; };
}

const STOP = new Set(("le la les l un une des du de d au aux a et ou en dans sur pour par avec sans sous chez ce cet cette ces son sa ses leur leurs notre nos votre vos mon ma mes ton ta tes nous vous ils elles il elle on je tu qui que quoi dont ou est sont etre a ont avoir plus moins tres tout tous toute toutes deja aussi encore ne pas se s y c qu " +
  "the a an and or of in on at to for by with from as is are be been our your their its it we you they this that these those more most very all also not no into than then over up " +
  "el los las del y con por para su sus der die das und mit fur von zu il lo gli di e con per suo sua o os as do da dos das com por sua seu").split(/\s+/));

const words = (s: string) => norm(s).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d/.test(w));
const stem = (w: string) => (w.length > 6 ? w.slice(0, 6) : w);

/** The numbers of a text, written plainly (« 10 000 » → 10000, « 4,8 » → 4.8). */
export function numbersOf(s: string): string[] {
  const t = s.replace(/[  ]/g, " ").replace(/(\d)[ .'](?=\d{3}(?!\d))/g, "$1").replace(/(\d),(\d)/g, "$1.$2");
  return [...t.matchAll(/\d+(?:\.\d+)?/g)].map((m) => m[0].replace(/^0+(?=\d)/, ""));
}

const COMMON_CAPS = new Set(("nous notre nos vous votre vos les des une pour avec dans chez sans plus tout tous chaque voici decouvrez decouvre commandez profitez essayez ils elles leur this that our your with from the and for new all every each discover order shop try get " +
  "janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre january february march april may june july august september october november december lundi mardi mercredi jeudi vendredi samedi dimanche").split(/\s+/));

/**
 * What a fact must hold for the claim to be backed: its numbers, its acronyms (ISO, FSC, CE…) and the proper names in it
 * (a client, a place), the brand's own name left out. Lower case, without accents.
 */
export function anchorsOf(claim: string, brand = ""): string[] {
  const own = new Set(words(brand));
  const out = new Set<string>(numbersOf(claim));
  const tokens = [...claim.matchAll(/[\p{L}][\p{L}\p{N}'’&.-]*/gu)];
  tokens.forEach((m, i) => {
    const w = m[0].replace(/(?<![.'’-])[.'’-]+$/, "");
    const n = norm(w);
    if (n.length < 2 || own.has(n) || COMMON_CAPS.has(n)) return;
    const caps = /^\p{Lu}{2}[\p{Lu}\p{N}-]*$/u.test(w);
    const proper = /^\p{Lu}\p{Ll}/u.test(w) && i > 0 && !/[.!?:]/.test(claim.slice(0, m.index ?? 0).trimEnd().slice(-1));
    if ((caps || proper) && !STOP.has(n)) out.add(n);
  });
  return [...out];
}

/** The word each number of a claim counts (« 10 000 clients » → clients, « 98 % de satisfaction » → satisfaction). */
function unitsOf(claim: string): string[] {
  const t = claim.replace(/[\u00a0\u202f]/g, " ").replace(/(\d)[ .'](?=\d{3}(?!\d))/g, "$1");
  const out: string[] = [];
  for (const m of t.matchAll(/(?<!\d)\d+(?:[.,]\d+)?\s*(?:(?:%|\/\s*\d+)\s*)?((?:[\p{L}'’-]+\s*){1,3})/gu)) {
    const next = words(m[1])[0];
    if (next) out.push(next);
  }
  return out;
}

const COMPATIBLE: FactCategory[][] = [["superlative", "award", "figure"], ["certification", "environment"], ["history", "figure"]];
const compatible = (a: FactCategory, b: FactCategory) => a === b || a === "other" || b === "other" || COMPATIBLE.some((g) => g.includes(a) && g.includes(b));

export interface FactLike { id: string; text: string; category: FactCategory; source?: string }

/** The validated fact that backs a claim, or null. */
export function supportedBy(claim: { text: string; kinds: FactCategory[] }, facts: FactLike[], brand = ""): FactLike | null {
  const anchors = anchorsOf(claim.text, brand);
  const own = new Set(words(brand));
  const cw = [...new Set(words(claim.text).filter((w) => !own.has(w) && !anchors.includes(w)))];
  for (const f of facts) {
    const body = `${f.text} ${f.source ?? ""}`;
    const fn = norm(body);
    const fwords = words(body);
    const fnums = new Set(numbersOf(body));
    const fkinds = [...kindsOf(f.text), f.category];
    if (!claim.kinds.some((k) => fkinds.some((x) => compatible(k, x)))) continue;
    const anchored = anchors.every((a) => (/^\d/.test(a) ? fnums.has(a) : fn.includes(a) && new RegExp(`(?<![\\p{L}\\p{N}])${a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "u").test(fn)));
    if (!anchored) continue;
    const has = (w: string) => fwords.some((x) => x.startsWith(stem(w)) || w.startsWith(stem(x)));
    const shared = cw.filter(has);
    // A figure is about what its number counts (« 10 000 clients »): that word in the fact is enough.
    const units = unitsOf(claim.text).filter((w) => !own.has(w));
    if (units.length && anchors.some((a) => /^\d/.test(a)) && units.every(has)) return f;
    const need = anchors.length ? 0.5 : 0.6;
    if (!cw.length ? anchors.length > 0 : shared.length / cw.length >= need) return f;
  }
  return null;
}

/** The commercial claims of a text (each once, in order), up to `max`. */
export function extractClaims(text: string, max = 60): { text: string; kinds: FactCategory[] }[] {
  const out: { text: string; kinds: FactCategory[] }[] = [];
  const seen = new Set<string>();
  for (const s of sentences(text)) {
    const n = norm(s);
    const byClause = new Map<string, { kinds: FactCategory[]; at: number }>();
    // norm() keeps the length of most texts; when it does not (rare letters), the whole sentence is the claim.
    const sameLength = n.length === s.length, clauseAt = clausesOf(s);
    for (const k of KINDS) {
      for (const at of cueHits(k, s, n)) {
        const clause = k === "reference" || !sameLength ? s : clauseAt(at);
        const key = clause.length >= 3 ? clause : s;
        const cur = byClause.get(key);
        byClause.set(key, { kinds: [...new Set([...(cur?.kinds ?? []), k])], at: Math.min(cur?.at ?? at, at) });
      }
    }
    // In the order they come in the sentence.
    for (const [c, { kinds }] of [...byClause].sort((a, b) => a[1].at - b[1].at)) {
      const key = norm(c);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ text: c.length > 300 ? `${c.slice(0, 299)}…` : c, kinds });
      if (out.length >= max) return out;
    }
  }
  return out;
}

/** Claims of a text, each marked backed (with the fact) or not. */
export function checkClaims(text: string, facts: FactLike[], brand = ""): Claim[] {
  return extractClaims(text).map((c) => {
    const f = supportedBy(c, facts, brand);
    return f ? { ...c, supported: true, factId: f.id } : { ...c, supported: false };
  });
}

// ── 3. Is it marketing? ──────────────────────────────────────────────────────────────────────────────────────────
/**
 * Everyday sales words: an assistant says them in ordinary answers too (« les meilleures offres avec 1 escale », « je
 * peux réserver le vol », « il y a une promo »). One alone does not make a text marketing; two different ones do.
 */
const SALES_WORDS = new RegExp(rx("\\b(decouvre[zr]?|commande[zr]?|achete[zr]?|profite[zr]?|essaye[zr]?|testez|reserve[zr]?|try it|learn more|en savoir plus|promo|promotion|soldes|offre|offres|offer|offers|reduction|discount|nouveaute|lancement|launch|descubre|compra|entdecke|scopri|acquista|descubra|compre)\\b").source, "giu");
/** Cues that each make a text marketing on their own. */
const MARKETING: RegExp[] = [
  rx("\\b(abonnez-vous|inscrivez-vous|rejoignez|shop now|buy now|order now|get yours|sign up|ajouter au panier|add to cart|livraison (offerte|gratuite)|free shipping|code promo|black friday|edition limitee|limited edition|nouveau produit|jetzt kaufen)\\b"),
  rx("\\b(notre|nos|our|unser|unsere|nuestro|nuestra|nuestros|il nostro|la nostra|nosso|nossa)\\s+(marque|produit|produits|gamme|collection|equipe|savoir-faire|service|services|solution|solutions|offre|boutique|atelier|cafe|the|brand|product|products|range|team|store|shop|marke|produkt|marca|producto|prodotto|produto)\\b"),
  rx("\\b(fiche produit|page produit|description produit|product (page|description)|landing page|page d'accueil|slogan|accroche|tagline|baseline|post (linkedin|instagram|facebook)|publication|caption|legende|newsletter|e-?mailing|publicite|annonce|pitch|plaquette|brochure|communique de presse|press release|script (video|de la video)|storyboard|ad copy|banniere)\\b"),
  /(^|\s)#[\p{L}][\p{L}\p{N}_]{2,}/u,
  /[✨🔥🚀💥🎉⭐️🌟💯✅👉🛒]/u,
];

/** Whether a text reads as marketing or sales content (one strong cue or two different sales words), or names the brand. */
export function looksMarketing(text: string, brand = ""): boolean {
  const n = norm(plainText(text));
  if (MARKETING.some((re) => re.test(n))) return true;
  if (new Set([...n.matchAll(SALES_WORDS)].map((m) => m[0].trim())).size >= 2) return true;
  const b = norm(brand).trim();
  return b.length >= 3 && new RegExp(`(?<![\\p{L}\\p{N}])${b.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "u").test(n);
}

// ── Optional model pass ──────────────────────────────────────────────────────────────────────────────────────────
export const DEEP_SYSTEM = "You list the factual commercial claims of a marketing text: statements a customer could hold the company to (figures, certifications, labels, client names, awards, guarantees, rankings, origin, environmental or health benefits, history). Copy each claim's words from the text, one per line, nothing else. No claim: write NONE.";

/**
 * Claims a model sees beyond the patterns (implicit ones such as « approuvé par les dermatologues »). Only lines that
 * really occur in the text are kept, so the model cannot invent a claim; they are then matched like the others.
 */
export async function deepClaims(text: string, ask: (system: string, prompt: string) => Promise<string>): Promise<{ text: string; kinds: FactCategory[] }[]> {
  const plain = plainText(text).slice(0, 12_000);
  const answer = await ask(DEEP_SYSTEM, plain);
  const hay = norm(plain);
  const found = extractClaims(plain).map((c) => norm(c.text));
  return answer.split(/\r?\n/).map((l) => l.replace(/^[\s\-*•\d.)]+/, "").replace(/^["«“]|["»”]$/g, "").trim())
    .filter((l) => l.length >= 6 && l.toUpperCase() !== "NONE" && hay.includes(norm(l)) && !found.some((f) => f.includes(norm(l)) || norm(l).includes(f)))
    .slice(0, 20)
    .map((l) => ({ text: l.slice(0, 300), kinds: kindsOf(l).length ? kindsOf(l) : (["other"] as FactCategory[]) }));
}
