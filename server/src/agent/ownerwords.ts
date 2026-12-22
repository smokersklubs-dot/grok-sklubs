import { normalize } from "./grounding.js";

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
  page: list("page|site|web|landing|tableau|dashboard|formulaire|app$|appli|jeu|game|outil|tool|simulateur|calculat|maquette|mockup|presentation|diapo|slide|rapport|report|cv$|portfolio|menu|invitation|infographie|schema|graphique|chart|pagina|sitio|panel|formulario|juego|informe|seite|webseite|bericht|spiel|sito|modulo|gioco|relatorio|jogo|页面|网页|网站|报告|仪表|游戏|ページ|サイト|レポート|ダッシュボード|ゲーム|صفحة|موقع|تقرير|لوحة|لعبة|पेज|साइट|रिपोर्ट|डैशबोर्ड|गेम|quiz|sondage|questionnaire|vitrine|boutique|blog|brochure|depliant|flyer|affiche|carte|catalogue|galerie|minuteur|convertisseur|calculett|frise|poll|survey|form$|shop|store$|leaflet|poster|catalog|gallery|timer|converter|calendar|calendrier|encuesta|cuestionario|tienda|folleto|cartel|galeria|umfrage|fragebogen|laden|rechner|broschure|plakat|kalender|sondaggio|negozio|volantino|locandina|vetrina|enquete|questionario|loja|folheto|cartaz|vitrine|网站|网店|商店|测验|问卷|表单|海报|博客|日历|クイズ|アンケート|フォーム|ショップ|ブログ|ポスター|カレンダー|اختبار|استبيان|نموذج|متجر|مدونة|ملصق|क्विज|क्विज़|सर्वे|फॉर्म|फ़ॉर्म|ब्लॉग|पोस्टर|वेबसाइट"),
  edit: list("ajoute|change|corrige|modifi|complete|mets|met$|remplace|enleve|retire|supprime|decale|deplace|rends|rend$|agrandi|redui|colore|refai|raccourci|traduis|arrete|reprend|add|update|fix|edit|remove|replace|move|pause|resume|stop|make|set$|put$|translate|shorten|anade|agrega|cambia|actualiza|quita|mueve|pon$|ander|aktualisier|erganz|entfern|verschieb|setz|aggiung|aggiorna|togli|sposta|metti|adicion|muda|mude|atualiz|tira|tire|coloque|添加|修改|更新|删|改|暂停|追加|変更|修正|削除|停止|直して|أضف|عدل|حدث|غير|أوقف|जोड़|बदल|अपडेट|हटा|रोक"),
  remember: list("memoris|memoriz|retiens|retenir|note que|note bien|note ca|prends note|souviens|rappelle-toi|rappelle toi|garde en tete|garde en memoire|sache que|remember|keep in mind|note that|make a note|take note|recuerda|ten en cuenta|merk|erinner|ricorda|tieni a mente|lembr|记住|记下|覚え|記憶|تذكر|احفظ|याद"),
  /** What a bot is told about itself or about its owner, for a change to its instructions or to the shared profile. */
  self: list("instruction|consigne|regle|profil|preference|comporte|personnalite|caractere|tutoie|vouvoie|desormais|dorenavant|a partir de maintenant|a l'avenir|toujours|jamais|a chaque fois|mon nom|mon prenom|mon adresse|mon entreprise|mon metier|mon fuseau|mon activite|ma societe|ma boite|ma ville|mes horaires|rule|behav|personality|from now on|always|never|every time|my name|my company|my business|my address|my job|my time zone|my timezone|my city|my hours|regla|perfil|comport|personalidad|a partir de ahora|siempre|nunca|mi nombre|mi empresa|mi direccion|anweisung|regel|profil|verhalt|ab jetzt|ab sofort|immer|niemals|mein name|meine firma|meine adresse|istruzion|regol|profilo|d'ora in poi|sempre|mai$|mio nome|mia azienda|mio indirizzo|instruc|regra|a partir de agora|meu nome|minha empresa|meu endereco|指令|规则|资料|语气|以后|从现在|总是|永远|我的名字|我的公司|指示|ルール|プロフィール|口調|名前|これから|今後|いつも|必ず|会社|تعليمات|قواعد|ملفي|أسلوبك|اسمك|من الآن|دائم|أبد|اسمي|شركتي|निर्देश|नियम|प्रोफ|अब से|हमेशा|कभी|मेरा नाम|मेरी कंपनी|你的|あなたの|君の|لونك|صورتك|तुम्हार|आपक|अपने निर्देश|अपना नाम"),
  note: list("note$|notes$|enregistre|save|garde|anota|apunta|guarda|notier|speicher|annota|salva|anote|guarde|保存|メモ|سجل|नोट|सहेज"),
  when: list("routine|chaque|tous les|toutes les|rappel|surveill|programm|planifi|quotidien|hebdo|previens|demain|ce soir|dans une heure|every|each|remind|daily|weekly|watch|monitor|schedul|tomorrow|tonight|cada|todos los|todas las|recuerd|diari|semanal|vigila|manana|jeden|jede|taglich|wochentlich|erinner|uberwach|morgen|ogni|ricorda|giornalier|settimanal|controlla|domani|lembr|todo dia|todos os|todas as|amanha|每天|每周|每个|提醒|监控|定时|明天|毎日|毎週|毎朝|リマインド|監視|明日|كل يوم|كل أسبوع|ذكرني|راقب|غدا|हर|रोज|याद दिला|निगरानी|कल"),
  learn: list("competence|skill|methode|procedure|marche a suivre|apprend|method|learn|habilidad|aprend|metodo|fahigkeit|lern|impar|habilidade|技能|学|方法|スキル|手順|覚え|مهارة|تعلم|कौशल|सीख"),
  help: list("delegu|assistant|en parallele|arriere-plan|arriere plan|sous-tache|helper|delegate|background|in parallel|ayudante|segundo plano|en paralelo|delega|helfer|hintergrund|parallel|aiutante|ajudante|助手|后台|并行|アシスタント|バックグラウンド|並行|مساعد|الخلفية|सहायक"),
  send: list("envoie|envoy|send|poste|inscri|enregistre|reserve|register|book|envia|registr|schick|sende|invia|prenota|reserv|发送|登记|预订|送って|登録|予約|أرسل|سجل|احجز|भेज|दर्ज|बुक"),
  push: list("pousse|push|depot|depose|repo$|commit|github|gitlab|pull request|pr$|issue|gist|release|推送|プッシュ|ادفع|पुश"),
  fill: list("rempli|commande|livr|achete|coordonnees|adresse|formulaire|facturation|fill|order|buy|deliver|ship|address|checkout|form$|rellen|pide|compra|entrega|direccion|bestell|kauf|liefer|formular|ausfull|ordina|consegn|indirizzo|compil|preench|pede|peca|encomend|endereco|填|订购|购买|下单|地址|送货|注文|購入|住所|入力|配送|املأ|اطلب|اشتر|عنوان|توصيل|भर|ऑर्डर|खरीद|पता|डिलीवर"),
  /** To make something, said otherwise (makesPage only: elsewhere these words mean too many other things). */
  build: list("monte|monter|montez|code$|code-|coder|codez|develop|realise|concoi|concev|bricole|mets en place|mettre en place|code me|craft|produce|set up|put together|montar|monta|montame|programa|desarrolla|arma$|armame|programmier|entwickl|gestalt|aufsetz|realizza|sviluppa|programma|crei|costruisc|desenvolv|construa|programe|搭建|开发|做个|做一个|弄一个|建一个|建个|作る|作り|作れ|開発|構築|つくって|صمم|برمج|طور|أعد|ابن|बनवा|तैयार|डिज़ाइन|डिजाइन"),
  /** To want something. */
  want: list("voudr|voulons|veux|veut$|aimerai|souhait|besoin|faut$|faudra|need|want|quier|quisier|necesit|gustaria|falta$|mocht|brauch|vorrei|vorremmo|voglio|vogliamo|serve$|servirebbe|bisogno|quero|queremos|queria|preciso$|precisa$|precisamos|gostaria|想要|我要|需要|想做|要一个|要个|欲しい|ほしい|作りたい|必要|أريد|نريد|أحتاج|نحتاج|أرغب|चाहिए|चाहता|चाहती|चाहते|ज़रूरत|जरूरत"),
  /** To lay out what one has. */
  arrange: list("mets$|mettre$|mettez$|rassembl|regroup|affich|present|transform|organis|put$|gather|show|turn$|convert|pon$|ponme|reune|muestra|conviert|stell|zeig|verwandel|pack$|metti|raccogli|mostra|trasforma|coloca|coloque|reuna|mostre|transforme"),
  /** To look at something that exists: the page then is not one to make. */
  look: list("regard|voir$|vois$|lire$|lis$|lit$|analys|resum|consult|compar|verifi|ouvr|visit|cherch|trouv|compren|audit|avis$|aide$|look|see$|read|check|review|open|find|search|summar|understand|opinion|help|mira|ver$|leer|lee$|analiz|busca|revis|abr|ayuda|seh|schau|lies$|lesen|pruf|offne|such|hilfe|guard|leggi|leggere|vedere|cerca|apri|aiuto|ler$|leia|veja|olha|procur|abra|ajuda"),
  /** To put something on the web, in the languages that do not space their words the same way (the others: ONLINE). */
  online: list("放到网上|放到网络上|挂到网上|放上网|挂上网|托管|ネットに上げ|ネットにあげ|ネットに公開|ホストし|ウェブに|على الإنترنت|على الانترنت|استضف|استضافة|ऑनलाइन कर|ऑनलाइन डाल|ऑनलाइन लगा|होस्ट कर"),
  goOn: list("oui$|ok$|okay$|vas-y$|vas y|go$|continue|poursui|fais-le$|d'accord|yes$|yep$|sure$|go on|go ahead|do it|si$|dale$|vale$|continua|sigue|ja$|weiter|mach weiter|avanti|sim$|继续|好的|可以|是的|はい|続けて|お願い|نعم|تابع|हाँ|जारी"),
  deploy: list("publi|deploi|deploy|mets en ligne|mettre en ligne|mise en ligne|livre$|release|put online|go live|desplieg|despliega|veroffentlich|pubblic|implant|发布|部署|上线|公開|デプロイ|انشر|प्रकाशित|डिप्लॉय"),
};
export type WordKey = keyof typeof WORDS;
const said = (text: string, w: string) => (w.endsWith("$") ? ` ${text} `.includes(` ${w.slice(0, -1)} `) : /^[a-z]/.test(w) ? ` ${text}`.includes(` ${w}`) || text.includes(`'${w}`) : text.includes(w));
export const says = (text: string, ...keys: WordKey[]) => { const n = normalize(text); return keys.some((k) => WORDS[k].some((w) => said(n, w))); };

