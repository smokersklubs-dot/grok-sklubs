import { normalize } from "./grounding.js";

/**
 * What the owner's words say of putting something online: they ask for it, they refuse it (or want it private, or want
 * to see it first), or say nothing about it. Told part by part, and the last part that speaks of it stands: « la page
 * n'est pas en ligne, publie-la » asks, « prépare la page mais ne la publie pas encore » refuses. A word that is only
 * near (« l'article publié hier », « transports publics », « je partage ton avis », « la réunion est en ligne ») says
 * nothing. When in doubt a refusal wins: it only means that the owner is asked.
 */
/** The parts of a message. Words that link them in one language and mean something else in another are not here (« ma », « e », « y »). */
const PARTS = /[.!?;:,\n()…。！？；：，、،؛؟।]+|\s(?:mais|puis|but|then|and|pero|aber|sondern|und|però|porém|और|लेकिन|पर)\s/giu;

// ── The verbs ───────────────────────────────────────────────────────────────
const MAKE = "rends?|rendre|rendez|mets?|mettre|mettez|passe[rz]?|fai[st]?|faire|fammi|soit|make|making|set|turn|go|get|pon(?:er|la|lo)?|hacer|haz(?:la|lo)?|vuelve|sea|mach(?:e|en)?|stell(?:e|en)?|schalte|rendi(?:la|lo)?|rendere|metti(?:la|lo)?|torn[ae]r?|deix[ae]|coloque|coloca|faca|faz(?:er)?|cree[rz]?|creer|create|build|crea|crie|cria";
/** « publie », « publish »: the verb. « public », « publique » are a word for how a page is: they need a verb before them. */
const PUBLISH = new RegExp(`(?<= )(?:(?:re)?publi(?:e[rzs]?|ons|eras?)(?:-[a-z-]+)?|publish(?:ing)?|(?:get|have|want|needs?|be) (?:it |this |that |them |the [\\w-]+ |my [\\w-]+ )?(?:to be )?(?:published|shared|public)|go live|(?<![ '](?:pagina|opinion[e]?|salud|sanita|sanidad|saude|administracion|amministrazione|administracao|funcion|deuda|escuela|scuola|escola|empresa|vida|seguridad|una|uma|spesa|cosa) )public(?:a|ar|arla|arlo|ala|alo|alas|alos|anos|adla|adlo|a-a|a-o|ue-a|ue-o)|publi(?:que|ca) (?:a|o|la|el|isso|esta|essa|este|esse|as|los|las)|veroffentlich(?:e|en|st)?|zu veroffentlichen|(?:wird|werden|soll|sollen|will|mochte) (?:[\\w-]+ ){0,4}veroffentlicht|(?<![ '](?:pagina|opinione|sanita|amministrazione|scuola|spesa|cosa|una|la|vita|figura) )pubblic(?:a(?:re|la|lo|le|li|rla|rlo)?|hi|hiamo)|deplo(?:y|ie|yer|yez|yes)|desplieg(?:a|ue)[a-z]*|implante?)(?= )|(?<= )(?:${MAKE})(?: |-)(?:[^ ]+ ){0,6}(?:en )?(?:public|publics|publique|publiques|publico|publicos|publicas?|pubblic[oa]|offentlich|accessibles? (?:a tous|a tout le monde|au public)|visibles? (?:par tous|par tout le monde|de tous))(?= )`, "g");
/** « partage », « share », « teile »: not the noun (« le partage », « our market share », « die Teile »). */
const SHARE = new RegExp(`(?<!(?: (?:le|il|elle|ils|elles|du|un|ce|de|en|je|au|mon|son|market|the|an?|our|my|your|his|her|their|its|fair|per|of|each|equal|i|we|this|what|largest|stock|die|der|welche|einige|alle|mehrere|diese|viele|beide|zwei|drei|io|eu|yo)) )(?<= )(?:partage(?:r|z|s|ons)?(?:-[a-z-]+)?|share|sharing|compart(?:e|ir|elo|ela|irlo|irla|ilo|ila)|teile?n?|condivid[aeio](?:re|la|lo|mo)?|compartilh[a-z-]*)(?= )(?! (?:(?:moi|me|us|with me|mir|avec moi) )?(?:(?:ton|tes|votre|vos|mon|son|cet|your|tu|deine?|il|tuo|a|sua) )?(?:l')?(?:avis|opinions?|idees?|ideas?|points?|ressenti|experience|analyse|reflexion|thoughts?|views?|feedback|screen|ecran|meinung|parere)(?= ))`, "g");
/** « mets-la en ligne », « put the menu online »: with what goes there, which a meeting, a lesson or an order does not. */
const EVENT = "(?:reunions?|rdv|rendez-vous|cours|formations?|visio[a-z]*|appels?|entretiens?|seances?|webinaires?|webinars?|conferences?|conferencias?|reservations?|paiements?|commandes?|achats?|examens?|permis|meetings?|calls?|class(?:es)?|lessons?|courses?|sessions?|interviews?|orders?|payments?|trainings?|appointments?|bookings?|events?|tests?|exams?|shopping|clases?|curso|cita|llamada|pago|pedido|compra|besprechung|termin|unterricht|kurs|bestellung|zahlung|riunion[ei]|lezion[ei]|corso|appuntamento|pagamento|ordine|acquisto|reuniao|aula|consulta|chamada|prova|a jour)";
const free = `(?:(?!${EVENT} )[^ ]+ ){0,8}?`;
const PRONOUN = "(?:l[ae]s?|ca|cela|tout|celle-ci|celui-ci)";
const NOUN = "(?:pages?|sites?|webs?|landing|quiz|sondages?|formulaires?|tableaux?|portfolio|menus?|cv|jeux?|affiches?|blog|boutique|catalogue|rapports?|presentations?|version|brouillon|articles?|annonces?)";
const ONLINE = new RegExp([
  `(?<= )(?:re)?(?:mets?|mettre|mettez)[ -]${free}en ligne(?= )`, `(?<= )(?:passe[rz]?|poste[rz]?)(?:[ -]${PRONOUN}| (?:(?!${EVENT} )[^ ]+ ){0,4}?${NOUN}(?: (?!${EVENT} )[^ ]+){0,3}?) en ligne(?= )`,
  `(?<= )(?:fai[st]|faire|lance[rz]?|prepare[rz]?|procede[rz]?|passe[rz]? a|veux|voudrais?|pour|go pour) (?:[^ ]+ ){0,2}mise en ligne(?= )`, `(?<= )heberge[rsz]?[- ](?:l[ae]s?|ca|cela|ce|cet|cette|mon|ma|mes|notre|tout)(?= )`,
  `(?<= )(?:put|get|make|bring|push|take|set|have|want) ${free}(?:online|live)(?= )`, `(?<= )host(?:ing)? (?:it|this|that|them|the|my|our)(?= )`,
  `(?<= )(?:pon(?:lo|la|er|erla|erlo)?|sube|subir|subirla|subirlo|cuelga|colgar) ${free}en linea(?= )`, `(?<= )(?:subelo|subela|cuelgalo|cuelgala|alojalo|alojala)(?= )`,
  `(?<= )(?:stelle?n?|bringe?n?|setze?n?|nimm|schalte) ${free}(?:online|ins netz)(?= )`, `(?<= )(?:sie|es|die (?:web)?seite|das|ihn) (?:[^ ]+ )?(?:online (?:stellen|bringen|setzen|schalten)|ins netz stellen)(?= )`, `(?<= )hoste?n? (?:es|sie|die|das|den|meine|meinen)(?= )`,
  `(?<= )(?:mett(?:i|ila|ilo|ere|erla|erlo)|caric(?:a|ala|alo)|manda|porta) ${free}online(?= )`, `(?<= )ospita(?:la|lo)(?= )`,
  `(?<= )(?:coloc(?:a|ar|a-l[ao])|coloque|coloque-[ao]|poe|ponha|bota|bote|sobe|suba|deixa) ${free}(?:no ar|online)(?= )`, `(?<= )hosped(?:a|e|ar) (?:a|o|isso|essa|esse|minha|meu)(?= )`,
].join("|"), "g");
/** Scripts that do not space their words the same way: the words themselves. */
const FAR = /发布|上线|公开|分享|放到网上|放到网络上|挂到网上|放上网|挂上网|托管|公開|共有|ネットに上げ|ネットにあげ|ホストし|ウェブに|デプロイ|(?:^|\s)[وف]?[اتأن]نشر|نشر(?:ها|ه|\s+ال)|شارك|على الإنترنت|على الانترنت|استضف|استضافة|प्रकाशित|साझा|ऑनलाइन कर|ऑनलाइन डाल|ऑनलाइन लगा|होस्ट कर/;

