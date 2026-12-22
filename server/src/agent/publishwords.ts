import { normalize } from "./grounding.js";

/**
 * What the owner's words say of putting something online: they ask for it, they refuse it (or want it private, or want
 * to see it first), or say nothing about it. Read part by part, and the last part that speaks of it stands: « la page
 * n'est pas en ligne, publie-la » asks, « prépare la page mais ne la publie pas encore » refuses.
 *
 * A « no » counts for the verb it is said of, and for no other: « ne touche pas aux prix et publie la page » asks. So
 * only words that link the two (LINK) may stand between them. What is quoted, or pasted after « texte : », is for the
 * page and asks for nothing. A word that is only near (« l'article publié hier », « transports publics », « partagez vos
 * photos ») says nothing. These are words, not understanding: when they are not enough, the owner is asked.
 */
const any = (...lists: string[]) => `(?:${lists.join("|")})`;

/** The parts of a message. Words that link them in one language and mean something else in another are not here (« ma », « e », « y »). */
const PARTS = /\.(?!(?:pdf|docx?|xlsx?|pptx?|csv|png|jpe?g|webp|gif|mp[34]|zip|txt|md|html?)\b|\d)|[!?;:\n()…。！？；：，、،؛؟।]+|(?<!\bauf),(?!\s*(?:dass|daß|das)\s)|(?<!ningu[eé]m)\s(?:mais|puis|but|then|pero|aber|sondern|però|porém|लेकिन|पर)\s/giu;
/** What is asked stands at one end of a long message; what is pasted in it asks for nothing. */
const ends = (text: string) => (text.length > 8000 ? `${text.slice(0, 4000)}\n${text.slice(-4000)}` : text);
export const parts = (text: string): string[] => ends(text).split(PARTS).filter((p) => p.trim());
export const sentences = (text: string): string[] => ends(text).split(/(?<=[.!?。！？؟।])(?=\s|[^\u0000-\u024f])|\n/).filter((p) => p.trim());
const QUOTED = /«[^«»]*»|“[^“”]*”|„[^„“”]*[“”]|"[^"\n]*"|「[^「」]*」|『[^『』]*』|((?:^|[\s(])(?:textes?|text|texto|testo|contenus?|content|contenido|contenuto|titres?|title|slogan|phrase|légende|caption|inhalt)\s*:)[^\n]*/giu;
/** The owner's words, without what they quote or give to be written. */
const own = (text: string) => { const cut = ends(text).replace(QUOTED, (_, given?: string) => ` ${given ?? ""} `); return /[\p{L}]/u.test(cut) ? cut : ends(text); };
/** One word, one space: « publie-la » → « publie la », « n'est » → « n' est ». With a space at both ends. */
const flat = (text: string) => ` ${normalize(text).replace(/-/g, " ")} `.replace(/ (?:[cdjlmnst]|qu|jusqu|lorsqu)'(?=[^ ])/g, "$& ").replace(/ {2,}/g, " ");
const FAR_SCRIPT = /[^\u0000-\u024f\u1e00-\u2fff]/;

// ── A « no », and what it is said of ────────────────────────────────────────
const NO = any(
  "pas|jamais|ni|sans|evite[rz]?|arrete[rz]?|cesse[rz]?|refuse[rz]?|interdi[a-z]*|inutile|hors de question|trop tot|annule[rz]?|oublie[rz]?|renonce[rz]?",
  "don't|dont|do not|never|not|won't|shouldn't|mustn't|can't|cannot|couldn't|doesn't|didn't|avoid|stop|quit|without|refrain|forget|cancel|refuse|never mind|too early|too soon|hold off|no",
  "nunca|jamas|tampoco|nao e (?:para|pra|hora|preciso)|sin|evita[rz]?|evite|deja(?= de )|dejes|prohibido|olvidate|demasiado pronto|muy pronto|cancela[r]?|nao|sem|pare|para(?= de )|proibido|cedo demais|esqueca|esquece",
  "non(?= (?:la|lo|le|li|mi|ti|si|e|ancora|vogli[oa]|vorrei|deve|devi|puoi|serve|bisogna) )|mai(?= pubblic)|senza|smetti(?:la)?|vietato|dimentica(?:ti)?|troppo presto|annulla",
  "nicht|kein[a-z]*|nie|niemals|ohne|zu fruh|hor auf|verboten",
);
const LINK = any(
  "que|qu'|on|il|elle|ils|elles|de|d'|a|au|la|le|les|l'|lui|leur|me|m'|te|t'|se|s'|nous|vous|tu|j'|ca|cela|ceci|y|en|encore|tout|tous|toute|surtout|maintenant|aujourd'hui|etre|soit|soient|faille|faut|doive[sz]?|doi[st]|devoir|vouloir|sur|sure|certaine?|prete?s?|accord|besoin|envie|question|peine|moment|temps|utile|necessaire|oblige|autoris[a-z]*|permi[st]|pour|aller|va|essayer|commencer|immediatement|directement|trop|vite|ma|mon|mes|cette|ce|cet|page|site|du",
  "want|wanted|you|to|it|them|this|that|these|the|my|our|yet|just|be|been|being|get|getting|make|making|let|have|having|go|going|ahead|and|or|ever|please|need|needed|anyone|think|should|we|he|she|they|would|like|ready|website|start|try|trying|right|now|away|off|from|about|okay|ok|allowed|supposed|reason|time|put|putting|for|us|i|is|do|doing|publicly|immediately|today|tonight",
  "quiero|quisiera|lo|los|las|aun|todavia|debes?|debe|hay|hace|falta|puedes|vayas|vas|ir|sea|este|esta|necesit[a-z]+|necesari[oa]|ya|el|mi|pagina|sitio|web|quero|queria|voce|ainda|pode|deve|deves|precisa|seja|esteja|ja|agora|minha|meu|para|o|os|as|voglio|vorrei|ancora|ti|si|devi|puoi|sia|bisogna|serve|subito|ora|sito|mia|mio|che|di|li",
  "dass|das|du|sie|es|ihn|die|der|den|dem|seiten?|webseite|zu|noch|jetzt|mochte|will|soll|sollst|darfst|darf|bitte|schon|gleich|einfach|meine|wird|werden|ich|man|um|offentlich",
  "ou|oder|nor|publi[a-z]*|partag[a-z]*|shar(?:e|ing)|publish[a-z]*|post(?:ing)?|pubblic[a-z]*|condivid[a-z]*|compart[a-z]*|veroffentlich[a-z]*",
);
const CLITICS = "(?: (?:l[ae]s?|l'|me|m'|te|t'|se|s'|nous|vous|lui|leur|y|en)){0,3}";
const BEFORE_NO = new RegExp(` (?:${NO}(?: ${LINK}){0,9}|(?:ne|n')${CLITICS}) $`);
/** « avant de publier », « before you publish »: first something else; a refusal when it is for the owner to see or to say. */
const BEFORE_FIRST = new RegExp(` (?:avant|before|antes|bevor|vor|prima)(?: ${LINK}){0,5} $`);
const NOBODY = "(?:(?:avec|a) personne|(?:with|to) (?:nobody|no one|anyone)|(?:mit |an )?niemand[a-z]*|(?:con|a) nadie|(?:con|a) nessuno|(?:com|para) ninguem)";
const AFTER_NO = new RegExp(`^(?: (?:l[ae]s?|moi|nous|lo|il|isso))? (?:pas|jamais|rien|nothing|nada|niente|mai|ni)(?= )|^(?: (?!dass |wenn |weil |ob |und |aber |damit |nicht nur )[^ ]+){0,6}? (?:nicht(?! nur )|kein[a-z]*|niemals)(?= )|^(?: [^ ]+){0,5}? ${NOBODY}(?= )`);
/** « n'oublie pas de la publier » asks for it; so does « tu n'as pas besoin de mon accord pour publier ». */
const FORGET = new RegExp(` ${any(
  "n' (?:oubli|hesit|attend)[a-z]* (?:surtout )?pas(?: (?:mon|que|ma) (?:accord|feu vert|j'|je|validation)[^ ]*)?|ne (?:tarde|manque)[a-z]* pas",
  "(?:pas|plus) (?:besoin|la peine) (?:de |d' |que )*(?:me |m' |je |j' )?(?:demander?|attendre?|valider?|ton|mon|accord|autorisation|permission)(?: (?:mon |l' |ma |ton )?(?:accord|avis|permission|autorisation|validation))?(?: avant de?| avant d')?",
  "ne me demande pas(?: (?:la |l' |mon )?(?:permission|autorisation|accord|avis))?(?: avant de?)?|sans (?:me |m' )?(?:demander|attendre|prevenir)(?: (?:mon |ma |l' )?(?:accord|avis|permission|validation))?|(?:ca |cela )?ne me (?:derange|gene) pas|pas d' objection",
  "(?:don't|do not|dont) (?:forget|hesitate|wait|worry)(?: (?:for (?:me|my [a-z]+)))?|(?:don't|no|not) need (?:to (?:ask|wait|check)(?: (?:me|first))?|my [a-z]+)(?: (?:before|to)(?: you)?)?|without (?:asking|waiting|checking)(?: (?:me|for me|with me))?|don't (?:ask|mind)(?: me)?(?: (?:before|if|that)(?: you)?)?",
  "no (?:te )?(?:olvid|dud)[a-z]*|no me preguntes(?: mas)?|sin preguntar(?:me)?|no me importa|vergiss nicht|zogere nicht|ohne (?:mich )?zu fragen|non (?:dimentic|esit)[a-z]*|senza chieder(?:e|mi)|nao (?:se )?(?:esquec|hesit)[a-z]*|sem (?:me )?perguntar",
)}(?= )`, "g");
/** « non » is « no » in Italian, but « non, publie-la » is French. */
const ITALIAN = /^(?:pubblic|condivid|mett|rend|carica|ospit|mand|invi|far|cre|scriv)[a-z]*(?: |$)/;
/** Whether a « no » is said of the verb that stands between these two pieces of a flat text. */
const governed = (before: string, after: string, verb = "") => BEFORE_NO.test(before) || (/ non $/.test(before) && ITALIAN.test(verb)) || (BEFORE_FIRST.test(before) && LOOKS.test(before)) || AFTER_NO.test(after);
/** To see, to say, to wait: the owner wants their word in it. */
const LOOKS = new RegExp(` ${any(
  "montre[rz]?|voir|voie|relire|relise|valide[rz]?|verifier|regarder|lire|lise|previens|previen[a-z]*|avertis|demande[rz]?|dis moi|dire|attend[a-z]*|patiente[rz]?|show|see|tell|ask|let me|wait|hold|check with|review|approve|read",
  "muestra[a-z]*|ensena[a-z]*|avisa[a-z]*|pregunta[a-z]*|espera[a-z]*|ver|verla|verlo|revisar[a-z]*|zeig[a-z]*|sag[a-z]*|frag[a-z]*|warte[a-z]*|sehen|prufen|ansehen|mostra[a-z]*|vedere|chiedi[a-z]*|avvisa[a-z]*|aspetta[a-z]*|controllare|mostr[a-z]*|avis[ea]|pergunt[a-z]*|espere|aguard[a-z]*",
)}(?= )`);

/** « tu peux pas la publier ? », « why don't you publish it? »: asked with a « no ». */
const POLITE = new RegExp(` ${any(
  "(?:tu|vous|on) (?:ne |n' )?(?:me |nous |m' )?(?:peux|pouvez|peut|pourrais|pourriez|pourrait|veux|voulez|voudrais|voudriez) pas|(?:pourrais|peux|pourriez|pouvez|veux) (?:tu|vous) pas|pourquoi (?:tu |vous |on )?(?:ne |n' )?(?:pas )?",
  "(?:can't|couldn't|won't|wouldn't|don't|can|could) (?:you|we)(?: not)?|why (?:don't|not|didn't)(?: you| we)?",
  "(?:por que )?no (?:me |nos )?(?:puedes|podrias|quieres|haces|harias)|por que no|(?:kannst|konntest|willst|konnen|konnten) (?:du|sie)(?: (?:mir|uns|es|sie|die|das))? nicht|warum (?:nicht|[a-z]+ du)|non (?:mi |ci )?(?:puoi|potresti|vuoi|fai|faresti)|perche non|(?:voce )?nao (?:me )?(?:pode|poderia|quer|faria)|por que (?:voce )?nao",
)}(?= )`, "g");
/** A question put politely, as what it asks for. */
export const plainly = (n: string, question: boolean): string => (question ? n.replace(/ pourquoi(?: tu| vous| on)? (?:(?:ne|n') )?(?:pas )?((?:(?:l[ae]s?|l') )?[^ ]+ )(?:pas )?/, " $1").replace(POLITE, (m) => m.replace(/ (?:ne|n'|pas|not|no|non|nao|nicht)(?= |$)/g, "").replace("n't", "").replace("couldn", "could")).replace(/( tu | vous | on )(?=.*)((?:[^ ]+ ){0,3}?[^ ]+) pas (?=[^ ]* ?$)/, "$1$2 ") : n);

// ── The verbs ───────────────────────────────────────────────────────────────
const MAKE = "rends?|rendre|rendez|mets?|mettre|mettez|passe[rz]?|fai[st]?|faire|fammi|soit|make|making|set|turn|go|get|quede|fosse|sia|pon(?:er|la|lo)?|hacer|haz(?:la|lo)?|vuelve|sea|mach(?:e|en)?|stell(?:e|en)?|schalte|rendi(?:la|lo)?|rendere|metti(?:la|lo)?|torn[ae]r?|deix[ae]|coloque|coloca|faca|faz(?:er)?|cree[rz]?|creer|create|build|crea|crie|cria";
/** « publie », « publish »: the verb. « public », « publique » are a word for how a page is: they need a verb before them. */
const PUBLISH = new RegExp(`(?<= )(?:re)?publi(?:e[rzs]?|ons|era[is]?|erez|i?ez)(?= )|(?<= )(?:publish(?:ing)?|(?:get|have|want|needs?|be) (?:it |this |that |them |the [\\w-]+ |my [\\w-]+ )?(?:to be )?(?:published|shared|public)|go(?:es|ing)? live|(?:launch|ship|release)(?:ing)? (?:it|this|the (?:page|site|website)|my (?:page|site|website))|(?<! (?:pagina|opinion[e]?|salud|sanita|sanidad|saude|administracion|amministrazione|administracao|funcion|deuda|escuela|scuola|escola|empresa|vida|seguridad|una|uma|spesa|cosa) )public(?:a|as|ar|arla|arlo|ala|alo|alas|alos|anos|adla|adlo|ue a|ue o)|publi(?:que|ca) (?:a|o|la|el|isso|esta|essa|este|esse|as|los|las)|veroffentlich(?:e|en|st|t)?|zu veroffentlichen|(?:wird|werden|soll|sollen|will|mochte) (?:[\\w-]+ ){0,4}veroffentlicht|(?<! (?:pagina|opinione|sanita|amministrazione|scuola|spesa|cosa|una|la|vita|figura) )pubblic(?:a(?:re|la|lo|le|li|rla|rlo)?|hi|hiamo)|deplo(?:y|ie|yer|yez|yes)|desplieg(?:a|ue)[a-z]*|implante?)(?= )|(?<= si on (?:l[ae]s?|ca) )(?:publiait|partageait)(?= )|(?<= )(?:${MAKE}) (?:[^ ]+ ){0,6}(?:en )?(?<! (?:fonction|ecole|sante|opinion|administration|dette|vie|voie|place|securite|force|service|secteur|transports?|services|lieux?|espace|domaine|hopital|marches?|finances?|jardin|parc|the|notary|in|general) )(?:public|publics|publique|publiques|publico|publicos|publicas?|pubblic[oa]|offentlich|accessibles? (?:a tous|a tout le monde|au public)|visibles? (?:par tous|par tout le monde|de tous|to everyone|para todos|a todos)|(?:visibil[ei]|accessibil[ei]) a tutti|sichtbar fur alle|publicad[ao])(?= )`, "g");
/** « partage », « share », « teile »: not the noun (« le partage », « our market share », « die Teile »). */
const SHARE = new RegExp(`(?<!(?:^ le|^ the| (?:il|elle|ils|elles|du|un|ce|en|je|au|mon|son|market|the|an?|our|my|your|his|her|their|its|fair|per|of|each|equal|i|we|this|what|largest|stock|die|der|welche|einige|alle|mehrere|diese|viele|beide|zwei|drei|io|eu|yo)) )(?<= )(?:partage(?:r|z|s|ons)?|diffuse[rz]?|share|sharing|compart(?:e|as|ir|elo|ela|irlo|irla|ilo|ila)|teile?n?|teilst|condivid[aeio](?:re|la|lo|mo|rla|rlo)?|compartilh[a-z]*)(?= )`, "g");
/** « mets-la en ligne », « put the menu online »: with what goes there, which a meeting, a lesson or an order does not. */
const EVENT = "(?:reunions?|rdv|rendez vous|cours|formations?|visio[a-z]*|appels?|entretiens?|seances?|webinaires?|webinars?|conferences?|conferencias?|reservations?|paiements?|commandes?|achats?|examens?|permis|meetings?|calls?|class(?:es)?|lessons?|courses?|sessions?|interviews?|orders?|payments?|trainings?|appointments?|bookings?|events?|tests?|exams?|shopping|clases?|curso|cita|llamada|pago|pedido|compra|besprechung|termin|unterricht|kurs|bestellung|zahlung|riunion[ei]|lezion[ei]|corso|appuntamento|pagamento|ordine|acquisto|reuniao|aula|consulta|chamada|prova|a jour)";
const free = `(?:(?!${EVENT} )[^ ]+ ){0,8}?`;
const PRONOUN = "(?:l[ae]s?|ca|cela|tout|celle ci|celui ci)";
const NOUN = "(?:pages?|sites?|webs?|landing|quiz|sondages?|formulaires?|tableaux?|portfolio|menus?|cv|jeux?|affiches?|blog|boutique|catalogue|rapports?|presentations?|version|brouillon|articles?|annonces?)";
const NET = "(?:en ligne|sur (?:le web|internet|la toile|le net))";
const EVERYONE = "(?:tout le monde|(?:mes|nos|les) (?:clients?|amis|invites|gens|visiteurs|eleves|collegues)|le public)";
const ONLINE = new RegExp([
  `(?<= )(?:re)?(?:mets?|mettre|mettez|balance[rz]?|pousse[rz]?|colle[rz]?) ${free}${NET}(?= )`, `(?<= )(?:passe[rz]?|poste[rz]?|lance[rz]?|envoie|envoyer)(?: ${PRONOUN}| (?:(?!${EVENT} )[^ ]+ ){0,4}?${NOUN}(?: (?!${EVENT} )[^ ]+){0,3}?) ${NET}(?= )`,
  `(?<= )(?:fai[st]|faire|lance[rz]?|prepare[rz]?|procede[rz]?|passe[rz]? a|veux|voudrais?|pour|go pour) (?:[^ ]+ ){0,2}mise en ligne(?= )`, `(?<= )heberge[rsz]? (?:l[ae]s?|ca|cela|ce|cet|cette|mon|ma|mes|notre|tout)(?= )`,
  `(?<= )(?:faut|faudrait|doi[st]|veux|voudrais|aimerais|besoin) ${free}(?:soit|etre|sera|aille|passe|voir) ${free}en ligne(?= )`, "^ (?:du coup |donc |alors |allez )*mise en ligne (?:$|(?:des|quand|maintenant|aujourd'|stp|svp|ce|demain|immediate) )", "(?<= )(?:feu vert|go|ok|partant|partante|d' accord) pour (?:la |le |l[ae]s? |l' )?(?:publication|mise en ligne|publier|mettre en ligne)(?= )", `(?<= )lance[rz]? (?:l[ae]s?(?= $)|(?:la|le|les|ma|mon|cette|ce|notre) (?:[^ ]+ )?(?:pages?|sites?|boutique|blog|formulaire|quiz|sondage))(?= )`, "^ (?:allez |ok |go |hop |zou |vas y )*(?:tout )?en ligne(?: (?:stp|svp|maintenant|tout de suite))? $",
  `(?<= )(?:veux|voudrais|faut|aimerais|pour) (?:que )?${EVERYONE} (?:puisse|puissent|peut|peuvent)(?: (?:la|le|les|y|l'))? (?:voir|acceder|consulter|lire|ouvrir)(?= )`, `(?<= )(?:montre|fais voir) (?:[^ ]+ ){0,3}a tout le monde(?= )`,
  "(?<= )(?:put (?:it|this|(?:the|my|our) (?:page|site|website)) up|get (?:it|this) (?:out there|live))(?= )", `(?<= )(?:put|putting|post|get|getting|make|making|bring|push|pushing|take|taking|set|have|want|ship) ${free}(?:online|live|(?:up )?on (?:the web|the internet|the net))(?= )`, `(?<= )host(?:ing)? (?:it|this|that|them|the|my|our)(?= )`, `(?<= )(?:want|need) (?:everyone|anyone|people|my (?:clients|customers|friends|guests)) to (?:be able to )?(?:see|view|access|read)(?= )`,
  "(?<= )(?:lanza(?:la|lo|r la pagina|r la web)|(?:quede|este|sea) publicad[ao])(?= )", `(?<= )(?:pon(?:lo|la|er|erla|erlo)?|sube|subir|subirla|subirlo|cuelga|colgar|haz) ${free}(?:en linea|online|a internet|en internet|a la web)(?= )`, `(?<= )(?:subelo|subela|cuelgalo|cuelgala|alojalo|alojala)(?= )`,
  "(?<= )(?:ab ins netz|(?:bitte|jetzt|sofort|gleich) online stellen)(?= )", "^ online stellen", `(?<= )(?:stelle?n?|bringe?n?|setze?n?|nimm|schalte) ${free}(?:online|live|ins netz)(?= )`, `(?<= )(?:sie|es|die (?:web)?seite|das|ihn) (?:[^ ]+ )?(?:online (?:stellen|bringen|setzen|schalten|gehen)|live gehen|ins netz stellen)(?= )`, `(?<= )geh (?:jetzt )?(?:live|online)(?= )`, `(?<= )hoste?n? (?:es|sie|die|das|den|meine|meinen)(?= )`,
  `(?<= )(?:mett(?:i|ila|ilo|ere|erla|erlo)|caric(?:a|ala|alo)|manda(?:la|lo)?|porta(?:la|lo)?) ${free}(?:online|in linea|su internet|sul web)(?= )`, `(?<= )ospita(?:la|lo)(?= )`,
  `(?<= )(?:coloc(?:a|ar)|coloque|(?:pode|podes|vamos|quero) por|poe|ponha|bota|bote|sobe|suba|deixa) ${free}(?:no ar|online|na internet|na web)(?= )`, `(?<= )hosped(?:a|e|ar) (?:a|o|isso|essa|esse|minha|meu)(?= )`,
  // A link for others: « un lien à envoyer à mes clientes », « a link to the page ».
  `(?<= )(?:donne|envoie|fais|cree|passe|faut|faudrait|faudra|veux|voudrais|besoin|fodrai|give|send|need|get|want|pasas|pasame|dame|mandas|mandame|necesito|crei|mandi|dammi|mandami|serve|manda|preciso|gib|schick|brauche) (?:[^ ]+ ){0,3}?(?:un|an?|uno|um|einen) (?:[^ ]+ )?(?:lien|link|url|enlace)(?: public[oa]?)?(?: (?:que (?:je|j') (?:[^ ]+ ){0,2}?(?:envoyer|mettre|partager|donner)|(?:a|pour) (?:envoyer|mettre|donner|partager|transmettre)|to (?:send|share|give|put)|para (?:mandar|enviar|compartir|colocar|mandarlo)|da (?:mandare|inviare|condividere)|zum (?:verschicken|teilen))| (?:vers|de|pour|to|for|della|del|da|do|zur|fur) (?:l[ae] |the |my |mi |our |die |mia |ma |mon |cette |notre )?(?:[^ ]+ )?(?:page|site|website|pagina|web|sito|seite))(?= )`,
  `(?<= )(?:donne|envoie|fais|cree|genere|passe|veux|voudrais|faut|besoin|give|send|get|create|make|generate|want|need|dame|pasame|envia|envíame|enviame|crea|haz|quiero|necesito|gib|schick|erstell|erstelle|brauche|dammi|mandami|creami|voglio|vorrei|da|manda|cria|crie|quero|preciso) (?:[^ ]+ ){0,3}(?:liens? (?:de partage|publics?|(?:a|pour) partager)|(?:public|share|shareable|sharing) links?|links? (?:to share|i can share)|enlaces? (?:publicos?|para compartir)|offentlichen? link|links? zum teilen|link (?:pubblic[oi]|publicos?|da condividere|para compartilhar))(?= )`,
].join("|"), "g");
/** What a page shows, not a page: « partage ton avis », « partagez vos photos ». */
const THING = "(?:pages?|sites?|webs?|website|webpage|landing|quiz|sondages?|formulaires?|tableaux?|portfolio|menus?|cv|jeux?|affiches?|blog|boutique|catalogue|catalog|rapports?|reports?|presentations?|versions?|brouillons?|articles?|annonces?|fichiers?|files?|documents?|docs?|liens?|links?|pdf|dossiers?|folders?|photos?|albums?|resultats?|forms?|game|dashboard|paginas?|sitio|enlace|archivo|informe|formulario|seiten?|webseite|datei|dokument|bericht|sito|documento|rapporto|relatorio|arquivo|carte|invitation|flyer|poster|tarifs?|prix|prices?|horaires?)";
const THE = "(?:l[ae]s?|l'|cette|ce|cet|ces|m[ao]n?|mes|notre|nos|the|this|that|these|my|our|el|los|esta|este|mi|nuestr[ao]|die|das|den|diese[rsn]?|meinen?|il|lo|gli|questa|questo|mia|mio|a|o|as|os|minha|meu|essa|esse)";
const SOON = "(?:maintenant|tout|toute|avec|with|con|mit|com|tu|toi|yourself|stp|svp|s'|please|now|today|ce|aussi|quand|enfin|direct[a-z]*|vite|et|and|y|e|und|pour|for|des|on|en|in|to|sur|si|if|une fois|avant|before|apres|after|a|ahora|ya|por|jetzt|bitte|sofort|ora|adesso|subito|agora|ja|demain|tomorrow|moi|quand meme|meme|even|then|ok|asap)";
const AIMED = new RegExp(`^ (?:$|(?:l[ae]s?|l'|ca|cela|it|this|that|them|sie|es|ihn|das|lo|los|las|li|isso|a|o)(?: (?:$|${SOON} ))|(?:${THE} )(?:[^ ]+ ){0,3}?${THING} |(?:[^ ]+ ){0,5}?[^ ]+\\.(?:pdf|docx?|xlsx?|pptx?|csv|png|jpe?g|webp|gif|mp[34]|zip|txt|md|html?) |${SOON} )`);
const YOURS = /^ (?:l[ae]s? )?(?:vos|votre|your|yours|tes|ton|ta|tu|tus|vuestr[ao]s?|sus?|eure?|ihre?|deine?|tuo[i]?|tua|tue|vostr[aeio]|seus?|suas?|leurs?|their|ses|his|her|one|own)(?= )/;
const ONE_THING = new RegExp(`^ (?:une?|des|an?|some|una?|unos|unas|eine?[nrsm]?|uma?) (?:[^ ]+ ){0,3}?(?:pages?|sites?|webs?|website|landing|pagina|sitio|seite|webseite|sito) `);
const ELSEWHERE = /^(?: (?!(?:et|and|y|e|und) )[^ ]+){0,8}? (?:linkedin|facebook|instagram|insta|tiktok|twitter|youtube|pinterest|whatsapp|reseaux|social|leboncoin|vinted|redes|sociali|screen|ecran) /;
/** « how to publish », « quand la publier », « did the magazine publish… »: asked about it, not for it. */
const ABOUT = new RegExp(` (?:(?:comment|quand|ou|when|how|where|cuando|como|donde|wann|wie|wo|quando|come|dove|onde)(?: (?:to|on|je|i|one|l[ae]s?|l'|se|you|man|si|lo)){0,3}|(?:did|does|has|have) (?!(?:you|we) )(?:[^ ]+ ){0,3}[^ ]+) $`);

/** With a « no », what need not be a verb: « je ne veux pas que ce soit public », « rien en ligne ». */
const SPOKEN = / (?:publi[a-z]*|partag[a-z]*|diffus[a-z]*|shar(?:ed|e|ing)|veroffentlich[a-z]*|pubblic[a-z]*|condivi[a-z]*|compart[a-z]*|en ligne|mise en ligne|mettre en ligne|online|live|en linea|no ar|offentlich)(?= )/g;
/** « pas tout de suite », « not yet », alone in its part. */
const LATER = / (?:pas (?:encore|maintenant|tout de suite|avant|aujourd'hui|de suite)|plus tard|not (?:yet|now|before|today)|later|todavia no|aun no|ahora no|mas tarde|noch nicht|nicht jetzt|spater|erst morgen|non (?:ancora|ora|adesso|subito)|piu tardi|(?:nao )?ainda nao|agora nao|mais tarde)(?= )/;
/** « la page n'est pas en ligne »: how things are, no refusal. */
const LIVE = "(?:en ligne|online|live|publi[a-z]*|public[a-z]*|visibles?|accessibles?|published|shared|partage[a-z]*|en linea|no ar|offentlich|veroffentlicht|pubblic[a-z]*|in linea|la)";
const STATE = new RegExp(` (?:(?:n'|ne)(?: [lmt]')? (?:est|sont|etait|a|as|ai|avons|avez|ont)(?: elle| il| ce)?(?: toujours| deja)? (?:pas|plus|jamais)(?: encore| toujours)?(?: ete)?(?: mis[es]*)? ${LIVE} |(?:l'|t'|l' as|l' a) (?:as |a |ai |avez )?(?:toujours )?(?:pas|jamais)(?: encore)?(?: mis[es]*)? ${LIVE} |(?:is|are|was|it's|isn't|isnt|aren't|wasn't|hasn't been|haven't) (?:still )?(?:not )?(?:yet )?${LIVE} |no (?:esta|estaba|estan)(?: aun| todavia)? ${LIVE} |non (?:e|e') (?:ancora )?${LIVE} |nao esta (?:ainda )?${LIVE} |(?:ist|sind|war) (?:[^ ]+ ){0,4}nicht ${LIVE} )`);
/** « je n'arrive pas à la publier », « I don't know how to put it online »: they would like to. */
const CANNOT = new RegExp(` ${any("(?:je|j')(?: ne| n')?(?: y)? (?:arrive|sais|parviens|reussis) pas(?: a| comment)?", "i (?:can't|cannot|couldn't|don't know how to|am unable to|am not able to|do not know how to)|i'm not able to", "no (?:se|puedo|consigo|logro)(?: como)?", "ich (?:kann|weiss|schaffe) (?:[^ ]+ ){0,3}nicht", "non (?:so|riesco a|posso)(?: come)?", "nao (?:sei|consigo|posso)(?: como)?")} `);
const DO_IT = / (?:fais (?:le|la|ca)|vas y|occupe (?:t'|toi)|(?:t'|vous) en (?:occuper|charger)|(?:peux|pourrais) (?:tu )?(?:le faire|m' aider)|tu peux|peux tu|aide moi|do it|go ahead|help me|can you|could you|please|hazlo|haz lo|puedes|mach (?:es|das|du|bitte)|kannst du|hilf mir|fallo|farlo|puoi|aiutami|faz isso|faca isso|voce pode|pode) /;

// ── Private, and the owner's go-ahead ───────────────────────────────────────
const PRIV = "(?:prive[es]*|private?|priva(?:da|do|ta|to)|confidentiel(?:le)?|confidential|secret(?:e|a|o)?)";
const PRIVATE = new RegExp([
  `(?<= )(?:pages?|sites?|website|webpage|quiz|sondages?|formulaires?|tableaux? de bord|rapports?|portfolio|versions?|pagina|sitio|seite|webseite|sito|lien|mode)(?: web| internet)? (?:soit |reste |doit rester |should stay |stays? |is |bleibt |sea |sia |en |in )*${PRIV}(?= )`,
  "(?<= )private?[nrsm]? (?:web ?)?(?:pages?|sites?|website|webseite|seite|dashboard|report|version|link)(?= )",
  `(?<= )(?:garde[rz]?|reste[rz]?|laisse[rz]?|mets?|rends?|passe[rz]?|keep|stay|leave|make|set|soit|manten(?:la|lo)?|deja(?:la|lo)?|halte?|lass|lasse|bleibt?|tien(?:i|ila|ilo)|lascia(?:la|lo)?|mantenha|mantem|deixe?a?)(?: (?:l[ae]s?|l'|ca|cela|tout|it|this|that|everything|sie|es|das|lo|isso|a|o|(?:la|cette|ma|the|this|my|die|diese|la|esta|questa|a) (?:page|site|website|seite|pagina|sito)))?(?: (?:bien|en|in|as|totalement|strictement|strictly|completely))? ${PRIV}(?= )`,
  `^ (?:non |no |en |in |em |plutot |[^ ]+ )?${PRIV}(?: (?:stp|svp|please|bitte|per favore|por favor))? $`,
  "(?<= )(?:(?:juste|rien que|uniquement|seulement) (?:pour|par) moi|(?:visible|accessible|lisible) que (?:pour|par) moi|pour moi (?:seule?|uniquement|seulement)|(?:moi|nous) seule?s?|seule? moi|(?:que|qu') (?:moi|nous) (?:puisse|peut|a voir|qui)|(?:just|only) (?:for|by) me|for (?:me|us) only|for my eyes|only (?:i|me|we) (?:can|could|should|to|will)|(?:nobody|no one) else|solo (?:para mi|yo)|nadie mas|nur (?:fur mich|ich)|niemand ausser mir|solo (?:per me|io)|nessun altro|(?:so|apenas|somente) (?:para mim|pra mim|eu)|ninguem mais)(?= )",
  "(?<= )(?:reste[rz]? |stays? |queda |bleibt |resta |garde[rz]? (?:ca |cela |la |le )?)?(?:entre nous|between us|unter uns|entre nosotros|tra noi|entre nos)(?= )",
  "(?<= )garde[rz]? (?:l[ae]s?|ca|cela|cette page|la page) pour (?:moi|nous|toi)(?= )", "(?<= )keep (?:it|this|the page) (?:to|for|between) (?:me|us|ourselves|yourself|myself)(?= )",
  "(?<= )(?:garde[rz]?|laisse[rz]?|reste[rz]?|keep|leave|stay|manten|deja|lass|halt|tieni|lascia|mantenha|deixa)(?: (?:l[ae]s?|l'|ca|it|this|sie|es|lo|a|o))?(?: (?:bien|en|in|as|a|als|well))* (?:brouillons?|draft|borrador|entwurf|bozza|rascunho|cachee?s?|hidden|ocult[ao]|versteckt|nascost[ao]|escondid[ao])(?= )", "(?<= )(?:uniquement|seulement|juste|que|only|just|solo|nur|so|apenas) (?:pour|for|para|fur|per) (?:mon|notre|my own|my|our|mi|meinen|mio) (?:own )?(?:usage|use|uso|gebrauch)(?= )",
  "(?<= )(?:que )?personne (?:d' autre )?(?:ne )?(?:(?:l[ae]s?|l'|y|doit|puisse|peut|sache) ){0,3}(?:voi[ert]?|voie|acceder|accede|sache|lire|lise|regarder?)(?= )",
  `(?<= )(?:c' est|it's|this is|es|ist|e) (?:tres |very |strictement |strictly |muy |streng |molto )?(?:confidentiel|confidential|confidencial|vertraulich|confidenziale|secret|prive)(?= )`, "(?<= )inaccessible(?= )",
].join("|"));
/** « montre-la-moi d'abord », « I'll tell you when », « après mon accord »: the owner will say. Looked for in the whole message. */
const OK = "(?:accord|ok|feu vert|autorisation|aval|approbation|validation|confirmation|signal|go)", MY_OK = "my (?:approval|ok|okay|go|go ahead|green light|permission|sign off|confirmation|say so)";
const SEE = "(?:voir|voie|relire|relise|valide[rz]?|verifier|verifie|regarder|lire|lise|jeter un oeil|confirmer?|corriger?)";
const NOT_A_TIME = "(?! (?:midi|minuit|ce soir|demain|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|noel|\\d|le |la fin|noon|midnight|tonight|tomorrow|monday|friday))";
const HOLD = new RegExp(` ${any(
  `(?:je|on) (?:te|vous) (?:l[ae]s? |l' )?(?:dir[a-z]*|dis|previendr[a-z]*|redi[a-z]*|ferai signe|confirme[a-z]*) (?:[^ ]+ ){0,4}?quand`, `quand (?:je|j'|on|tu) (?:[^ ]+ ){0,4}?(?:dis|dirai|valide|aurai|confirme|pret|prete|accord|ok)`,
  `attend(?:s|ez|re|ons)? (?:[^ ]+ ){0,3}?(?:${OK}|que (?:je|j'|on)|avant|pour (?:l[ae]s? |l' )?(?:publier|mettre|partager))`, `(?:apres|qu' apres|qu' avec|faut|faudra|besoin de|demande[rz]?(?: moi)?|(?:que|si|quand|lorsque) tu (?:recois|as|auras)) (?:d' abord )?mon ${OK} (?:pour|avant|d' abord)|(?:apres|qu' apres|qu' avec) (?:mon|ma) ${OK}`,
  "(?:seulement|uniquement) (?:si|quand|apres|lorsque|une fois)", "trop tot",
  `(?:montre[rz]?|fais|laisse[rz]?|envoie|presente|demande|previens|avertis|soumets|dis)(?: (?:la|le|les))? (?:moi|nous)(?: [^ ]+){0,5}? (?:d' abord|en premier|avant${NOT_A_TIME})`, `(?:montre|fais voir|envoie)(?: [^ ]+){0,3}? (?:d' abord|avant) (?:a )?(?:moi|que)`,
  `(?:je|j'|on) (?:veux|voudrais|prefere|prefererais|dois|vais|souhaite|aimerais|doit|veut) (?:d' abord |la |le |les |l' |y |bien |pouvoir |tout )*${SEE}(?: [^ ]+){0,5}? (?:avant${NOT_A_TIME}|d' abord)`, `(?:je|j'|on) (?:veux|voudrais|prefere|dois|vais|souhaite|aimerais) (?:d' abord|avant) (?:la |le |les |l' )?${SEE}`, `que je (?:l[ae]s? |l' )?${SEE}(?: [^ ]+){0,4}? (?:avant${NOT_A_TIME}|d' abord)`,
  "(?:je|on|nous) (?:l[ae]s? |l' |m' en |les )?(?:publi[a-z]*|mett[a-z]*|partag[a-z]*|charge[a-z]*|occupe[a-z]*) (?:[^ ]+ ){0,4}?(?:moi meme|nous memes|plus tard|la semaine prochaine|le mois prochain)|laisse(?:z)? moi (?:l[ae]s? |l' )?(?:publier|partager|mettre)", `avant (?:mon ${OK}|que (?:je|j'|on) (?:l[ae]s? |l' |t' |te |m' |ai |aie |en |ne ){0,3}(?:voi|vali|reli|reg|lu|li|dis|dit|conf|appr|donn|verif))[^ ]*`,
  "avant (?:de |d' )(?:l[ae]s? |l' )?(?:publier|partager|mettre)(?: [^ ]+){0,4}? (?:montre|fais|demande|previens|dis|envoie|attends|laisse)(?: (?:la|le|les))? moi", "moi qui (?:l[ae]s? |l' )?(?:publi|mett|partag)[a-z]*", "(?:charge[a-z]*|occupe[a-z]*|ferai|fais) moi meme (?:[^ ]+ ){0,3}?(?:mise en ligne|publication|publier|partage)",
) }(?= )| ${any(
  "(?:do|handle|take care of) (?:the |all the )?(?:publishing|sharing|posting|launch)[a-z]*(?: part)? (?:myself|later)", "before (?:you )?(?:publish|shar|post|put)[a-z]*(?: [^ ]+){0,4}? (?:show|ask|tell|let|send) (?:it to )?(?:me|us)", "i'll (?:tell|let) you(?: know)? (?:[^ ]+ ){0,2}?when|i will (?:tell|let) you(?: know)? (?:[^ ]+ ){0,2}?when", `(?:until|unless) (?:i|we)|only (?:[^ ]+ ){0,2}?(?:when|if|after|once) (?:i|we|${MY_OK})|when i (?:say|tell|approve|confirm|give|ok)|(?:after|with|wait for|pending|need|needs|get|before) ${MY_OK}`,
  "wait (?:for me|until|till|before|to (?:publish|share|put)|for the)|hold off|too (?:early|soon) to", "(?:show|send|ask|tell|check with|run) (?:it |this |them |the page |the site |by |past )?(?:to |by |with )?(?:me|us)(?: [^ ]+){0,5}? (?:first|before)", "let (?:me|us) (?:see|review|check|read|look|have|approve|take)(?: [^ ]+){0,6}? (?:first|before)",
  "i(?:'d| would)? (?:want|need|like|have) to (?:first )?(?:see|review|check|read|approve)(?: [^ ]+){0,5}? (?:first|before)", "i(?:'ll| will| would rather| want to) (?:publish|share|post|launch|put|do) (?:[^ ]+ ){0,4}?(?:myself|later|tomorrow)|let me (?:publish|share|post|launch)",
)}(?= )| ${any(
  "antes de (?:publicar|compartir|subir)[a-z]*(?: [^ ]+){0,4}? (?:muestr|ensen|avis|pregunt|dej)[a-z]*|(?:bevor|ehe) du (?:[^ ]+ ){0,3}?(?:veroffentlich|teil)[a-z]*(?: [^ ]+){0,2}? (?:zeig|frag|sag|warte)[a-z]*|prima di (?:pubblicar|condivider|metter)[a-z]*(?: [^ ]+){0,4}? (?:mostr|fam|chied|avvis|lasci)[a-z]*|antes de (?:publicar|compartilhar|colocar)[a-z]*(?: [^ ]+){0,4}? (?:me )?(?:mostr|pergunt|avis|deix)[a-z]*", "te (?:lo )?(?:dire|aviso|digo|avisare|avisaré) (?:yo )?(?:[^ ]+ )?cuando|cuando (?:yo )?te (?:lo )?(?:diga|avise|confirme)|cuando (?:yo )?(?:l[ao] )?(?:apruebe|valide|confirme)|espera(?:te)? (?:a|mi|antes|hasta|que)|(?:despues de|tras|hasta) mi (?:aprobacion|visto bueno|ok|permiso|confirmacion)|(?:demasiado|muy) pronto para|solo (?:cuando|si|despues)",
  "(?:ensena|muestra|deja|manda|avisa|pregunta|consulta)(?:me|mel[ao]|nos)(?: [^ ]+){0,5}? (?:primero|antes)|(?:primero|antes) (?:ensename|muestrame|dejame|enviame|avisame|preguntame)[a-z]*|quiero (?:verl[ao]|revisarl[ao]|ver) (?:[^ ]+ ){0,3}?(?:primero|antes)|l[ao] publico yo",
  "(?:ich )?(?:sage?|gebe|melde) (?:dir|es dir|mich) (?:[^ ]+ ){0,3}?(?:wann|wenn|bescheid)|warte? (?:[^ ]+ ){0,3}?(?:bis|auf|mit|bevor)|zu fruh|erst (?:wenn|nach|morgen|spater|am|nachdem)|nur wenn ich|(?:zeig|zeige|schick|lass|frag|frage)(?: (?:sie|es|mir|mich|die|seite))+(?: [^ ]+){0,3}? (?:zuerst|erst|vorher|bevor)|ich veroffentliche (?:sie|es|die seite) (?:selbst|spater)|(?:nach|ohne|auf) meine[rn]? (?:freigabe|zustimmung|genehmigung|ok)",
  "ti (?:diro|dico|avviso|avvisero|faccio sapere) (?:[^ ]+ )?quando|quando te lo (?:dico|diro)|aspetta (?:[^ ]+ ){0,3}?(?:per|a|che|il mio|prima|ok)|troppo presto|(?:fammel[ao]|fammi|mostram[a-z]*|lascia[a-z]*|chiedi[a-z]*|mandamel[ao])(?: [^ ]+){0,4}? prima|prima (?:fammel[ao]|fammi vedere|mostram[a-z]*|chiedi[a-z]*|voglio)|solo (?:quando|se|dopo)|l[ao] pubblico io|dopo (?:la mia|il mio)",
  "(?:te |eu )(?:aviso|digo|falo) (?:[^ ]+ )?quando|quando eu (?:disser|falar|aprovar|mandar|confirmar)|(?<!(?:j'|on) )(?:espera|espere|aguarde|aguarda) (?:[^ ]+ ){0,3}?(?:para|ate|minha|meu|que|eu|antes)|cedo demais|muito cedo|(?:mostra|mostre|deixa|deixe|pergunta|pergunte|manda|avisa|avise)(?: (?:me|eu|a|para mim)){0,2}(?: [^ ]+){0,4}? (?:primeiro|antes)|(?:me )(?:mostra|mostre|avisa|avise|pergunte)(?: [^ ]+){0,4}? (?:primeiro|antes)|so (?:quando|se|depois|publique?a? quando)|eu (?:mesmo )?publico|depois da minha",
)}(?= )`);
/** Of a page, or of putting one online: a message that says « wait » about something else is about something else. */
const TOPIC = / (?:pages?|sites?|web[a-z]*|quiz|formulaires?|tableaux?|dashboard|rapports?|reports?|pagina|sitio|seiten?|sito|publi[a-z]*|pubblic[a-z]*|veroffentlich[a-z]*|partag[a-z]*|shar[a-z]*|compart[a-z]*|condivid[a-z]*|en ligne|online|live|en linea) /;

// ── Scripts that do not space their words the same way: the words themselves ─
const ZH = "(?:发布|發布|發佈|上线|上線|公开|公開|分享|放到网上|放到网络上|挂到网上|放上网|挂上网|托管)", JA = "(?:公開|共有|ネットに上げ|ネットにあげ|ホスト|デプロイ|アップロード)";
const HI = "(?:प्रकाशित|साझा|ऑनलाइन|शेयर|पब्लिश|होस्ट|लाइव)", AR = "(?<!(?:دار|من|الذي|التي) )(?:[وفب]?ل?[اتأنيب]{0,2}نشر(?:ها|ه|وا|ي|ش)?(?=\\s|$)|[وف]?[اتأني]?شارك\\S*|مشاركة|على الإنترنت|على الانترنت|استضف|استضافة)";
const FAR = new RegExp(`${ZH}|${JA}|ウェブに|प्रकाशित|साझा|शेयर|पब्लिश|(?:ऑनलाइन|लाइव|होस्ट) (?:कर|डाल|लगा)|(?:^|\\s)${AR}|(?:اجعل|خلي) (?:\\S+ )?(?:عامة|متاحة)`);
const FAR_FORGET = /(?:不要忘|别忘)[了记]?|(?:不要|别|不用|不能)太|नहीं (?:है|हैं|था)|(?:不用|无需|不必)(?:问我|等我)|忘れず|忘れないで|聞かずに|確認なしで|لا تنس[ىَ]?|(?:बिना|मुझसे) पूछे(?: बिना)?|(?:मत|न) भूल\S*|भूलना मत/g;
const FAR_NO = new RegExp([
  `(?:不要|不想|不用|不能|不可以?|不得|不许|不許|不准|不会|别(?![的人家处])|別(?=[發公分上])|勿|禁止|停止|取消|撤回|撤销|暂不|先不|先别|暂时不|不)[^，。；！？、,.!?;\\s]{0,6}?${ZH}`,
  `${JA}[^。、！？,.!?\\s]{0,9}?(?:しない|せず|しなく|たくな|禁止|中止|やめ|取り消|取りやめ|キャンセル|待っ|待ち|まだ|ダメ|だめ|駄目|いけない|いけません|するな|しちゃ|不要)|(?:上げ|あげ)(?:ない|ず)`, `まだ[^。、！？,.!?\\s]{0,6}${JA}(?!し?てい?な|され)`,
  `${HI}[^।,.!?]{0,16}?(?:मत|नहीं|(?:^|\\s)ना?(?=\\s)|बंद|रोक)`, `(?:^|\\s)(?:मत|नहीं|न|ना)\\s+${HI}`,
  `(?:^|\\s)[وف]?(?:لا|لم|لن|ما|مش|مو|بدون|دون|ممنوع|أوقف|اوقف|توقف|الغ|ألغ|احذف|اسحب|أزل|ازل)\\s+(?:(?:أن|عن|على|من|أريد|اريد|عايز|عاوز|تقم|تقومي|أوافق|اوافق|الصفحة|الموقع|تضع\\S*|ترفع\\S*|تحط\\S*|تجعل\\S*|تخلي\\S*)\\s+){0,3}${AR}`, "(?:^|\\s)م?ا?تنشرش",
].join("|"));
const FAR_HOLD = /先给我看|先讓我看|给我看[^，。]{0,6}(?:再|之后|后)|等我|等到?(?:明天|以后|通知|确认|同意)|(?:确认|同意|批准|允许|审核)(?:后|之后|再|以后)|经我(?:同意|允许)|我自己(?:来)?(?:发布|公开)|太早|以后再|晚点再|稍后再|发布(?:之)?前[^。]{0,4}(?:给我|让我|问我|告诉我)|只有我|仅自己|只给我|私密|私人(?:页面|网页|网站|链接)|(?:公開|共有)(?:する)?前に[^。]{0,8}(?:見せ|確認|聞|教え|チェック)|(?:見せて|確認|許可|承認|チェック)(?:して)?(?:から|したら|するまで|が出るまで|後に)|待って|自分で公開|私が(?:言|確認|許可|公開)|まだ早|自分だけ|私だけ|非公開|(?:से पहले|पहले)[^।]{0,12}(?:मुझे|मुझसे|पूछ|दिखा|बता)|मुझे[^।]{0,12}पहले|(?:अनुमति|मंज़ूरी|मंजूरी|इजाज़त) के (?:बाद|बिना)|बता(?:ऊं|ऊँ|ऊंगा|ऊँगा)|इंतज़ार|इंतजार|रुको|रुकिए|निजी|प्राइवेट|सिर्फ़? (?:मेरे|मैं)|(?:أرني|اعرض|خليني|أخبرني|اسألني)[^.؟!]{0,30}(?:قبل|أولا)|قبل (?:أن )?(?:ال)?[تن]?نشر|انتظر|انتظري|استن|بعد موافقتي|موافقتي|سأخبرك|(?:لما|عندما|حين) (?:أقول|أخبرك)|(?:صفحة|موقع\S*) خاص|لي (?:فقط|وحدي)|أنا فقط|فقط أنا/;
const FAR_LATER = /先不|先别|暂时不|^\s*まだ[^。、]{0,4}$|ليس (?:الآن|بعد)|अभी (?:नहीं|मत)/;

/** « l'article publié hier », « une fois partagée »: done, not to do, unless the part begins with it (a slip for « publie »). */
const DONE = /^(?:re)?(?:publi|partag|d[ée]ploy)é(?:e?s?)$/i;

/** « ne », « no »: a refusal. « order »: asked, of this very page. « ask »: asked. « open »: said not to be online, or hard to put there. */
type Said = "no" | "order" | "ask" | "open" | null;

function part(raw: string, question: boolean): Said {
  const text = raw.normalize("NFC");
  if (FAR_SCRIPT.test(text) && FAR.test(text)) return FAR_NO.test(text.replace(FAR_FORGET, "")) ? "no" : "order";
  if (FAR_LATER.test(text)) return "no";
  const words = text.split(/\s+/).filter(Boolean), said = words.map((w, i) => (i && DONE.test(w.replace(/[^\p{L}]+/gu, "")) ? `${w.replace(/[^\p{L}]+$/u, "")}done` : w));
  const told = plainly(flat(said.map((w) => w.replace(/^públic[ao]/i, "publico")).join(" ")), question).replace(FORGET, " "), n = told.replace(STATE, " ");
  if (PRIVATE.test(n)) return "no";
  const unable = CANNOT.test(n);
  let last: Said = null;
  for (const m of [PUBLISH, SHARE, ONLINE].flatMap((re) => [...n.matchAll(re)]).sort((a, b) => a.index - b.index)) {
    const before = n.slice(0, m.index), after = n.slice(m.index + m[0].length), shares = /^(?:partag|diffus|shar|compart|teil|condivid)/.test(m[0]);
    if (unable) { last = "open"; continue; }
    if (/^ qu(?:e|')(?= )/.test(after) && / (?:ne|n') (?:l[ae]s? |l' )?$/.test(before)) { last = "ask"; continue; } // « ne publie que la page d'accueil »
    if (governed(before, after, m[0]) || / (?:pas|rien|jamais|not|nothing|nicht|nichts|nao|nada|nunca|niente|no(?! ar )) /.test(` ${m[0]} `) || / (?:rien|nothing|nada|niente|nichts) $/.test(before) || (/^publiera?/.test(m[0]) && / (?:je|on|nous)(?: l[ae]s?| l'| ca)? $/.test(before))) { last = "no"; continue; }
    if (LATER.test(after)) { last = "no"; continue; }
    if (ABOUT.test(before) || YOURS.test(after) || (ELSEWHERE.test(after) && !/ (?:liens?|links?|url|enlaces?)(?= |$)/.test(m[0]))) continue; // a link to put on WhatsApp is a link all the same
    const whole = / /.test(m[0]) && !shares; // « mets-la en ligne »: what goes there is in it
    if (whole || AIMED.test(after)) last = whole || before.trim().split(" ").length < 3 || / (?:peux|pouvez|can|could|puedes|kannst|puoi|pode|please|ok|donc|alors|et|and|so|then|now|maintenant)(?: (?:l[ae]s?|l'|you|now|just|please)){0,2} $/.test(before) ? "order" : "ask";
    else if (ONE_THING.test(after) || (shares ? /^ (?:avec|with|con|mit|com) /.test(after) : !/^ (?:une?|an?|des|some|una?|eine?[nrsm]?|uma?) /.test(after))) last = "ask";
  }
  if (last) return last;
  for (const m of n.matchAll(SPOKEN)) if (governed(n.slice(0, m.index + 1), "") || / (?:rien|nothing|nada|niente|nichts) $/.test(n.slice(0, m.index + 1))) return "no";
  return LATER.test(n) && words.length <= 6 ? "no" : n !== told || (unable && SPOKEN.test(n)) ? "open" : null;
}
SPOKEN.lastIndex = 0;

const MAIL = /^(?:e ?mail|mail|message|courriel|correo|mensaje|nachricht|messaggio|mensagem|sms)/, OF_WHAT = new RegExp(`( ${NO}) (?!(?:et|and|y|e|und|alors|donc|so|then) )[^ ]+ (?=(?:${LINK} ){0,4}$)`);
const FLAT = new Map<string, string>();
/** The lists of verbs are read for every part of every message: each is put in order once. */
const flatWord = (v: string): string => { let w = FLAT.get(v); if (w === undefined) { w = flat(v.replace(/\$$/, "")).trim(); if (FLAT.size < 5000) FLAT.set(v, w); } return w; };
/** The first of these words (normalized) in a part of a message, and where it stands. `starts`: they may be only the beginning of a word. */
function firstOf(part: string, verbs: string[], starts: boolean) {
  if (part.length < 40 && !/\p{L}{2}|[^\u0000-\u024f]/u.test(part)) return null; // « - », « A »: no word at all
  const n = flat(part).replace(FORGET, " ");
  const found = verbs.flatMap((v) => {
    const whole = v.endsWith("$") || !starts, w = flatWord(v);
    const at = FAR_SCRIPT.test(w) ? n.indexOf(w) : n.indexOf(` ${w}${whole ? " " : ""}`) + 1;
    return at < (FAR_SCRIPT.test(w) ? 0 : 1) ? [] : [{ at, to: FAR_SCRIPT.test(w) ? at + w.length : n.indexOf(" ", at + w.length) }];
  }).sort((a, b) => a.at - b.at)[0];
  return found ? { n, ...found } : null;
}
/** Whether a part of a message says no to what these words ask for. Null: none is in it. */
export function saysNoTo(part: string, verbs: string[], starts = false): boolean | null {
  const found = firstOf(part, verbs, starts);
  if (!found) return null;
  if (FAR_SCRIPT.test(part)) return farNo(part);
  const before = found.n.slice(0, found.at), what = found.n.slice(found.at, found.to);
  // « no envíes el correo »: the « no » is said of a verb that is not in the list, and so of the mail.
  return governed(before, found.n.slice(found.to), what) || (MAIL.test(what) && governed(before.replace(OF_WHAT, "$1 "), ""));
}
const ANY_NO = new RegExp(` (?:${NO}|ne|n'|non) `);
/** Whether a part of a message says no around one of these words (« la page des salaires n'est pas prête »), or right at its end (« la page des salaires non »); « la page du menu sans les prix » does not. */
export function saysNoOf(part: string, words: string[]): boolean {
  if (FAR_SCRIPT.test(part)) return farNo(part);
  const n = flat(part).replace(FORGET, " "), at = Math.min(...words.map((w) => n.indexOf(` ${w} `)).filter((i) => i >= 0), n.length);
  return ANY_NO.test(n.slice(0, at + 1)) || ANY_NO.test(n.slice(at).split(/ (?:sans|without|meme si|even if|ohne|sin|senza|sem) /)[0]) || / (?:pas|non|jamais|not|never|no|nicht|nunca|nao|mai) $/.test(n);
}
/** « Je n'ai pas le temps alors envoie… »: what comes right after is said on its own. */
const SO = / (?:alors|donc|du coup|c' est bon|so|then|entonces|quindi|allora|entao|dann)(?: (?:please|just|you can|tu peux|peux tu))? $/;
/** Whether a « no » stands anywhere before these words, whatever is between the two: nothing sure can be read from them then. */
export function mayRefuse(part: string, verbs: string[]): boolean {
  const found = firstOf(part, verbs, false);
  if (!found || FAR_SCRIPT.test(part)) return !!found && farNo(part);
  const before = found.n.slice(0, found.at);
  return ANY_NO.test(before) && !SO.test(before);
}
const BARE_NO = /^(?:non(?: merci)?|nan|pas encore|surtout pas|(?:ok |non |no |stop )?annule(?: tout)?|laisse tomber|stop|no(?: thanks| gracias)?|nope|not yet|cancel(?: it)?|nein(?: danke)?|noch nicht|no grazie|non ancora|nao|ainda nao|todavia no)$|^(?:不|不要|不用|不行|不可以|还没|先不要|いいえ|いや|まだ|まだいい|لا|ليس بعد|नहीं|अभी नहीं)$/;
/** « Non », « pas encore »: a whole message that only says no. */
export const bareNo = (text: string): boolean => BARE_NO.test(normalize(text.normalize("NFC"))) || BARE_NO.test(text.normalize("NFC").replace(/[\s.!。！]+$/u, "").trim());
const farNo = (text: string) => /不要|不想|不用|不能|不可|别(?![的人家处])|別(?![なのに人])|勿|ないで|しない|せず|ずに|なしで|(?:^|\s)[وف]?(?:لا|لن|لم|دون|بدون|ممنوع)(?=\s)|(?:^|\s)(?:मत|नहीं|न|ना|बिना)(?=\s|$)/.test(text.normalize("NFC").replace(FAR_FORGET, ""));

/** Whether a « no » stands right before the end of this text (« ne fais pas de … »): `verbs` may be between the two, and one more word. */
export const saysNoBefore = (text: string, verbs: string): boolean => new RegExp(` (?:${NO}|ne|n'|non (?:crea|far|fac|costru|prepar|gener)[a-z]*)(?: (?:${LINK}|${verbs}|moi|nous|mir|uns)){0,9}(?: (?:une?|de|d'|an?|one|any|una?|uno|eine?[nrsm]?|uma?|new|nouvelle?|autre))?(?: [^ ]+)? $`).test(flat(text).replace(FORGET, " "));

/** What a message says of putting something online: true, asked for; false, refused; null, nothing. */
export function wantsOnline(text: string): boolean | null {
  const mine = own(text), whole = flat(mine).replace(FORGET, " ");
  if ((HOLD.test(whole) && (TOPIC.test(whole) || whole.split(" ").length <= 12)) || (FAR_SCRIPT.test(mine) && FAR_HOLD.test(mine.normalize("NFC").replace(FAR_FORGET, "")))) return false;
  let said: boolean | null = null, open = false;
  for (const sentence of sentences(mine)) for (const p of parts(sentence)) {
    const one = part(p, /[?？؟]/.test(sentence));
    if (one === "no") said = false;
    else if (one === "order" || (one === "ask" && said === null)) said = true;
    else if (one === "open") open = true;
  }
  return said === null && open && DO_IT.test(whole) ? true : said;
}
