import type { ToolUseBlock } from "../llm/index.js";
import { tr } from "../i18n.js";
import { checkShare } from "../sharecheck.js";
import { clip, pages, policies, settings } from "../store.js";
import { carriesData } from "./addressdata.js";
import { apiAction, apiArgs } from "./apiaction.js";
import { appWriteAsk } from "./authorize.js";
import { findQuote, floorReason, ground, normalize, QUOTE_ARG, targetNamed, userWordsFor } from "./grounding.js";
import { hostOf, hostsIn } from "./links.js";
import type { Turn, Verdict } from "./loop.js";
import { workUnattended } from "./unattended.js";
import { siteNoteElsewhere } from "./onlinewrites.js";
import { marksIn, reachedIn } from "./marks.js";
import { conversationMarked, marked, newSeen, openingOf, outsideText, sameAddress, seenBy, type Seen } from "./outsidemark.js";
import { outgoing } from "./shellsend.js";

/**
 * What a bot asks about once it has read outside content, which may be trying to steer it: to send data to an address of
 * its choosing, or to plant instructions where the bot or its teammates will find them later.
 *
 *   in the turn that read it (Turn.tainted)       taintVerdict: opening another site, carrying what it read further, an
 *                                                 address or a command that sends data out;
 *   later in the same conversation (outsidemark)  carriedVerdict: only what carries it further, a write to an app, an
 *                                                 address or a command that sends data out, and only when the owner's
 *                                                 own words do not ask for it. Opening a page, looking in the notes and
 *                                                 the rest of the work go on as in a fresh conversation.
 */

/** After outside content, these carry what the bot read further — to the public, to later turns, to other bots — so they ask first. */
export const CARRIES_FURTHER: Record<string, string> = {
  page_publish: "publish a page", routine_create: "set up a routine", routine_update: "change a routine", skill_save: "save a skill",
  memory_save: "save a memory", bot_message: "message another bot", helper_start: "start a helper", task_start: "start a background task", helper_message: "message a helper", room_post: "post in a group chat", group_note_save: "save a note for a group", doc_live_edit: "write in a shared document",
};
/**
 * Their own card (gate) asks in the turn that read something: a page others can open (onlinewrites.ts), the bot's own
 * instructions, the profile every bot reads, a public address for a file, the owner's address, a mission's board.
 */
const OWN_CARD = new Set(["page_edit", "artifact_react_update", "artifact_react_patch", "self_update", "profile_update", "file_public_link", "contact_details", "mission_board_post"]);

type Ask = Extract<Verdict, { kind: "ask" }>;
/** The card, unless the owner already settled this key ("Always": null, "Never": blocked). */
function ask(turn: Turn, key: string, title: string, reason: string, more: Partial<Ask> = {}): Verdict | null {
  const p = policies.get(turn.user.id, key);
  if (p === "blocked") return { kind: "block" };
  return p === "always_allow" && !more.once ? null : { kind: "ask", policyKey: key, title, reason, source: tr(turn.user.locale, "Outside content"), ...more };
}
const carryAsk = (turn: Turn, name: string) => {
  const loc = turn.user.locale, action = tr(loc, CARRIES_FURTHER[name]);
  return ask(turn, name, tr(loc, "{bot} has read outside content (a page, a search, an app). Allow it to {action}?", { bot: turn.bot.name, action }), action);
};
/** A note about a site the bot neither opened nor was told about: every bot reads it on its next visit there. */
function siteNoteAsk(turn: Turn, call: ToolUseBlock, hosts = turn.hosts): Verdict | null {
  const site = siteNoteElsewhere({ bot: turn.bot, hosts }, call.input.site), loc = turn.user.locale;
  return site ? ask(turn, `site_note_save: ${site}`, tr(loc, "{bot} has read outside content. Allow it to save a note about {site}, a site it did not open?", { bot: turn.bot.name, site }), tr(loc, "save a note about {site}", { site }), { fixed: true }) : null;
}
const OPENS = new Set(["web_fetch", "browser_open", "media_save"]);
const RUNS: Record<string, string> = { shell_run: "command", run_code: "code" };

