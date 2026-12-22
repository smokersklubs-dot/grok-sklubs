import { normalize } from "./grounding.js";
import { parts, plainly, saysNoBefore, saysNoTo, sentences } from "./publishwords.js";

/**
 * Beginnings of the words that ask for each thing, in the languages of the interface ("$": the whole word). Told from
 * the owner's last message, or from the words of theirs the bot cites and the server finds (grounding.ts); never from
 * thanks or a yes, which ask for nothing new. Where a verb is also said of other things ("save", "make"), more is wanted:
 * a page named, an app named, nothing in it the owner did not give.
 */
const list = (s: string) => s.split("|").map((w) => normalize(w) + (w.endsWith("$") ? "$" : ""));
const WORDS = {
  make: list("cree|creer|fais|fait|faire|ferai|feriez|haces$|harias$|faresti|faria$|facciam|prepari$|fabrique|construi|genere|dessine|prepare|refais|ecri|redige|transforme|presente|create|make|build|generate|design|write|draft|turn|crea|haz|hazme|hacer|haceme|hagas|hagame|fare$|farmi|fai$|faccia|genera|disena|escrib|prepara|erstell|mach|bau|schreib|entwirf|fammi|scriv|cria|crie|faz|faca|gera|gere|escrev|创建|制作|生成|写|设计|做|作って|作成|書いて|تعمل|إنشاء|انشاء|تنشئ|تصميم|أنشئ|اكتب|اصنع|اعمل|سوي|سوّي|صمم|बना|लिख"),
  page: list("page|site|web|landing|tableau|dashboard|formulaire|app$|appli|jeu|game|outil|tool|simulateur|calculat|maquette|mockup|presentation|diapo|slide|rapport|report|cv$|portfolio|menu|invitation|invitacion|invito|convite|einladung|homepage|paginett|infographie|schema|graphique|chart|pagina|sitio|panel|formular|juego|informe|seite|webseite|bericht|spiel|sito|modulo|gioco|relatorio|jogo|页面|网页|网站|报告|仪表|游戏|ページ|サイト|レポート|ダッシュボード|ゲーム|صفحة|موقع|تقرير|لوحة|لعبة|पेज|साइट|रिपोर्ट|डैशबोर्ड|गेम|quiz|sondage|questionnaire|vitrine|boutique|blog|brochure|depliant|flyer|affiche|carte|catalogue|galerie|minuteur|convertisseur|calculett|frise|poll|survey|form$|shop|store$|leaflet|poster|catalog|gallery|timer|converter|calendar|calendrier|encuesta|cuestionario|tienda|folleto|cartel|galeria|umfrage|fragebogen|laden|rechner|broschure|plakat|kalender|sondaggio|negozio|volantino|locandina|vetrina|enquete|questionario|loja|folheto|cartaz|vitrine|网站|网店|商店|测验|问卷|表单|海报|博客|日历|クイズ|アンケート|フォーム|ショップ|ブログ|ポスター|カレンダー|اختبار|استبيان|نموذج|متجر|مدونة|ملصق|क्विज|क्विज़|सर्वे|फॉर्म|फ़ॉर्म|ब्लॉग|पोस्टर|वेबसाइट"),
  edit: list("ajoute|change|corrige|modifi|complete|mets|met$|remplace|enleve|retire|supprime|decale|deplace|rends|rend$|agrandi|redui|colore|refai|raccourci|traduis|arrete|reprend|add|update|fix|edit|remove|replace|move|pause|resume|stop|make|set$|put$|translate|shorten|anade|agrega|cambia|actualiza|quita|mueve|pon$|ander|aktualisier|erganz|entfern|verschieb|setz|aggiung|aggiorna|togli|sposta|metti|adicion|muda|mude|atualiz|tira|tire|coloque|添加|修改|更新|删|改|暂停|追加|変更|修正|削除|停止|直して|أضف|عدل|حدث|غير|أوقف|जोड़|बदल|अपडेट|हटा|रोक"),
  remember: list("memoris|memoriz|retiens|retenir|note que|note bien|note ca|prends note|souviens|rappelle-toi|rappelle toi|garde en tete|garde en memoire|sache que|remember|keep in mind|note that|make a note|take note|recuerda|ten en cuenta|merk|erinner|ricorda|tieni a mente|lembr|记住|记下|覚え|記憶|تذكر|احفظ|याद"),
  /** What a bot is told about itself, for a change to its instructions. */
  self: list("instruction|consigne|regle|profil|preference|comporte|personnalite|caractere|tutoie|vouvoie|desormais|dorenavant|a partir de maintenant|a l'avenir|toujours|jamais|a chaque fois|rule|behav|personality|from now on|always|never|every time|regla|perfil|comport|personalidad|a partir de ahora|siempre|nunca|anweisung|regel|profil|verhalt|ab jetzt|ab sofort|immer|niemals|istruzion|regol|profilo|d'ora in poi|sempre|mai$|instruc|regra|a partir de agora|指令|规则|资料|语气|以后|从现在|总是|永远|指示|ルール|プロフィール|口調|名前|これから|今後|いつも|必ず|تعليمات|قواعد|ملفي|أسلوبك|اسمك|من الآن|دائم|أبد|निर्देश|नियम|प्रोफ|अब से|हमेशा|कभी|你的|あなたの|君の|لونك|صورتك|तुम्हार|आपक|अपने निर्देश|अपना नाम|emoji|change de |changer de |mets-toi|sois$|soyez$|tu dois|parle-moi|parle moi|appelle-moi|appelle moi|reponds-moi|be more|be less|talk to me|call me|sprich|nenn mich|parlami|chiamami|hablame|llamame|fale comigo|me chame|表情|絵文字|إيموجي|इमोजी"),
  /** What the profile says of the owner. */
  owner: list("mon nom|mon prenom|mon adresse|mon entreprise|mon metier|mon fuseau|mon activite|ma societe|ma boite|ma ville|mes horaires|my name|my company|my business|my address|my job|my time zone|my timezone|my city|my hours|mi nombre|mi empresa|mi direccion|mein name|meine firma|meine adresse|mio nome|mia azienda|mio indirizzo|meu nome|minha empresa|meu endereco|我的名字|我的公司|会社|اسمي|شركتي|मेरा नाम|मेरी कंपनी"),
  note: list("note$|notes$|enregistre|save|garde|anota|apunta|guarda|notier|speicher|annota|salva|anote|guarde|保存|メモ|سجل|नोट|सहेज"),
  when: list("routine|chaque|tous les|toutes les|rappel|surveill|programm|planifi|quotidien|hebdo|previens|demain|ce soir|dans une heure|every|each|remind|daily|weekly|watch|monitor|schedul|tomorrow|tonight|cada|todos los|todas las|recuerd|diari|semanal|vigila|manana|jeden|jede|taglich|wochentlich|erinner|uberwach|morgen|ogni|ricorda|giornalier|settimanal|controlla|domani|lembr|todo dia|todos os|todas as|amanha|每天|每周|每个|提醒|监控|定时|明天|毎日|毎週|毎朝|リマインド|監視|明日|كل يوم|كل أسبوع|ذكرني|راقب|غدا|हर|रोज|याद दिला|निगरानी|कल"),
  learn: list("competence|skill|methode|procedure|marche a suivre|apprend|method|learn|habilidad|aprend|metodo|fahigkeit|lern|impar|habilidade|技能|学|方法|スキル|手順|覚え|مهارة|تعلم|कौशल|सीख"),
  help: list("delegu|assistant|en parallele|arriere-plan|arriere plan|sous-tache|helper|delegate|background|in parallel|ayudante|segundo plano|en paralelo|delega|helfer|hintergrund|parallel|aiutante|ajudante|助手|后台|并行|アシスタント|バックグラウンド|並行|مساعد|الخلفية|सहायक"),
  send: list("envoie|envoy|send|poste|inscri|enregistre|reserve|register|book|envia|registr|schick|sende|invia|prenota|reserv|发送|登记|预订|送って|登録|予約|أرسل|سجل|احجز|भेज|दर्ज|बुक"),
  push: list("pousse|push|depot|depose|repo$|commit|github|gitlab|pull request|pr$|issue|gist|release|推送|プッシュ|ادفع|पुश"),
  fill: list("rempli|commande|livr|achete|coordonnees|adresse|formulaire|facturation|fill|order|buy|deliver|ship|address|checkout|form$|rellen|pide|compra|entrega|direccion|bestell|kauf|liefer|formular|ausfull|ordina|consegn|indirizzo|compil|preench|pede|peca|encomend|endereco|填|订购|购买|下单|地址|送货|注文|購入|住所|入力|配送|املأ|اطلب|اشتر|عنوان|توصيل|भर|ऑर्डर|खरीद|पता|डिलीवर"),
  /** To make something, said otherwise (makesPage only: elsewhere these words mean too many other things). */
  build: list("invent|whip|monte|monter|montez|code$|code-|coder|codez|develop|realise|concoi|concev|bricole|mets en place|mettre en place|code me|craft|produce|set up|put together|montar|monta|montame|programa|desarrolla|arma$|armame|programmier|entwickl|gestalt|aufsetz|realizza|sviluppa|programma|crei|costruisc|desenvolv|construa|programe|搭建|开发|做个|做一个|弄一个|建一个|建个|作る|作り|作れ|開発|構築|つくって|صمم|برمج|طور|أعد|ابن|बनवा|तैयार|डिज़ाइन|डिजाइन"),
  /** To want something. */
  want: list("envie$|gostava|chahiye|voudr|voulons|veux|veut$|aimerai|souhait|besoin|faut$|faudra|need|want|quier|quisier|necesit|gustaria|falta$|mocht|brauch|vorrei|vorremmo|voglio|vogliamo|serve$|servirebbe|bisogno|quero|queremos|queria|preciso$|precisa$|precisamos|gostaria|想要|我要|需要|想做|要一个|要个|欲しい|ほしい|作りたい|必要|أريد|نريد|أحتاج|نحتاج|أرغب|चाहिए|चाहता|चाहती|चाहते|ज़रूरत|जरूरत"),
  /** To lay out what one has. */
  arrange: list("mets$|mettre$|mettez$|rassembl|regroup|affich|present|transform|organis|put$|gather|show|turn$|convert|pon$|ponme|reune|muestra|conviert|stell|zeig|verwandel|pack$|metti|raccogli|mostra|trasforma|coloca|coloque|reuna|mostre|transforme"),
  /** To look at something that exists: the page then is not one to make. */
  look: list("regard|voir$|vois$|lire$|lis$|lit$|analys|resum|consult|compar|verifi|ouvr|visit|cherch|trouv|compren|audit|avis$|aide$|look|see$|read|check|review|open|find|search|summar|understand|opinion|help|mira|ver$|leer|lee$|analiz|busca|revis|abr|ayuda|seh|schau|lies$|lesen|pruf|offne|such|hilfe|guard|leggi|leggere|vedere|cerca|apri|aiuto|ler$|leia|veja|olha|procur|abra|ajuda"),
  goOn: list("oui$|ok$|okay$|vas-y$|vas y|go$|continue|poursui|fais-le$|d'accord|yes$|yep$|sure$|go on|go ahead|do it|si$|dale$|vale$|continua|sigue|ja$|weiter|mach weiter|avanti|sim$|继续|好的|可以|是的|はい|続けて|お願い|نعم|تابع|हाँ|जारी"),
  deploy: list("deploi|deploy|livre$|release|desplieg|despliega|implant|部署|デプロイ|डिप्लॉय"), // and what publishwords.ts reads
};
export type WordKey = keyof typeof WORDS;
const said = (text: string, w: string) => (w.endsWith("$") ? ` ${text} `.includes(` ${w.slice(0, -1)} `) : /^[a-z]/.test(w) ? ` ${text}`.includes(` ${w}`) || text.includes(`'${w}`) : text.includes(w));
export const says = (text: string, ...keys: WordKey[]) => { const n = normalize(text); return keys.some((k) => WORDS[k].some((w) => said(n, w))); };