// ── What turns them into a refusal ──────────────────────────────────────────
/** « n'oublie pas de la publier » asks for it. */
const FORGET = / (?:n'(?:oubli|hesit|attend)[a-z]* pas|n'oubli[a-z]* (?:surtout )?pas|ne (?:tarde|manque)[a-z]* pas|(?:don't|do not|dont) (?:forget|hesitate|wait)|no (?:te )?(?:olvid|dud)[a-z]*|vergiss nicht|zogere nicht|non (?:dimentic|esit)[a-z]*|nao (?:se )?(?:esquec|hesit)[a-z]*)(?= )/g;
const FAR_FORGET = /(?:不要忘|别忘)[了记]?|忘れず|忘れないで|لا تنس[ىَ]?|(?:मत|न) भूल\S*|भूलना मत/g;
/** Before the verb, anywhere in its part. */
const NOT = / (?:ne|n'[^ ]+|pas|jamais|evite[rz]?|interdi[a-z]*|inutile|don't|dont|do not|doesn't|didn't|not|never|won't|shouldn't|can't|cannot|mustn't|avoid|stop|no(?! (?:ar|site|meu|seu|nosso|blog|facebook|instagram|linkedin) )|nunca|evita[r]?|tampoco|nicht|kein[a-z]*|nie|niemals|non|nao|evite)(?= )/;
/** Right before it: « sans la publier », « avant de publier », « before you publish it ». */
const FIRST = / (?:sans|avant (?:de|d'|que)|before|without|sin|antes de(?: que)?|ohne|bevor|vor dem|senza|prima (?:di|che)|sem)(?: [^ ]+){0,2} $/;
/** After it: « publie pas », « veröffentliche sie nicht ». */
const AFTER = /^(?:(?:-[a-z]+)*(?: l[ae]s?)? (?:pas|jamais|rien)(?= )|.* (?:nicht|kein[a-z]*|niemals)(?= ))/;
const FAR_NOT = /不要|不想|不用|不能|不可|不|别|別|勿|ないで|しない|せず|ずに|なしで|まだ|(?:^|\s)(?:لا|لن|دون|بدون|ليس)(?=\s)|(?:^|\s)(?:मत|नहीं|न|बिना)(?=\s|$)/;
/** « pas tout de suite », « not yet », alone in its part. */
const LATER = / (?:pas (?:encore|maintenant|tout de suite|avant|aujourd'hui|de suite)|not (?:yet|now|before|today)|todavia no|aun no|ahora no|noch nicht|nicht jetzt|non (?:ancora|ora|adesso|subito)|(?:nao )?ainda nao|agora nao)(?= )/;
const FAR_LATER = /先不|先别|暂时不|まだ|ليس (?:الآن|بعد)|अभी (?:नहीं|मत)/;
/** « la page n'est pas en ligne »: how things are, no refusal. */
const STATE = / (?:n'(?:est|etait)(?: elle| il)? (?:pas|plus)(?: encore)?(?! (?:a|au|destine[a-z]*) )|ne sont pas|isn't|isnt|aren't|wasn't|(?:is|are|was) not(?! to )|no esta(?:ba|n)?|non e'?|nao esta|(?:ist|sind|war) (?:[^ ]+ ){0,3}nicht)(?= )/;

// ── Private ─────────────────────────────────────────────────────────────────
const PRIVATE = new RegExp([
  "(?<= )(?:pages?|sites?|webs?|quiz|sondages?|formulaires?|tableaux?|tableau de bord|rapports?|portfolio|versions?|pagina|sitio|seite|sito|lien|acces|mode)(?: web| internet)? (?:prive[es]*|private?|priva(?:da|do|ta|to)|confidentiel(?:le)?)(?= )",
  "(?<= )private?[nrsm]? (?:[^ ]+ )?(?:pages?|sites?|website|webseite|seite|dashboard|report|form|version|link)(?= )",
  "(?<= )(?:garde[rz]?|reste[rz]?|laisse[rz]?|mets?|rends?|passe[rz]?|keep|stay|leave|make|set|soit|manten(?:la|lo)?|deja(?:la|lo)?|halte?|lass|lasse|bleibt?|tien(?:i|ila|ilo)|lascia(?:la|lo)?|mantenha|mantem|deixe?a?)(?:-[a-z]+)? (?:[^ ]+ ){0,4}?(?:prive[es]*|private?|priva(?:da|do|ta|to)|confidentiel(?:le)?|pour moi)(?= )",
  "(?<= )(?:en prive|in private|en privado|in privato|em privado|privat halten)(?= )",
  "(?<= )(?:(?:juste|rien que|uniquement|seulement|que) pour moi|pour moi (?:seule?|uniquement|seulement)|(?:just|only) for me|for (?:me only|my eyes)|solo para mi|nur fur mich|solo per me|(?:so|apenas|somente) para mim)(?= )",
].join("|"));
const FAR_PRIVATE = /私密|私人|仅自己|只给我|只有我|非公開|自分だけ|私だけ|(?:صفحة|موقع\S*) خاص|لي (?:فقط|وحدي)|निजी|प्राइवेट|सिर्फ़? मेरे/;

/** « l'article publié hier », « une fois partagée »: said of something, unless the part begins with it (a slip for « publie »). */
const DONE = /^(?:re)?(?:publi|partag|d[ée]ploy)é(?:e?s?)$/i;

/** With a « no », what need not be a verb: « je ne veux pas que ce soit public », « rien en ligne ». */
const SPOKEN = / (?:publi|partag|shar(?:e|ing)|veroffentlich|pubblic|condivid|compart|en ligne |online |en linea |no ar )/;

function part(raw: string): boolean | null {
  const text = raw.normalize("NFC");
  if (FAR_PRIVATE.test(text)) return false;
  if (FAR.test(text)) return !(FAR_NOT.test(text.replace(FAR_FORGET, "")) || FAR_LATER.test(text));
  const words = text.split(/\s+/).filter(Boolean).filter((w, i) => !i || !DONE.test(w.replace(/[^\p{L}]+/gu, ""))).map((w) => w.replace(/^públic[ao]/i, "publico"));
  const n = ` ${normalize(words.join(" "))} `.replace(FORGET, " ");
  if (PRIVATE.test(n)) return false;
  if (STATE.test(n)) return null;
  const last = [PUBLISH, SHARE, ONLINE].flatMap((re) => [...n.matchAll(re)]).sort((a, b) => a.index - b.index).at(-1);
  if (!last) return LATER.test(n) || (NOT.test(n) && SPOKEN.test(n)) ? false : null;
  const end = last.index + last[0].length;
  return !(NOT.test(n.slice(0, end + 1)) || FIRST.test(n.slice(0, last.index)) || AFTER.test(n.slice(end)) || LATER.test(n));
}

/** What is asked stands at one end of a long message; what is pasted in it asks for nothing. */
const ends = (text: string) => (text.length > 8000 ? `${text.slice(0, 4000)}\n${text.slice(-4000)}` : text);
export const parts = (text: string): string[] => ends(text).split(PARTS).filter((p) => p.trim());
export const sentences = (text: string): string[] => ends(text).split(/(?<=[.!?。！？؟।])(?=\s|[^\u0000-\u024f])|\n/).filter((p) => p.trim());
/** « ne fais pas », « don't », « nicht »: whether a part of a message says no (« n'oublie pas de » does not). */
export function refuses(part: string): boolean {
  const n = ` ${normalize(part)} `.replace(FORGET, " ");
  return NOT.test(n) || / (?:sans|without|sin|ohne|senza|sem) (?:faire|creer|publier|making|creating|hacer|fare|fazer) /.test(n) || (/[^\u0000-\u024f]/.test(part) && FAR_NOT.test(part.normalize("NFC").replace(FAR_FORGET, "")));
}

/** Whether a part of a message refuses what these verbs (normalized) ask for: a « no » before the first of them, or right after it. Null: none is in it. */
export function saysNoTo(part: string, verbs: string[]): boolean | null {
  const n = ` ${normalize(part)} `;
  const ends = verbs.flatMap((v) => { const at = n.indexOf(/^[a-z]/.test(v) ? ` ${v} ` : v); return at < 0 ? [] : [at + v.length + 1]; });
  if (!ends.length) return null;
  if (/[^\u0000-\u024f]/.test(n)) return refuses(part);
  const end = Math.min(...ends);
  return refuses(n.slice(0, end)) || /^ (?:l[ae]s? )?(?:pas|jamais|rien) | (?:nicht|kein[a-z]*) /.test(n.slice(end));
}

/** What a message says of putting something online: true, asked for; false, refused; null, nothing. */
export const wantsOnline = (text: string): boolean | null => parts(text).reduce<boolean | null>((said, one) => part(one) ?? said, null);