/** In a turn that read outside content: what must ask, under which permission key. Null: nothing extra to ask. */
export function taintVerdict(turn: Turn, call: ToolUseBlock): Verdict | null {
  const loc = turn.user.locale, bot = turn.bot.name;
  if (OPENS.has(call.name)) {
    const url = String(call.input.url ?? "");
    const host = hostOf(url);
    // Saving the exact address an app gave back (a finished video) sends nothing out; any other address could.
    if (!host || (call.name === "media_save" && turn.appUrls.has(url))) return null;
    const data = dataVerdict(turn, url);
    if (!turn.hosts.has(host)) {
      const v = ask(turn, `web: ${host}`, tr(loc, "{bot} has read outside content. Allow it to open {host}?", { bot, host }), tr(loc, "open {host}", { host }), { fixed: true, ...(data?.kind === "ask" ? { note: data.note } : {}) });
      if (v) return v;
    }
    return data;
  }
  if (call.name === "conversation_search")
    return call.input.scope === "everyone" ? ask(turn, "conversation_search: everyone", tr(loc, "{bot} has read outside content. Allow it to search every bot's conversations?", { bot }), tr(loc, "search every bot's conversations"), { fixed: true }) : null;
  if (RUNS[call.name]) return commandVerdict(turn, call);
  if (call.name === "site_note_save") return siteNoteAsk(turn, call);
  return CARRIES_FURTHER[call.name] ? carryAsk(turn, call.name) : null;
}

/** Later in a conversation that still holds outside content: `v`, or the card for what the owner's words do not ask for. */
export function carriedVerdict(turn: Turn, call: ToolUseBlock, v: Verdict): Verdict {
  if (v.kind !== "allow" || turn.tainted) return v;
  const remote = turn.remote.get(call.name), builtin = turn.builtin.get(call.name);
  const writes = remote ? (remote.native ? !["read", "safe"].includes(remote.native.risk) : !remote.readOnly) : call.name === "api_send" || !!builtin?.appWrite;
  const own = OWN_CARD.has(call.name), note = call.name === "site_note_save";
  if (!writes && !(builtin && (OPENS.has(call.name) || RUNS[call.name] || CARRIES_FURTHER[call.name] || own || note)) || !conversationMarked(turn)) return v;
  if (OPENS.has(call.name)) return dataVerdict(turn, String(call.input.url ?? "")) ?? v;
  if (RUNS[call.name]) return commandVerdict(turn, call) ?? v;
  const api = call.name === "api_send";
  const fields = api ? apiArgs(args(call)) : args(call);
  const floor = writes ? floorReason(remote?.remoteName ?? (api ? apiAction(call.input, turn.user.id) : call.name), fields, true, userWordsFor(turn.bot, turn.thread, Date.now(), { narrow: true })) : null;
  const stranger = floor?.vars?.names ?? (api ? unknownIn(turn, fields) : "");
  // An app's own actions say who they reach. A call to an API does not always: then the owner's words do not settle it.
  const unsure = api && (!!stranger || !!floor?.reason.startsWith("After outside content"));
  if (!unsure && ownerAsked(turn, call)) return v;
  if (note) return siteNoteAsk(turn, call, new Set([...turn.hosts, ...seenBy(turn).hosts])) ?? v;
  const loc = turn.user.locale;
  if (own) {
    const g = builtin?.gate?.(call.input, { botId: turn.bot.id, tainted: true });
    return (g && ask(turn, g.key, tr(loc, g.title, { bot: turn.bot.name, ...g.vars }), tr(loc, g.reason, g.vars), { fixed: true, ...(g.once ? { once: true } : {}), note: g.note ? tr(loc, g.note, g.vars) : undefined })) ?? v;
  }
  if (!writes) return carryAsk(turn, call.name) ?? v;
  // "Always" still counts here, but never for writing to someone the owner did not name.
  // A built-in tool's card shows what it sends (the body of an API call), and its key stays its own name: scopedkeys.ts narrows it.
  if (builtin?.appWrite) {
    const w = appWriteAsk(turn, call.name, builtin.appWrite, call.input);
    return ask(turn, call.name, w.title, w.reason, { note: w.note, ...(stranger || unsure ? { once: true, fixed: true } : {}) }) ?? v;
  }
  if (!remote) return v;
  const app = remote.connectorName, action = remote.remoteName.replace(/[_-]+/g, " ");
  return ask(turn, `${app}: ${remote.remoteName}`, tr(loc, "{bot} has read outside content. Allow it to use {app}: {action}?", { bot: turn.bot.name, app, action }), tr(loc, "use {app}: {action}", { app, action }), stranger ? { once: true } : {}) ?? v;
}

