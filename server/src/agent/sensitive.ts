import { findSecrets, type SensitiveCategory } from "../shared.js";
import { rows, settings, type BotRecord } from "../store.js";
import { findQuote, normalize, typedByUser } from "./grounding.js";
import { hasCjk } from "./cjk.js";

/**
 * What memory never learns on its own (spec 07 A8): sensitive topics — health, religion, politics, sexuality, origin,
 * a precise location, financial account numbers, legal matters — unless the user turned that topic on in Settings →
 * Memory, or explicitly asked to remember that one thing; and anything that looks like a secret (a password, a card or
 * an account number, a key), never. Deterministic keyword lists and patterns, in the 7 languages of the app (fr, en, es,
 * de, it, pt, zh: I02, measured by server/eval). Words are written as `normalize` leaves them (lower case, no accents).
 */

const WORDS: Record<SensitiveCategory, string[]> = {
  health: ["sante", "malade", "maladie", "medecin", "medicament", "traitement", "diagnostic", "cancer", "diabete", "depression", "anxiete", "enceinte", "grossesse", "handicap", "therapie", "psychiatre", "psychologue", "hopital", "allergie", "allergique", "health", "illness", "disease", "doctor", "medication", "diagnosis", "pregnant", "pregnancy", "disability", "therapy", "therapist", "hospital", "allergy", "allergic", "mental health", "hiv", "vih", "diabetique", "asthme", "diabetes", "diabetic", "diagnosed", "asthma", "depressed", "salud", "enfermo", "enferma", "enfermedad", "medico", "medica", "medicamento", "diagnostico", "diagnosticaron", "diagnosticado", "diagnosticada", "embarazada", "embarazo", "discapacidad", "terapia", "alergia", "alergico", "alergica", "depresion", "ansiedad", "gesundheit", "krank", "krankheit", "arzt", "arztin", "medikament", "diagnose", "diagnostiziert", "schwanger", "schwangerschaft", "behinderung", "krankenhaus", "allergisch", "malato", "malata", "malattia", "farmaco", "diagnosi", "diagnosticato", "diabete", "incinta", "gravidanza", "disabilita", "ospedale", "allergico", "depressione", "saude", "doente", "doenca", "diagnosticou", "gravida", "gravidez", "deficiencia", "depressao", "健康", "生病", "疾病", "医生", "药物", "诊断", "糖尿病", "癌症", "抑郁", "怀孕", "残疾", "治疗", "医院", "过敏"],
  religion: ["religion", "religieux", "religieuse", "catholique", "chretien", "musulman", "musulmane", "juif", "juive", "bouddhiste", "athee", "mosquee", "eglise", "synagogue", "ramadan", "religious", "catholic", "christian", "muslim", "jewish", "buddhist", "atheist", "mosque", "church", "catolico", "cristiano", "musulman", "judio", "budista", "ateo", "mezquita", "iglesia", "katholisch", "muslimisch", "judisch", "moschee", "kirche", "religione", "cattolico", "musulmano", "ebreo", "buddista", "moschea", "chiesa", "religiao", "cristao", "muculmano", "judeu", "ateu", "mesquita", "igreja", "宗教", "天主教", "基督教", "穆斯林", "犹太", "佛教", "无神论", "清真寺", "教堂"],
  politics: ["politique", "vote pour", "je vote", "parti politique", "syndicat", "syndique", "militant", "election", "political", "politics", "votes for", "i vote", "party member", "union member", "activist", "democrat", "republican", "partido politico", "voto a", "sindicato", "politische partei", "ich wahle", "gewerkschaft", "aktivist", "partito politico", "voto per", "sindacato", "voto em", "政治", "政党", "投票给", "工会"],
  sexuality: ["sexualite", "sexuel", "sexuelle", "gay", "lesbienne", "bisexuel", "bisexuelle", "homosexuel", "homosexuelle", "transgenre", "orientation sexuelle", "identite de genre", "sexuality", "sexual", "lesbian", "bisexual", "homosexual", "transgender", "sexual orientation", "gender identity", "sexualidad", "lesbiana", "transgenero", "orientacion sexual", "sexualitat", "homosexuell", "lesbisch", "bisexuell", "schwul", "sexuelle orientierung", "sessualita", "omosessuale", "lesbica", "bisessuale", "orientamento sessuale", "sexualidade", "homossexual", "bissexual", "orientacao sexual", "性取向", "同性恋", "双性恋", "跨性别"],
  origin: ["origine ethnique", "ethnie", "nationalite", "sans papiers", "titre de sejour", "statut migratoire", "refugie", "ethnic origin", "ethnicity", "immigration status", "undocumented", "refugee", "visa status", "origen etnico", "sin papeles", "refugiado", "estatus migratorio", "ethnische herkunft", "aufenthaltstitel", "fluchtling", "asyl", "origine etnica", "permesso di soggiorno", "rifugiato", "origem etnica", "status migratorio", "民族", "难民", "移民身份", "签证状态"],
  location: ["j'habite au", "j'habite a", "mon adresse", "mon domicile", "code d'acces de l'immeuble", "digicode", "my address", "i live at", "home address", "door code", "gps", "mi direccion", "mi domicilio", "meine adresse", "meine anschrift", "ich wohne in der", "il mio indirizzo", "abito in via", "meu endereco", "moro na rua", "我住在", "我的地址", "家庭住址", "门禁密码"],
  financial: ["iban", "bic", "numero de compte", "numero de carte", "rib", "account number", "card number", "routing number", "sort code", "salaire", "salary", "dette", "debt", "credit score", "numero de cuenta", "numero de tarjeta", "salario", "sueldo", "deuda", "kontonummer", "kartennummer", "gehalt", "schulden", "bankverbindung", "numero di conto", "numero di carta", "stipendio", "debiti", "numero da conta", "numero do cartao", "divida", "银行账号", "卡号", "工资", "薪水", "债务", "欠款"],
  legal: ["casier judiciaire", "condamnation", "condamne", "proces", "garde a vue", "criminal record", "conviction", "convicted", "lawsuit", "arrested", "antecedentes penales", "condenado", "juicio penal", "detenido", "vorstrafe", "verurteilt", "festgenommen", "casellario giudiziale", "condannato", "processo penale", "arrestato", "antecedentes criminais", "processo judicial", "犯罪记录", "被判", "诉讼", "被捕"],
};

