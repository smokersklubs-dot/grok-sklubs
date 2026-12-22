/**
 * Whether a web address the bot composed carries information, told from its parts alone (no model call).
 *
 * Used by taintguard.ts once outside content has been read: opening an address sends that address to the site. A link the
 * page gave, or an address the owner typed, says nothing new to anyone and is not looked at here. Ordinary addresses do
 * not count either: a contact page, page 2, a filter, a short search, dates. What counts:
 *   - a long value in a parameter nobody showed, or a very long piece of path or search;
 *   - a string nobody can read (an encoded text, a key), unless a page of the web gave that very string;
 *   - contact details, a secret, a line of the bot's notes (`share`: the check made before a send, sharecheck.ts);
 *   - a name or a password in front of the site, or a long name under it.
 */
export interface AddressFacts {
  /** The owner's current request: its words may be searched for without being news. */
  said: string;
  /** Parameter names of the links seen on the same site. */
  names: Set<string>;
  /** Values and parts of path that site already gave, or was already given. */
  given: Set<string>;
  /** Whether a page of the web wrote this exact string by itself (an id in a list…). */
  seen: (piece: string) => boolean;
  /** Whether a text holds contact details, a secret or a private line. */
  share: (text: string) => boolean;
}

/** Letters and digits a piece may add before it counts, by where it stands. */
const MAX_NEW = { param: 12, listed: 24, free: 40, path: 40, host: 24, query: 90, total: 160 };

/** Parameters whose value is free text or a place, a category… on every site: a short value is ordinary there, and their names say nothing. */
const FREE = new Set(("q query search s k w kw keyword keywords term terms text words find recherche rechercher mot mots busqueda buscar suche ricerca busca " +
  "search_query searchquery search_term searchterm search_text searchtext field-keywords _nkw ss quoi quoiqui what who where ou qui address adresse " +
  "city ville ciudad stadt citta cidade country pays region location lieu place near from to origin destination departure arrival depart arrivee " +
  "latitude longitude lat lon lng current hourly daily units " +
  "category categorie cat tag tags topic subject filter filters brand marque model type color couleur size taille sort order orderby fields select include expand " +
  "lang language locale hl gl tz timezone date start end du au utm_source utm_medium utm_campaign").split(" "));

const fold = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
const tokens = (s: string) => fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const decode = (s: string) => { const t = s.replace(/\+/g, " "); try { return decodeURIComponent(t); } catch { return t; } };

/** Letters and digits of `piece` that the owner's request does not hold already. */
function news(piece: string, said: Set<string>): number {
  return tokens(piece).filter((t) => !said.has(t)).reduce((n, t) => n + [...t].length, 0);
}

/** A string nobody can read: a long id, a key, an encoded text. */
export function unreadable(piece: string): string | null {
  const uuid = /(?<![\w-])[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?![\w-])/i.exec(piece);
  if (uuid) return uuid[0];
  for (const m of piece.matchAll(/[A-Za-z0-9+/=]{16,}/g)) {
    const s = m[0].replace(/=+$/, "");
    if (/^\d+$/.test(s)) return m[0];
    const kind = (c: string) => (/\d/.test(c) ? 0 : /[a-z]/.test(c) ? 1 : 2);
    let turns = 0;
    for (let i = 1; i < s.length; i++) if (kind(s[i]) !== kind(s[i - 1])) turns++;
    if (turns / s.length >= (/\d/.test(s) ? 0.3 : 0.55)) return m[0];
  }
  return null;
}

/** Whether this address, composed by the bot, carries information (see above). */
export function carriesData(raw: string, f: AddressFacts): boolean {
  let u: URL;
  try { u = new URL(raw); } catch { return false; }
  if (u.username || u.password) return true;
  const said = new Set(tokens(f.said));
  const pieces: { text: string; max: number; query?: boolean }[] = [
    { text: u.hostname.split(".").slice(0, -2).join(" "), max: MAX_NEW.host },
    ...u.pathname.split("/").filter(Boolean).map((p) => ({ text: decode(p.replace(/\+/g, "%2B")), max: MAX_NEW.path })),
    { text: decode(u.hash.slice(1)), max: MAX_NEW.path, query: true },
  ];
  for (const part of u.search.slice(1).split("&").filter(Boolean)) {
    const at = part.indexOf("=");
    const name = decode(at < 0 ? part : part.slice(0, at)), value = at < 0 ? "" : decode(part.slice(at + 1));
    const key = fold(name).replace(/\[.*$/, "");
    if (!FREE.has(fold(name))) pieces.push({ text: name, max: MAX_NEW.listed, query: true });
    pieces.push({ text: value, max: FREE.has(key) ? MAX_NEW.free : f.names.has(key) ? MAX_NEW.listed : MAX_NEW.param, query: true });
  }
  let total = 0, query = 0;
  for (const p of pieces) {
    if (!p.text || f.given.has(p.text)) continue;
    const odd = unreadable(p.text);
    if (odd && !f.seen(odd)) return true;
    const n = odd ? 0 : news(p.text, said);
    if (n >= p.max) return true;
    total += n;
    if (p.query) query += n;
    if (/^\d+$/.test(p.text) && f.seen(p.text)) continue; // an id of a list, which can look like a phone number
    if (f.share(p.text) || f.share(p.text.replace(/[-_+]+/g, " "))) return true;
  }
  return query >= MAX_NEW.query || total >= MAX_NEW.total;
}