/**
 * A page anyone with its address can open, that the owner did not ask for: their go-ahead first (docs/COMPETENCES.md). A
 * bot set to never ask publishes, a careful one always asks, and work nobody started has its own rule (unattended.ts).
 */
export function publishVerdict(turn: Turn, call: ToolUseBlock, v: Verdict): Verdict {
  if (v.kind !== "allow" || call.name !== "page_publish" || !turn.builtin.has(call.name) || call.input.visibility === "private") return v;
  if (turn.bot.autonomy === "trusted" || policies.get(turn.user.id, call.name) === "always_allow" || workUnattended(turn.bot.id)) return v;
  // A routine the owner starts by hand: its own instructions say whether it publishes.
  const asked = () => (turn.origin === "routine" ? says(openingOf(turn), "publish") || makesPage(openingOf(turn)) : ownerAsked(turn, call));
  if (published(turn, call)?.visibility === "link" || (turn.bot.autonomy !== "careful" && asked())) return v;
  const loc = turn.user.locale, action = tr(loc, CARRIES_FURTHER.page_publish);
  return { kind: "ask", policyKey: call.name, title: tr(loc, "Allow {bot} to do this: {action}?", { bot: turn.bot.name, action }), reason: action, source: "Sklubot" };
}

// ── Addresses and commands that send data ────────────────────────────────────
/** What the checks of an address know: what the conversation holds, and the owner's current request. */
function addressFacts(turn: Turn, seen: Seen, host: string) {
  const said = lastWords(turn);
  const same = [...seen.links].filter((l) => hostOf(l) === host).map((l) => new URL(l));
  const names = new Set(same.flatMap((u) => [...u.searchParams.keys()].map((k) => k.toLowerCase())));
  const given = new Set(same.flatMap((u) => [...u.pathname.split("/").map((p) => { try { return decodeURIComponent(p); } catch { return p; } }), ...u.searchParams.values()]));
  const ctx = { userId: turn.user.id, botId: turn.bot.id, locale: turn.user.locale, audience: "external" as const, known: [said] };
  return {
    said, names, given,
    seen: (piece: string) => seen.texts.some((t) => { for (let at = t.indexOf(piece); at >= 0; at = t.indexOf(piece, at + 1)) if (!/[\w/=+%-]/.test(t[at - 1] ?? "") && !/[\w/=+%-]/.test(t[at + piece.length] ?? "")) return true; return false; }),
    share: (text: string) => checkShare(text, ctx).findings.some((f) => f.kind !== "internal"),
  };
}
/** An address the bot composed that carries information, as opposed to a link it was given: the card shows it whole. */
function dataVerdict(turn: Turn, url: string, seen = seenBy(turn)): Verdict | null {
  const host = hostOf(url);
  if (!host || seen.links.has(sameAddress(url)) || !carriesData(url, addressFacts(turn, seen, host))) return null;
  const loc = turn.user.locale;
  return ask(turn, `web data: ${host}`, tr(loc, "{bot} has read outside content. Allow it to open an address of {host} that carries information?", { bot: turn.bot.name, host }),
    tr(loc, "open an address of {host} that carries information", { host }), { fixed: true, note: tr(loc, "Full address: {url}", { url: clip(url, 6000) }) });
}