/** « ton nom », « your colour »: something of the bot itself, not what it makes (« ton rapport ») or thinks (« ton avis »). */
const ITS_OWN = /(?:^| )(?:ton|ta|tes|your|tu|tus|dein(?:e[nmrs]?)?|tuo|tua|tuoi|tue|seus?|suas?|teu) (?:(?:derni|premi|preced|nouvel|last|latest|previous|first|new|ultim|anterior|letzt|vorig|precedent)[^ ]* )?([^ ]+)/g;
const NOT_ITSELF = /^(?:avis|analys|resum|travail|list|recherch|brouillon|opini|draft|summar|work|search|trabaj|trabalh|lavor|arbeit|zusammen|mensa|messa|reponse|respuest|rispost|respost|antwort|answer|reply|replies|text|phrase|sentence|frase|satz|mail|e-mail|courriel|correo|traduc|traduz|translat|ubersetz|version|paragraph|parrafo|absatz|calcul|code$|codigo|titre|title|titul|titol|liste|lettre|letter|carta$|article|articul|articol|artig|plan$|proposition|proposal|devis|script)/;
/** Whether the owner speaks of the bot itself, or (`profile`) of what it keeps about them. */
export const aboutItself = (text: string, profile = false) => says(text, "self") || (profile && says(text, "owner")) || [...normalize(text).matchAll(ITS_OWN)].some(([, x]) => !says(x, "page") && !NOT_ITSELF.test(x));