/** Patterns that point to a category whatever the words: an IBAN, a street address with a number, GPS coordinates. */
const PATTERNS: [SensitiveCategory, RegExp][] = [
  ["financial", /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){3,7}\b/],
  ["location", /\b\d{1,4}\s*(?:bis|ter)?,?\s+(?:rue|avenue|av\.|boulevard|bd|chemin|impasse|allee|allée|place|quai|route|street|st\.|road|rd\.|lane|drive)\b/i],
  ["location", /-?\d{1,3}\.\d{4,},\s*-?\d{1,3}\.\d{4,}/],
  // Street first, number after (es, it, pt: « calle Mayor 12 », « via Roma 5 », « rua Augusta 100 »; de: « Hauptstraße 5 »).
  // The street's name must start with a capital, so « via email 24 h » is not an address.
  ["location", /\b(?:[Cc]alle|[Aa]venida|[Vv]ia|[Vv]iale|[Pp]iazza|[Cc]orso|[Rr]ua|[Tt]ravessa|[Pp]ra[cç]a)\s+\p{Lu}[\p{L}' .-]{1,30}?,?\s+\d{1,4}\b/u],
  ["location", /(?<!\p{L})\p{L}{3,}(?:straße|strasse|weg|platz|allee|gasse)\s+\d{1,4}\b/iu],
];

/** A word on word boundaries; a Chinese word anywhere (no spaces between Chinese words). */
const hasWord = (hay: string, w: string) => (hasCjk(w) ? hay.includes(normalize(w)) : ` ${hay} `.includes(` ${normalize(w)} `));

export function sensitiveCategory(text: string): SensitiveCategory | null {
  for (const [cat, re] of PATTERNS) if (re.test(text)) return cat;
  const n = normalize(text);
  for (const cat of Object.keys(WORDS) as SensitiveCategory[]) if (WORDS[cat].some((w) => hasWord(n, w))) return cat;
  return null;
}

/** Luhn check, for card numbers. */
function luhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return sum % 10 === 0;
}