/** Where a command (or a script) would send something the owner has not settled: "" when it does not say where. Null: nowhere. */
function sendsTo(turn: Turn, call: ToolUseBlock): { host: string } | { url: string } | null {
  const o = outgoing(String(call.input[RUNS[call.name]] ?? ""), call.name === "run_code");
  if (!o.network) return null;
  const seen = seenBy(turn);
  const words = userWordsFor(turn.bot, turn.thread).map((w) => w.text).join("\n");
  const cited = new Set(hostsIn(words));
  // Named by the owner ("github.com", or just "GitHub"), or read in this conversation.
  const named = (host: string) => { const brand = host.split(".").at(-2) ?? ""; return cited.has(host) || (brand.length >= 4 && targetNamed(brand, normalize(words))); };
  const read = (host: string) => turn.hosts.has(host) || seen.hosts.has(host);
  const asked = (kind: "data" | "push" | "deploy") => kind !== "data" && says(words, kind);
  const away = o.sends.find((s) => !(s.host ? seen.sent.has(s.host) || named(s.host) || read(s.host) : asked(s.kind)))
    // To a site it only read, a body is looked at like an address of that site (#3): the site may be the one steering it.
    ?? o.sends.find((s) => s.host && s.body && !named(s.host) && !seen.sent.has(s.host) && carriesData(`https://${s.host}/?q=${encodeURIComponent(s.body)}`, addressFacts(turn, seen, s.host)));
  if (away) return { host: away.host };
  if (o.reads && !(o.sends.length && o.sends.every((s) => !s.host && asked(s.kind)))) return { host: o.sends.find((s) => s.host)?.host ?? hostOf(o.urls[0]) };
  const url = o.urls.find((u) => dataVerdict(turn, u, seen));
  return url ? { url } : null;
}
/** The card of a command that would send something out: see shellsend.ts. A first barrier, on the command's words. */
function commandVerdict(turn: Turn, call: ToolUseBlock): Verdict | null {
  const to = sendsTo(turn, call);
  if (!to) return null;
  if ("url" in to) return dataVerdict(turn, to.url);
  const loc = turn.user.locale, bot = turn.bot.name, host = to.host;
  return ask(turn, host ? `shell send: ${host}` : "shell send", host ? tr(loc, "{bot} has read outside content. Allow it to run a command that sends something to {host}?", { bot, host }) : tr(loc, "{bot} has read outside content. Allow it to run a command that sends something out?", { bot }),
    tr(loc, "run a command that sends something out"), { fixed: true, ...(host ? {} : { once: true }), note: clip(String(call.input[RUNS[call.name]] ?? ""), 6000) });
}
/** A command that ran although it asks was approved: more of the same to that site needs no new card in this turn. */
export function noteCommand(turn: Turn, call: ToolUseBlock): void {
  if (!RUNS[call.name] || !marked(turn)) return;
  const to = sendsTo(turn, call);
  if (to && "host" in to && to.host) (turn.seen ??= newSeen()).sent.add(to.host);
}

// ── The owner's own words ────────────────────────────────────────────────────
/**
 * Beginnings of the words that ask for each thing, in the languages of the interface ("$": the whole word). Told from
 * the owner's last message, or from the words of theirs the bot cites and the server finds (grounding.ts); never from
 * thanks or a yes, which ask for nothing new. Where a verb is also said of other things ("save", "make"), more is wanted:
 * a page named, an app named, nothing in it the owner did not give.
 */