/** « Mets-la en ligne », « host it »: the words that put something on the web, the thing named or not between them. */
const ONLINE = [
  /\b(?:mets|met|mettre|mettez|passe|passer|poste|poster)\b.{0,60}\ben ligne\b/, /\bheberg(?:e|er|es|ez)[- ](?:la|le|les|ca|cela|ce|cet|cette|mon|ma|mes|notre|tout)\b/,
  /\b(?:put|get|make|bring|push|take) (?:it|this|that|them|(?:the|my|our) [\w-]+)(?: [\w-]+){0,2} (?:online|live)\b/, /\bhost(?:ing)? (?:it|this|that|them|the|my|our)\b/,
  /\b(?:pon|ponlo|ponla|poner|ponerla|ponerlo|sube|subir|cuelga|colgar)\b.{0,60}\ben linea\b/, /\b(?:subelo|subela|cuelgalo|cuelgala|alojalo|alojala)\b/,
  /\b(?:stell|stelle|stellen|bring|bringe|setz|setze|nimm|schalte)\b.{0,60}\b(?:online|ins netz)\b(?!-)/, /\bhoste[n]? (?:es|sie|die|das|den|meine|meinen)\b/,
  /\b(?:metti|mettila|mettilo|mettere|metterla|metterlo|carica|caricala|caricalo|manda|porta)\b.{0,60}\bonline\b/, /\bospita(?:la|lo)\b/,
  /\b(?:coloca|coloque|colocar|poe|ponha|bota|bote|sobe|suba|deixa)\b.{0,60}\b(?:no ar|online)\b/, /\bhosped(?:a|e|ar) (?:a|o|isso|essa|esse|minha|meu)\b/,
];
/** « ton nom », « your colour »: something of the bot itself, not what it makes (« ton rapport ») or thinks (« ton avis »). */
const ITS_OWN = /(?:^| )(?:ton|ta|tes|your|tu|tus|dein(?:e[nmrs]?)?|tuo|tua|tuoi|tue|seus?|suas?|teu) ([^ ]+)/g;
const NOT_ITSELF = /^(?:avis|analys|resum|travail|list|recherch|brouillon|opini|draft|summar|work|search|trabaj|trabalh|lavor|arbeit|zusammen|mensaje|message$)/;
export const aboutItself = (text: string) => says(text, "self") || [...normalize(text).matchAll(ITS_OWN)].some(([, x]) => !says(x, "page") && !NOT_ITSELF.test(x));