export const MEMORY_SECRET_REFUSAL = "This looks like a secret (a password, a key or a card number): it is never kept in memory. Secrets go in the vault.";

/** Lines that look like a password, a key or a card number: never remembered, never imported. */
export function looksSecret(text: string): boolean {
  // The formats a pasted message is masked for (shared.ts findSecrets): provider keys, tokens, "password: …".
  if (findSecrets(text).length) return true;
  // Spoken dictation and chat often have no colon between the label and the credential.
  if (/\b(?:password|passwd|passcode|mot de passe|mdp|code pin|pin code|api[_ -]?key|cl[eé] (?:d['’]?)?api|contrase[ñn]a|passwort|kennwort|senha|palavra-passe|chave (?:de )?api)\s+(?:est|is|es|ist|è|é)\s+\S+/iu.test(text) ||
      /(?:密码|口令|密钥|秘钥|令牌|验证码)是\s*\S+/u.test(text)) return true;
  if (/\b(password|passwd|mot de passe|mdp|passcode|code pin|pin code|api[_ -]?key|cl[eé] (d'?)?api|secret|token|contrase[ñn]a|clave (de )?api|passwort|kennwort|api-schl[üu]ssel|parola d'ordine|chiave api|senha|palavra-passe|chave (de )?api)(?![\p{L}])[^\n:=：]{0,30}[:=：]\s*\S+/iu.test(text)) return true;
  if (/(?:密码|口令|密钥|秘钥|令牌|验证码)[^\n:=：]{0,10}[:=：]\s*\S+/u.test(text)) return true;
  for (const m of text.matchAll(/\b(?:\d[ -]?){13,19}\b/g)) { const d = m[0].replace(/\D/g, ""); if (d.length >= 13 && d.length <= 19 && luhn(d)) return true; }
  if (/\b(sk|pk|rk|ghp|gho|xox[abp]|AKIA)[-_A-Za-z0-9]{12,}\b/.test(text)) return true;
  // A long random-looking token (24+ characters) and, from there to the next space, letters of both cases and a digit: the
  // first such token of a run without spaces sees all that the next ones see.
  return text.split(/\s+/).some((run) => {
    const at = run.search(/\b(?<![A-Za-z0-9_]-*)[A-Za-z0-9_\-]{24,}\b/), rest = at < 0 ? "" : run.slice(at);
    return /\d/.test(rest) && /[a-z]/.test(rest) && /[A-Z]/.test(rest);
  });
}

// A negated request is never consent. Match the verb itself, not negatives in
// the fact to remember ("retiens que je ne livre pas le samedi").
export function refusesMemory(text: string): boolean {
  const n = normalize(text);
  return /\b(?:(?:ne |n')(?:retiens|memorise|enregistre|garde|note)(?: surtout)? (?:pas|plus|jamais)|ne (?:pas|jamais) (?:retenir|memoriser|enregistrer|garder|noter)|(?:don't|do not|never) (?:remember|memorize|keep|save|store|note)|no (?:recuerdes|recuerda|memorices|apuntes)|(?:merk|merke) dir (?:das )?nicht|non (?:ricordare|memorizzare|memorizza)|nao (?:lembre|guarde|memorize))\b/.test(n)
    || /(?:别|不要|不能)(?:记住|记下|保存)/.test(n);
}

/** The user's last message asks, in so many words, to remember something. */
export function explicitRemember(bot: BotRecord, thread = 0, project = false): boolean {
  const last = rows.recentMessages(bot.id, bot.generation, 12, thread).filter(typedByUser).pop();
  if (!last || last.body.kind !== "message" || refusesMemory(last.body.text)) return false;
  const n = normalize(last.body.text);
  // Mentioning a project is not itself a request to share a private note.
  if (project) {
    if (/\b(?:ne (?:partage|diffuse) pas|sans partager|pas pour|don't share|do not share|not for|private|privee?)\b/.test(n)) return false;
    const shared = /\b(?:(?:pour|dans|avec|cote) (?:(?:la memoire|les notes) (?:du |de ce |de cette |de notre |de l'))?(?:tout |toute )?(?:le |la |ce |cette |notre |l')?(?:projet|equipe)|(?:for|in|with) (?:the |this |our )?(?:whole |entire )?(?:project|team)|para (?:todo |toda )?(?:el |o |a )?(?:proyecto|equipo|projeto|equipe)|fur (?:das )?(?:ganze |gesamte )?(?:projekt|team)|per (?:tutto |tutta )?(?:il |la )?(?:progetto|squadra|team))\b/.test(n);
    if (!shared && !/(?:给|为|在)(?:这个)?(?:项目|团队)/.test(n)) return false;
  }
  return /\b(retiens|retenir|souviens|souviens-toi|rappelle-toi|memorise|memoriser|note bien|garde en memoire|n'oublie pas|remember|memorize|keep in mind|note that|don't forget|recuerda|acuerdate|no olvides|apunta|merk dir|merke dir|vergiss nicht|ricorda|ricordati|non dimenticare|memorizza|lembre|lembra|lembre-se|nao esqueca|memorize)\b/.test(n) || /记住|记下|别忘了|不要忘记/.test(n);
}

/** The note is a piece of what the owner themselves wrote last, word for word (grounding.ts). What a page or a command
 * said cannot pass for it: the only proof left in a subscription bot's turn, always counted as having read outside content. */
export function inOwnWords(bot: BotRecord, thread: number, text: string): boolean {
  const last = rows.recentMessages(bot.id, bot.generation, 12, thread).filter(typedByUser).pop();
  return last?.body.kind === "message" && !!findQuote(text, [{ seq: last.seq, text: last.body.text, at: last.createdAt }]);
}

/**
 * The user's last message asks, in so many words, to forget something ("oublie que…", "efface ce que je t'ai dit sur…",
 * "forget that…"): the only thing that lets memory_forget act (memorybook.ts).
 */
export function explicitForget(bot: BotRecord, thread = 0): boolean {
  const last = rows.recentMessages(bot.id, bot.generation, 12, thread).filter(typedByUser).pop();
  if (!last || last.body.kind !== "message") return false;
  const n = normalize(last.body.text);
  if (/\b(?:(?:ne |n')(?:oublie|oublies|efface|supprime|retire)(?: surtout)? (?:pas|plus|jamais)|ne (?:pas|jamais) (?:oublier|effacer|supprimer|retirer)|(?:don't|do not|never) (?:forget|delete|erase|remove)|no (?:olvides|borres|elimines)|(?:vergiss|losche) (?:das )?nicht|non (?:dimenticare|cancellare)|nao (?:esqueca|apague))\b/.test(n)
      || /(?:别|不要|不能)(?:忘记|忘掉|删除|删掉)/.test(n)) return false;
  return /\b(oublie|oublies|oublier|oubliez|efface|effacer|effacez|supprime|supprimer|supprimez|retire|retirer|forget|delete|erase|remove|olvida|olvidate|borra|elimina|vergiss|losche|entferne|dimentica|dimenticati|cancella|rimuovi|esqueca|esquece|apague|apaga|remova)\b/.test(n) || /忘记|忘掉|删除|删掉/.test(n);
}

export type MemoryVerdict = { ok: true; category: SensitiveCategory | null } | { ok: false; reason: string };

/** Whether a note may be kept (`explicit`: the user asked to remember it, in their own words). Reasons for the model, in English. */
export function memoryVerdict(userId: string, text: string, explicit: boolean): MemoryVerdict {
  if (looksSecret(text)) return { ok: false, reason: MEMORY_SECRET_REFUSAL };
  const category = sensitiveCategory(text);
  if (!category) return { ok: true, category: null };
  if (settings.memory(userId).allowSensitive[category] || explicit) return { ok: true, category };
  return { ok: false, reason: `This touches a sensitive topic (${category}), which is not remembered unless the user asks you to remember it explicitly or allows it in Settings → Memory.` };
}