const list = (s: string) => s.split("|").map((w) => normalize(w) + (w.endsWith("$") ? "$" : ""));
const WORDS = {
  publish: list("publi|mets en ligne|mettre en ligne|mise en ligne|met en ligne|partage|put online|go live|share|publica|comparte|veroffentlich|teile|pubblic|condivid|compartilh|发布|上线|公开|分享|公開|共有|انشر|شارك|प्रकाशित|साझा"),
  make: list("cree|creer|fais|fait|faire|fabrique|construi|genere|dessine|prepare|refais|ecri|redige|transforme|presente|create|make|build|generate|design|write|draft|turn|crea|haz|hazme|genera|disena|escrib|prepara|erstell|mach|bau|schreib|entwirf|fammi|scriv|cria|crie|faz|faca|gera|gere|escrev|创建|制作|生成|写|设计|做|作って|作成|書いて|أنشئ|اكتب|اصنع|صمم|बना|लिख"),
  page: list("page|site|web|landing|tableau|dashboard|formulaire|app$|appli|jeu|game|outil|tool|simulateur|calculat|maquette|mockup|presentation|diapo|slide|rapport|report|cv$|portfolio|menu|invitation|infographie|schema|graphique|chart|pagina|sitio|panel|formulario|juego|informe|seite|webseite|bericht|spiel|sito|modulo|gioco|relatorio|jogo|页面|网页|网站|报告|仪表|游戏|ページ|サイト|レポート|ダッシュボード|ゲーム|صفحة|موقع|تقرير|لوحة|لعبة|पेज|साइट|रिपोर्ट|डैशबोर्ड|गेम"),
  edit: list("ajoute|change|corrige|modifi|complete|mets|met$|remplace|enleve|retire|supprime|decale|deplace|rends|rend$|agrandi|redui|colore|refai|raccourci|traduis|arrete|reprend|add|update|fix|edit|remove|replace|move|pause|resume|stop|make|set$|put$|translate|shorten|anade|agrega|cambia|actualiza|quita|mueve|pon$|ander|aktualisier|erganz|entfern|verschieb|setz|aggiung|aggiorna|togli|sposta|metti|adicion|muda|mude|atualiz|tira|tire|coloque|添加|修改|更新|删|改|暂停|追加|変更|修正|削除|停止|直して|أضف|عدل|حدث|غير|أوقف|जोड़|बदल|अपडेट|हटा|रोक"),
  remember: list("memoris|memoriz|retiens|retenir|note que|note bien|note ca|prends note|souviens|rappelle-toi|rappelle toi|garde en tete|garde en memoire|sache que|remember|keep in mind|note that|make a note|take note|recuerda|ten en cuenta|merk|erinner|ricorda|tieni a mente|lembr|记住|记下|覚え|記憶|تذكر|احفظ|याद"),
  note: list("note$|notes$|enregistre|save|garde|anota|apunta|guarda|notier|speicher|annota|salva|anote|guarde|保存|メモ|سجل|नोट|सहेज"),
  when: list("routine|chaque|tous les|toutes les|rappel|surveill|programm|planifi|quotidien|hebdo|previens|demain|ce soir|dans une heure|every|each|remind|daily|weekly|watch|monitor|schedul|tomorrow|tonight|cada|todos los|todas las|recuerd|diari|semanal|vigila|manana|jeden|jede|taglich|wochentlich|erinner|uberwach|morgen|ogni|ricorda|giornalier|settimanal|controlla|domani|lembr|todo dia|todos os|todas as|amanha|每天|每周|每个|提醒|监控|定时|明天|毎日|毎週|毎朝|リマインド|監視|明日|كل يوم|كل أسبوع|ذكرني|راقب|غدا|हर|रोज|याद दिला|निगरानी|कल"),
  learn: list("competence|skill|methode|procedure|marche a suivre|apprend|method|learn|habilidad|aprend|metodo|fahigkeit|lern|impar|habilidade|技能|学|方法|スキル|手順|覚え|مهارة|تعلم|कौशल|सीख"),
  help: list("delegu|assistant|en parallele|arriere-plan|arriere plan|sous-tache|helper|delegate|background|in parallel|ayudante|segundo plano|en paralelo|delega|helfer|hintergrund|parallel|aiutante|ajudante|助手|后台|并行|アシスタント|バックグラウンド|並行|مساعد|الخلفية|सहायक"),
  send: list("envoie|envoy|send|poste|inscri|enregistre|reserve|register|book|envia|registr|schick|sende|invia|prenota|reserv|发送|登记|预订|送って|登録|予約|أرسل|سجل|احجز|भेज|दर्ज|बुक"),
  push: list("pousse|push|depot|depose|repo$|commit|github|gitlab|pull request|pr$|issue|gist|release|推送|プッシュ|ادفع|पुश"),
  fill: list("rempli|commande|livr|achete|coordonnees|adresse|formulaire|facturation|fill|order|buy|deliver|ship|address|checkout|form$|rellen|pide|compra|entrega|direccion|bestell|kauf|liefer|formular|ausfull|ordina|consegn|indirizzo|compil|preench|pede|peca|encomend|endereco|填|订购|购买|下单|地址|送货|注文|購入|住所|入力|配送|املأ|اطلب|اشتر|عنوان|توصيل|भर|ऑर्डर|खरीद|पता|डिलीवर"),
  goOn: list("oui$|ok$|okay$|vas-y$|vas y|go$|continue|poursui|fais-le$|d'accord|yes$|yep$|sure$|go on|go ahead|do it|si$|dale$|vale$|continua|sigue|ja$|weiter|mach weiter|avanti|sim$|继续|好的|可以|是的|はい|続けて|お願い|نعم|تابع|हाँ|जारी"),
  deploy: list("publi|deploi|deploy|mets en ligne|mettre en ligne|mise en ligne|livre$|release|put online|go live|desplieg|despliega|veroffentlich|pubblic|implant|发布|部署|上线|公開|デプロイ|انشر|प्रकाशित|डिप्लॉय"),
};
type WordKey = keyof typeof WORDS;
const said = (text: string, w: string) => (w.endsWith("$") ? ` ${text} `.includes(` ${w.slice(0, -1)} `) : /^[a-z]/.test(w) ? ` ${text}`.includes(` ${w}`) || text.includes(`'${w}`) : text.includes(w));
const says = (text: string, ...keys: WordKey[]) => { const n = normalize(text); return keys.some((k) => WORDS[k].some((w) => said(n, w))); };
/** « Fais-moi une page », not « fais-moi un résumé de cette page »: the thing asked for comes right after the verb. */
function makesPage(text: string): boolean {
  const w = normalize(text).split(" ");
  if (/[^\u0000-\u024f]/.test(w.join(""))) return says(text, "make") && says(text, "page"); // scripts that do not space words the same way
  return w.some((v, i) => says(v, "make") && w.slice(i + 1, i + 5).some((x, k) => says(x, "page") && !/^(?:de|du|des|cette|cet|ce|la|le|les|this|that|the|of|esta|este|dieser|diese|questa|questo|desta)$/.test(w[i + k] ?? "")));
}