export const putsOnline = (text: string) => { const n = normalize(text); return ONLINE.some((re) => re.test(n)) || says(text, "online"); };

/** Before the name of a page: one that exists (« cette page », « mon site »), or one to make (« une page »). */
const GIVEN = /^(?:de|du|des|cette|cet|ce|la|le|les|this|that|the|of|esta|este|esa|ese|el|dieser|diese|der|die|das|von|questa|questo|il|di|del|desta|da|do)$/;
const NEW = /^(?:(?:[dlj]')?une?|deux|trois|an?|one|some|two|uno|una|unos|unas|eine?[nrsm]?|um|uma)$/;
/** On what, inside what: the page is then where something is, not what is asked for. */
const WHERE = /^(?:sur|dans|depuis|sous|on|in|about|from|with|avec|sobre|en|con|auf|uber|aus|mit|sulla|sullo|sul|su|con|no|na|em|com)$/;
/**
 * Whether the owner asks for a page: « fais-moi une page », not « fais-moi un résumé de cette page ». The thing asked
 * for comes right after the verb (« monte-moi un site »), is what they want (« je voudrais un petit site »), where they
 * want things laid out (« mets ça sur une page »), or the message itself (« Un site pour ma boulangerie »).
 */
export function makesPage(text: string): boolean {
  // What is asked stands at one end of a long message; what is pasted in it asks for nothing.
  const w = normalize(text.length > 8000 ? `${text.slice(0, 4000)} ${text.slice(-4000)}` : text).split(" ");
  if (/[^\u0000-\u024f]/.test(w.join(""))) return says(text, "make", "build", "want") && says(text, "page"); // scripts that do not space words the same way
  const at = w.flatMap((x, i) => (says(x, "page") ? [i] : []));
  return at.some((n) => {
    if (GIVEN.test(w[n - 1] ?? "")) return false;
    if (w.slice(Math.max(0, n - 4), n).some((v) => says(v, "make", "build")) || says(w.slice(Math.max(0, n - 4), n).join(" "), "build")) return true;
    // « une page », « une petite page web »: the article, and nothing after it that makes the page a part of something else.
    let one = -1;
    for (let i = n - 1; i >= Math.max(0, n - 4); i--) { if (NEW.test(w[i])) { one = i; break; } if (GIVEN.test(w[i]) || WHERE.test(w[i])) break; }
    if (one < 0) return false;
    if (one === 0) return true;
    const before = w.slice(Math.max(0, one - 6), one);
    if (WHERE.test(w[one - 1])) return w.slice(Math.max(0, one - 9), one).some((v) => says(v, "arrange", "make")) && !before.some((v) => says(v, "look"));
    const wants = (v: string, i: number) => says(v, "want") || (v === "like" && /(?:^would|'d)$/.test(before[i - 1] ?? "")) || (v === "will" && /^(?:ich|er|sie)$/.test(before[i - 1] ?? ""));
    const wish = before.findLastIndex(wants);
    // German says what to do with it at the end (« ich will eine Seite lesen »).
    return wish >= 0 && !before.slice(wish + 1).some((v) => says(v, "look")) && !/^(?:an|durch|nach)?(?:lesen|sehen|schauen|suchen|finden|offnen|prufen)$/.test(w[n + 1] ?? "");
  });
}