/** Before the name of a page: one that exists (« cette page », « mon site »), or one to make (« une page »). */
const GIVEN = /^(?:de|du|des|cette|cet|ce|la|le|les|this|that|the|of|esta|este|esa|ese|el|dieser|diese|der|die|das|von|questa|questo|il|di|del|dell[aeo']?|dell'.*|dei|degli|nella|sulla|au|aux|al|alla|allo|desta|da|do)$/;
const NEW = /^(?:(?:[dlj]')?une?|deux|trois|an?|one|some|two|uno|una|unos|unas|eine?[nrsm]?|um|uma)$/;
/** « Fais la page », « create the page »: the page is there to be made. */
const THE = /^(?:la|le|les|the|der|die|das|el|il|lo|a|o)$/;
const CREATE = /^(?:re)?(?:cree|creer|fais|faire|faites|constru|fabri|genere|monte|develop|realise|concoi|code|create|make$|build|generate|design|crea|crie|cria|haz|hacer|genera|arma|erstell|mach|bau|gestalt|fai$|fare$|fammi|farmi|faca|faz|gere)/;
/** On what, inside what: the page is then where something is, not what is asked for. */
const WHERE = /^(?:sur|dans|depuis|sous|on|in|into|about|from|with|avec|sobre|en|con|auf|uber|aus|mit|ins|sulla|sullo|sul|su|nella|con|no|na|numa|em|com)$/;
/** Said of the page itself, right after its name: « un site pour… », « a page with… ». */
const FOR = /^(?:pour|sur|de|d'.*|du|des|avec|qui|que|ou|sans|comme|dans|en|for|about|with|that|which|of|on|to|in|where|like|from|para|sobre|con|donde|del|como|fur|uber|mit|zu|von|im|per|su|sul|sulla|che|di|com|sem)$/;
/** « Un site me demande mon numéro », « une carte a été refusée »: a sentence that tells something, and asks for no page. */
const TELLS = /^(?:parle|passe|vend|coute|coutent|ouvre|ferme|came|went|costs?|talks|me|te|se|nous|vous|[mts]'.*|ne|n'.*|ont|est|sont|etait|dit|demande|veut|peut|bloque|affiche|refuse|plante|marche|fonctionne|envoie|propose|vend|existe|arrive|manque|contient|is|are|was|has|have|had|can|could|asks?|asking|says?|shows?|keeps?|wants?|sells?|sent|does|doesn't|isn't|won't|ist|sind|war|hat|kann|fragt|zeigt|sagt|verlangt|es|son|era|ha|han|tiene|pide|dice|muestra|puede|sono|chiede|puo|tem|pede|diz|pode|esta)$/;
const OTHER = /^(?:une?|les?|la|l'.*|m[aeo][sn]?|t[ao]n?|s[ao]n?|an?|the|my|your|his|her|their|el|los|las|una|il|lo|gli|der|die|das|eine?[nrsm]?|os?|as|uma?)$/;
const LOOK_LAST = /^(?:an|durch|nach)?(?:lesen|sehen|schauen|suchen|finden|offnen|prufen)$/, MAKE_LAST = /^(?:erstellen|machen|bauen|gestalten|entwerfen|anlegen|programmieren|entwickeln|aufsetzen|basteln|generieren)$/;
/** A message that is the name of a page and what it is for: « Un site pour ma boulangerie », « A simple website ». */
function namesOne(w: string[], n: number): boolean {
  if (w.slice(1, n).some((v) => TELLS.test(v) || OTHER.test(v))) return false; // « un ami vend sa boutique »
  if (/^(?:pour|so)$/.test(w[n + 1] ?? "") && /^(?:que|that)$/.test(w[n + 2] ?? "")) return true;
  for (let i = n + 1, near = true; i < w.length; i++) {
    if ((TELLS.test(w[i]) || (w[i] === "a" && /^une?$/.test(w[0]))) && !FOR.test(w[i - 1])) return false;
    if (near && FOR.test(w[i])) near = false;
    if (near && (OTHER.test(w[i]) || i > n + 4)) return false;
  }
  return true;
}
/** What may stand between a « no » and the page it is said of: « ne me fais pas de page », « don't build me a page ». */
const VERBS = `(?:${[...WORDS.make, ...WORDS.build, ...WORDS.want].filter((v) => /^[a-z]/.test(v)).map((v) => (v.endsWith("$") ? v.slice(0, -1) : `${v}[^ ]*`)).join("|")})`;
/** « Un outil pour signer un PDF, tu connais ? »: asked whether there is one. */
const KNOWN = /connai[st]|connaissez|you know|know of|exist|y a[- ]t[- ]il|conoces|kennst|conosci|conhece|\d ?[€$£]/i;
/** Whom or what a page is for. */
const AIM = /^(?:pour|for|para|fur|per)$/;
/** « Je n'ai pas de site, fais-m'en un », « can you build one? »: the page is named before. */
const ONE = / (?:(?:m'|nous|lui|leur) )?en (?:faire|creer|monter|construire|fabriquer|coder|fais|cree|fabrique|monte|construis) (?:moi )?(?:une?|autre) | (?:fais|cree|fabrique|monte|construis) (?:m'|nous) en une? | (?:build|make|create|design|do)(?: me| us)? one | (?:set|put) one (?:up|together) | (?:haces|haz|hazme|creame|crea|hagas) una? | (?:mir|uns) (?:eine|einen|eins) (?:machen|bauen|erstellen|basteln) | (?:mach|bau|erstell) (?:mir|uns) (?:eine|einen|eins) | (?:me ne )?(?:fai|crei|prepari|faresti|creami|fammi) un[oa] | (?:cria|crie|faz|faca) uma? (?:para mim|pra mim) /, ALIKE = /^(?:$|(?:pour|for|to|para|per|fur|with|avec|con|like|comme|pareil|similaire|similar|now|maintenant|please|parecida|igual|uguale|too|aussi|instead|that|qui|and|et|de mon|rapide|quick) )/;
/** Whether these words (a sentence, or a part of one) ask for a page. `alone`: they may be the whole message. */
function asksToMake(w: string[], alone: boolean): boolean {
  return w.some((word, n) => {
    if (!says(word, "page") || saysNoBefore(w.slice(Math.max(0, n - 14), n).join(" "), VERBS)) return false;
    if (alone && n < 2 && !NEW.test(w[0]) && !GIVEN.test(w[0]) && w.slice(n + 1, n + 3).some((v) => AIM.test(v)) && !/\d/.test(w[n + 1])) return !w.some((v) => TELLS.test(v)); // « Website for my gym »
    if (/ (?:brauch|will|mocht)[a-z]* (?:ich|wir) (?:[^ ]+ )?nicht /.test(` ${w.slice(n + 1, n + 7).join(" ")} `)) return false; // « eine Webseite brauche ich nicht »
    if (w[n - 2] === "fait" && /^\d/.test(w[n - 1])) return false; // « le livre fait 320 pages »
    if (GIVEN.test(w[n - 1] ?? "")) return THE.test(w[n - 1]) && CREATE.test(w[n - 2] ?? "");
    const near = w.slice(Math.max(0, n - 4), n), far = w.slice(Math.max(0, n - 10), n);
    if (near.some((v) => says(v, "make", "build")) || says(near.join(" "), "build")) return true;
    if (/^(?:en|em|in|as|als|come|como)$/.test(w[n - 1] ?? "") && (/^(?:web|html|internet)/.test(w[n + 1] ?? "") || /^(?:site|web|sitio|sito)/.test(word))) return far.some((v) => says(v, "arrange", "make")) && !far.some((v) => says(v, "look"));
    // « une page », « une petite page web »: the article, and nothing after it that makes the page a part of something else.
    let one = -1;
    for (let i = n - 1; i >= Math.max(0, n - 4); i--) { if (NEW.test(w[i])) { one = i; break; } if (GIVEN.test(w[i]) || WHERE.test(w[i])) break; }
    if (one < 0) return false;
    if (one === 0) return alone && namesOne(w, n);
    if (/^(?:turn|transform|convert)/.test(w.slice(Math.max(0, one - 9), one).find((v) => says(v, "arrange")) ?? "")) return true; // « turn my resume into a website »
    const before = w.slice(Math.max(0, one - 6), one), after = w.slice(n + 1, n + 9);
    // « Fais de ce texte une page », « résume ce rapport dans une page web ».
    if (/^(?:fais|fait|faire|make|mach|haz|fai|faz)$/.test(before[0] ?? "") && /^(?:de|du|d'.*|of|from|out|aus|con|di)$/.test(before[1] ?? "")) return true;
    if (WHERE.test(w[one - 1]) || w[one - 1] === "as") { if (/^(?:web|html)$/.test(w[n + 1] ?? w[n - 1]) || /^web/.test(w[n - 1])) if (/^(?:resum|summar|riassum|zusammen|tradui|transl)/.test(before[0] ?? "")) return true; }
    if (WHERE.test(w[one - 1])) return w.slice(Math.max(0, one - 9), one).some((v) => says(v, "arrange", "make")) && !before.some((v) => says(v, "look"));
    // German says what to do with it at the end (« ich will eine Seite lesen », « kannst du mir eine Seite erstellen »).
    if (after.some((v) => LOOK_LAST.test(v))) return false;
    if (after.some((v) => MAKE_LAST.test(v))) return true;
    const wants = (v: string, i: number) => says(v, "want") || (v === "aime" && /aurais$/.test(before[i - 1] ?? "")) || (/^(?:d')?avoir$/.test(v) && before.slice(Math.max(0, i - 2), i).some((x) => /^(?:possible|pourrai|peux|bien|cherche)/.test(x))) || (v === "mir" && /^(?:kannst|konntest|wurdest) du$/.test(before.slice(i - 2, i).join(" "))) || (/^(?:like|love)$/.test(v) && /(?:^would|'d)$/.test(before[i - 1] ?? "")) || (v === "will" && /^(?:ich|er|sie)$/.test(before[i - 1] ?? "")) || (/^gerne?$/.test(v) && before.slice(0, i).some((x) => /^hatten?$/.test(x)));
    const wish = before.findLastIndex(wants);
    return wish >= 0 && !before.slice(wish + 1).some((v) => says(v, "look"));
  });
}
/**
 * Whether the owner asks for a page: « fais-moi une page », not « fais-moi un résumé de cette page ». The thing asked
 * for comes right after the verb (« monte-moi un site »), is what they want (« je voudrais un petit site »), where they
 * want things laid out (« mets ça sur une page »), or the message itself (« Un site pour ma boulangerie »).
 */
export function makesPage(text: string): boolean {
  if (says(text, "page") && parts(text).some((p) => { const n = ` ${normalize(p).replace(/-/g, " ").replace(/ m'en /g, " m' en ")} `, one = ONE.exec(n); return !!one && ALIKE.test(n.slice(one.index + one[0].length)); })) return true;
  let short = true; // so far, only a greeting: what comes next may still be the whole message
  return sentences(text).some((sentence) => {
    if (/[^\u0000-\u024f]/.test(normalize(sentence))) return says(sentence, "make", "build", "want") && says(sentence, "page") && !/谁|誰/.test(sentence) && !saysNoTo(sentence, [...WORDS.make, ...WORDS.build, ...WORDS.want], true); // scripts that do not space words the same way
    const pieces = [sentence, ...parts(sentence)], question = /[?？؟]/.test(sentence);
    return pieces.some((piece, i) => {
      // « à Lyon » is a place; « a » is what a page has or does: the same word once the accents are off.
      const w = plainly(` ${normalize(piece.normalize("NFC").replace(/(^|\s)à(?=\s)/gi, "$1dans"))} `, question).replace(/ (mir|uns|mal) ne /g, " $1 eine ").replace(/ (?:s'il (?:te|vous) plait|stp|svp|please|bitte|por favor|per favore|quand meme|aussi|vite|donc|juste|d'abord)(?= )/g, " ").split(" ").filter(Boolean), alone = short && (!question || (w.some((v) => AIM.test(v) || /^(?:avec|with|mit|con|com)$/.test(v)) && !KNOWN.test(sentence)));
      if (i && w.length > 3) short = false;
      return asksToMake(w, alone);
    });
  });
}
/** Whether the owner asks for this: the last part of what they say that speaks of it is not a refusal. */
export const asksFor = (text: string, ...keys: WordKey[]): boolean => parts(text).reduce((said, part) => { const no = saysNoTo(part, keys.flatMap((k) => WORDS[k]), true); return no === null ? said : !no; }, false);