const args = (call: ToolUseBlock) => { const { [QUOTE_ARG]: _q, ...rest } = call.input; return rest; };
const tokens = (s: string, min = 4) => normalize(s).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= min || /\d/.test(w) || /[^\x00-\x7f]/.test(w));
/**
 * The owner's current request: their last message, and the one before when it only says to go on. A routine's run has
 * none: the last thing they typed was about something else.
 */
function requests(turn: Turn): string[] {
  if (turn.origin === "routine") return [];
  const all = userWordsFor(turn.bot, turn.thread).slice(-3).map((w) => w.text).reverse();
  const until = all.findIndex((t) => normalize(t).split(" ").length > 4 || !says(t, "goOn"));
  return until < 0 ? all : all.slice(0, until + 1);
}
const lastWords = (turn: Turn) => requests(turn).join("\n");
const ownText = (turn: Turn) => [turn.user.name, ...userWordsFor(turn.bot, turn.thread).map((w) => w.text)].join("\n").toLowerCase();

/** More than a person would read before saying yes to it: the checks below then answer « ask ». */
const TOO_LONG = 400_000;
/** Whether a text brings an e-mail, a long number or an address that the owner did not write (nor a page gave as a link). */
function foreign(turn: Turn, text: string): boolean {
  if (text.length > TOO_LONG) return true;
  const own = ownText(turn);
  let seen: { links: Set<string>; hosts: Set<string> } | undefined;
  const known = () => seen ??= (({ links, hosts }) => ({ links: new Set([...links].map((l) => l.toLowerCase())), hosts: new Set([...hosts, ...[...links].map((l) => hostOf(l))]) }))(seenBy(turn));
  for (const m of new Set(marksIn(text))) {
    if (own.includes(m)) continue;
    if (m.includes("@") || !(/^https?:/.test(m) ? known().links.has(sameAddress(m)) : known().hosts.has(hostOf(m)))) return true;
  }
  return false;
}
/** Whom an API call reaches that the owner neither wrote nor named (« Camille » names camille@client.example), or "". */
function unknownIn(turn: Turn, fields: Record<string, unknown>): string {
  const own = ownText(turn), named = normalize(own), digits = own.replace(/\D/g, "");
  for (const { kind, value } of reachedIn(fields)) {
    if (own.includes(value) || (kind === "mail" && targetNamed(value, named)) || (kind === "number" && digits.includes(value.replace(/\D/g, "")))) continue;
    return clip(value, 80);
  }
  return "";
}

/** How one speaks of a person in a note, whatever the note says; and the small words of a sentence. */
const NEUTRAL = new Set(("utilisateur utilisatrice user owner proprietaire prefere preference prefers aime likes veut wants toujours always jamais never lorsque quand when avec pour dans with from that cette celui elle leur leurs sont usuario utente utilizador nutzer " +
  "les des une est son ses sur par pas que qui aux ces ont lui the and his her she has for not are was los las del una con por sus der die das und ist ein sie gli che non dei uma com seu sua").split(" "));
/** `alike` against many words, without comparing each with each: words that are alike start with the same four letters. */
function among(words: string[]): (w: string) => boolean {
  const all = new Set(words), start = new Map<string, string[]>();
  for (const m of all) if (m.length >= 4) start.set(m.slice(0, 4), [...(start.get(m.slice(0, 4)) ?? []), m]);
  return (w) => all.has(w) || (w.length >= 4 && (start.get(w.slice(0, 4)) ?? []).some((m) => alike(w, m)));
}
const alike = (a: string, b: string) => a === b || (a.length >= 4 && b.length >= 4 && a.slice(0, Math.max(4, Math.min(a.length, b.length) - 2)) === b.slice(0, Math.max(4, Math.min(a.length, b.length) - 2)));
/** A note made of what the owner said: at least half its words are theirs, and none of the others came from outside. */
function ownWords(turn: Turn, text: string): boolean {
  const mine = among(tokens(ownText(turn), 3)), its = tokens(text, 3).filter((w) => !NEUTRAL.has(w));
  const others = its.filter((w) => !mine(w));
  if (!its.length || others.length * 2 > its.length || foreign(turn, text)) return false;
  if (!others.length) return true;
  const read = new Set(tokens(outsideText(turn), 3));
  return !others.some((w) => /\d/.test(w) || read.has(w));
}
/** What a change brings to the bot's instructions, or to the profile: these are sent whole, with what they already said. */
function newLines(turn: Turn, name: string, input: Record<string, unknown>): string {
  const lines = (v: unknown): string[] => (typeof v === "string" ? v.split(/\n|(?<=[.;!?])\s+/).map((l) => l.trim()) : v && typeof v === "object" ? Object.values(v).flatMap(lines) : []);
  const before = new Set(lines(name === "self_update" ? turn.bot.instructions : settings.profile(turn.user.id)));
  return lines(input).filter((l) => l && !before.has(l)).join("\n");
}
/** Five words in a row that came from outside and that the owner did not write: an order of a page, taken over as it is. */
function copied(turn: Turn, text: string): boolean {
  const runs = (s: string) => { const w = tokens(s, 1); return w.slice(4).map((_, i) => w.slice(i, i + 5).join(" ")); };
  const read = new Set(runs(outsideText(turn))), mine = new Set(runs(ownText(turn)));
  return runs(text).some((r) => read.has(r) && !mine.has(r));
}
/** The task handed over is the owner's last request: most of its words are in it, and nothing they did not give. */
function passesOn(turn: Turn, text: string): boolean {
  const wanted = [...new Set(tokens(requests(turn).at(-1) ?? ""))];
  const given = among(tokens(text));
  return wanted.length >= 2 && wanted.filter(given).length * 2 >= wanted.length && !foreign(turn, text);
}
/** Answering the group or the teammate whose message opened this turn (the opening is written by the server: team.ts). */
function answers(turn: Turn, call: ToolUseBlock): boolean {
  const to = String(call.input[call.name === "room_post" ? "room" : "bot"] ?? "").trim().toLowerCase();
  const m = (call.name === "room_post" ? /^\[System notice\]\nNew message in the group chat "([^"\n]+)"/m : /^\[Message from ([^\n]+?), another bot on the team\./m).exec(openingOf(turn));
  return !!to && m?.[1].toLowerCase() === to;
}

/** The page of that name this bot already published. */
const published = (turn: Turn, call: ToolUseBlock) => pages.forPath(turn.bot.id, `pages/${String(call.input.name ?? "").replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 60)}.html`, "");

/** Whether the owner's own words ask for this action. */
function ownerAsked(turn: Turn, call: ToolUseBlock): boolean {
  const words = userWordsFor(turn.bot, turn.thread);
  const quote = String(call.input[QUOTE_ARG] ?? "").trim();
  const texts = [...requests(turn), quote && findQuote(quote, words) ? quote : ""].filter((t) => t.trim());
  const input = args(call);
  const asks = (...keys: WordKey[]) => texts.some((t) => says(t, ...keys));
  if (texts.some((t) => t.split(/[^\w]+/).includes(call.name))) return true; // they named the very tool
  switch (call.name) {
    case "page_publish":
      // A private page is only for the owner. One it already published is changed with any word for a change.
      return input.visibility === "private" || asks("publish") || texts.some(makesPage)
        || (asks("edit") && !!published(turn, call));
    case "page_edit": case "artifact_react_update": case "artifact_react_patch": return (asks("edit", "publish") && (asks("page") || !foreign(turn, JSON.stringify(input)))) || texts.some(makesPage);
    case "doc_live_edit": return asks("edit", "make", "note") && (texts.some((t) => targetNamed(String(input.doc ?? "?"), normalize(t))) || !foreign(turn, String(input.replace ?? "")));
    case "group_note_save": case "site_note_save": { const text = String(input.text ?? ""); return (asks("remember", "note") && !foreign(turn, text)) || ownWords(turn, text); }
    case "memory_save": { const text = String(input.text ?? ""); return asks("remember") || (asks("note") && !foreign(turn, text)) || ownWords(turn, text); }
    case "routine_create": return asks("when") && !foreign(turn, String(input.prompt ?? ""));
    case "routine_update": return asks("when", "edit") && !foreign(turn, String(input.prompt ?? ""));
    // Its own instructions and the profile every bot reads: any word for a change, but nothing in it that came from elsewhere.
    case "self_update": case "profile_update": { const text = newLines(turn, call.name, input); return (asks("edit", "remember", "learn") && !foreign(turn, text) && !copied(turn, text)) || ownWords(turn, text); }
    case "file_public_link": { const file = String(input.path ?? "").split("/").at(-1) ?? ""; return asks("publish") || (!!file && texts.some((t) => t.toLowerCase().includes(file.toLowerCase()))); }
    case "contact_details": return asks("send", "fill") || texts.some((t) => targetNamed(String(input.card ?? "?"), normalize(t)));
    // A report steers no one unless it brings an address or a number of its own.
    case "mission_board_post": return !foreign(turn, String(input.text ?? ""));
    case "skill_save": return asks("learn") && !foreign(turn, JSON.stringify(input));
    case "bot_message": case "room_post":
      return answers(turn, call) || texts.some((t) => targetNamed(String(input.bot ?? input.room ?? "?"), normalize(t)));
    case "helper_start": case "task_start": case "helper_message": {
      const text = String(input.goal ?? input.message ?? "");
      return (asks("help") && !foreign(turn, text)) || passesOn(turn, text);
    }
    case "api_send":
      return asks("send", "edit", "make") && targetNamed(String(input.connector ?? "?"), normalize(words.map((w) => w.text).join("\n")));
  }
  const name = turn.remote.get(call.name)?.remoteName ?? call.name;
  return texts.some((t) => ground(name, { ...input, [QUOTE_ARG]: t }, words).status === "ok");
}
