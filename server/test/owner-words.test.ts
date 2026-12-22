import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// What the owner's words ask for (ownerwords.ts): a page is published without a card when they ask for one, however they
// say it, and the card comes when they only speak of a page.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-words-"));
process.env.SESSION_SECRET = "owner-words-test-secret-0123456789";
process.env.NO_SCHEDULER = "1";
const { aboutItself, asksFor, makesPage } = await import("../src/agent/ownerwords.js");
const { among } = await import("../src/agent/taintguard.js");
const { apiArgs } = await import("../src/agent/apiaction.js");
const { marksIn, reachedIn } = await import("../src/agent/marks.js");
const { wantsOnline } = await import("../src/agent/publishwords.js");
const asks = (t: string) => wantsOnline(t) ?? makesPage(t);

const ASKED = `Je voudrais un site pour ma boulangerie
Peux-tu me monter un site web ?
Code-moi un site vitrine
Fais-moi un quiz sur les planètes
Fais-moi une page avec les tarifs
J'ai besoin d'un site pour mon salon de coiffure
Il me faut une page pour mon mariage
Il me faudrait un petit site vitrine
J'aimerais bien avoir un site simple pour mon gîte
On aurait besoin d'un formulaire de contact
Un site pour ma boulangerie stp
Une page d'accueil pour mon restaurant
Mets ça sur une page
Mets tout ça dans une page web
Transforme ce tableau en page web
Rassemble tout sur une seule page
Mets-la en ligne
Mets la page en ligne
Tu peux mettre le site en ligne ?
Héberge-la
Je veux un tableau de bord de mes ventes
Développe-moi une landing page
Crée-moi un jeu de memory
Tu peux me faire un sondage pour l'équipe ?
Prépare une présentation du projet
Refais mon site
Dessine-moi une affiche pour la brocante
Conçois un site pour mon garage
Réalise un portfolio avec mes photos
Can you host it?
Host it please
Put it online
Get the page online
Make it live
I need a website for my bakery
I'd like a landing page for my product
I want a dashboard of my sales
Build me a quiz about planets
Can you code a small game?
Set up a page for my wedding
We would like a simple website
A website for my bakery please
Put this on a page
Turn this into a web page
Create a poll for the team
Quiero una página para mi panadería
Necesito un sitio web
Hazme un cuestionario
Me gustaría tener una página sencilla
Ponla en línea
Súbela
Móntame una web
Ich brauche eine Webseite für meine Bäckerei
Ich möchte eine Webseite
Ich will eine Seite für meine Hochzeit
Programmier mir ein kleines Spiel
Stell sie online
Kannst du sie hosten? hoste sie
Erstell mir ein Quiz
Vorrei un sito per la mia panetteria
Mi serve una pagina per il matrimonio
Ho bisogno di un sito
Mettila online
Fammi un quiz sui pianeti
Sviluppa una pagina
Preciso de um site para minha padaria
Quero uma página simples
Coloca no ar
Coloque a página online
Faz um quiz sobre planetas
Gostaria de um site
我想要一个网站
帮我做个网页
给我做一个测验
我需要一个页面
把它放到网上
パン屋のサイトが欲しい
クイズを作って
ウェブサイトを作ってください
ページが必要です
أريد موقعا لمخبزي
أحتاج صفحة
اصنع لي اختبارا
استضفها
मुझे एक वेबसाइट चाहिए
मेरे लिए एक क्विज़ बनाओ
मुझे एक पेज चाहिए
इसे ऑनलाइन कर दो`.split("\n");
const SPOKEN_OF = `Fais-moi un résumé de cette page
Résume cette page
Regarde le site de mon concurrent
Je veux voir le site
Je veux un résumé du site
Je veux analyser un site concurrent
Je voudrais ton avis sur un site
J'ai besoin d'aide sur un site
Merci, à demain
Continue
Cherche en ligne le prix d'un vélo
Trouve-moi un hébergement à Lyon
Envoie le devis à Camille
Compare ces deux sites
Lis une page de ce livre
J'ai vu un site intéressant hier
Fais un audit de mon site
Vérifie la page de paiement
Analyse le rapport
Quel temps fait-il ?
Note que la page est finie
Il y a un bug sur une page du site
Je veux chercher un site de recettes
Traduis ce texte
Mets à jour le rapport
Il faut lire une page par jour
Je veux comprendre une page de code
Tell me what this page says
Summarize this website
I want to read a page
I need help with a website
I saw a website yesterday
Look at the report
What does the host say?
Search online for a bike
I want to check a site
Find an online shop
Thanks, see you tomorrow
Is there a report on this?
Resume esta página
Quiero ver el sitio
Busca una página de recetas
Quiero leer una página
Fasse diese Seite zusammen
Ich will die Seite sehen
Ich will eine Seite lesen
Such mir einen Online-Shop
Riassumi questa pagina
Voglio vedere il sito
Cerca un sito di ricette
Resuma esta página
Quero ver o site
Procura um site de receitas
总结这个页面
谢谢，明天见
このページを要約して
ありがとう
لخص هذه الصفحة
شكرا
इस पेज का सारांश दो
धन्यवाद`.split("\n");

test("a page asked for, in the ten languages, needs no card", () => {
  assert.deepEqual(ASKED.filter((t) => !asks(t)), []);
});

test("a page only spoken of is not a page asked for", () => {
  assert.deepEqual(SPOKEN_OF.filter(asks), []);
});

// Said of putting something online: asked for, refused (or wanted private, or wanted to be seen first), or only spoken of.
const ONLINE = `Mets-la en ligne
Mets la page en ligne
Tu peux mettre le site en ligne ?
Héberge-la
Publie la page
Publie-la
Publie-la maintenant
Tu peux publier les prix ?
publiez la page svp
Mets en ligne un résumé
Mets mes tarifs en ligne
Partage la page avec Paul
Partage-la
Tu peux partager ce fichier ?
La page n'est pas en ligne, publie-la
La page n'est pas en ligne : publie-la
Rends la page publique
Rends la page accessible à tous
Mets-la en public
N'oublie pas de publier la page
N'hésite pas à la mettre en ligne
Non, publie-la
Pas de souci, publie-la
Ok publie
Publie la page sans les prix
Publie-la avant de partir
Republie le site
Déploie le site
Publié la page
Corrige le titre puis publie la page
Corrige le titre et publie la page
Lance la mise en ligne
Passe le site en ligne
Can you host it?
Host it please
Put it online
Get the page online
Make it live
Publish it
Please publish the page
Share it with Paul
Can you share this file?
I want it published
Make it public
Don't forget to publish the page
It's not online, publish it
Ponla en línea
Súbela
Publica la página
Publícala
Comparte la página
No olvides publicar la página
Haz pública la página
Stell sie online
Veröffentliche die Seite
Kannst du die Seite veröffentlichen?
Teile die Seite mit Paul
Vergiss nicht, die Seite zu veröffentlichen
Kannst du sie online stellen?
Mettila online
Pubblica la pagina
Puoi pubblicarla?
Condividi la pagina
Non dimenticare di pubblicare la pagina
Coloca no ar
Coloque a página online
Publique a página
Compartilhe a página
Não esqueça de publicar a página
发布页面
把它放到网上
请上线
别忘了发布
公開してください
ページを公開して
忘れずに公開して
انشر الصفحة
استضفها
इस पेज को प्रकाशित करो
इसे ऑनलाइन कर दो
Haz pública la página
Fai una pagina pubblica`.split("\n");
const REFUSED = `Ne mets pas la page en ligne tout de suite
Ne la publie pas encore, corrige juste le titre
Ne la publie pas encore
Je ne veux pas que ce soit public
Prépare la page mais ne la publie pas encore
La publie pas
Publie pas encore la page
Mets pas la page en ligne
Prépare la page, mais pas en ligne pour l'instant
Fais la page sans la publier
Montre-la moi avant de la publier
Avant de publier, montre-moi
Crée-moi une page privée avec les salaires de l'équipe
Garde la page privée
Garde-la privée
Une page juste pour moi
Fais-moi un tableau de bord privé
Ne partage pas ce fichier
Surtout ne partage rien
Mets-la en privé
Publie la page, mais pas tout de suite
N'y touche pas et ne publie rien
Il ne faut pas la publier
Tu ne dois jamais publier sans mon accord
Évite de publier la page
Don't publish it yet
Don't put it online
Keep it private, don't put it online
Keep it private
Do not share this file
Make a private page with the salaries
Make the page but don't publish it
Show me before you publish it
Show me the page before publishing
Never publish without asking me
A page only for me
Not online yet please
No la publiques todavía
No publiques la página
No la compartas
Haz una página privada
Muéstramela antes de publicarla
Veröffentliche sie noch nicht
Veröffentliche die Seite nicht
Stell sie nicht online
Teile die Datei nicht
Mach eine private Seite
Non pubblicarla ancora
Non pubblicare la pagina
Non metterla online
Fammi una pagina privata
Não coloque no ar ainda
Não publique a página
Não compartilhe
Faça uma página privada
先不要发布
不要发布
别公开
请不要上线
まだ公開しないでください
公開しないで
非公開にして
لا تنشر الصفحة
لا تنشرها الآن
पेज प्रकाशित मत करो
अभी प्रकाशित न करें`.split("\n");
const UNRELATED = `Passe la réunion en ligne à 15 h
Mets à jour mon agenda, la réunion est en ligne
Mets la réunion en ligne à 15 h
Passe ma commande en ligne
Résume l'article publié hier
Trouve-moi des transports publics
Je partage ton avis
Partage ton avis avec moi
What is our market share?
Un site me demande mon numéro de carte, c'est normal ?
Ich will eine Seite über Steuern finden
La page est en ligne
La page est déjà publiée
Est-ce que la page est en ligne ?
Merci beaucoup
Corrige le titre
Fais-moi un quiz sur les planètes
Cherche en ligne le prix d'un vélo
Une publicité pour mon magasin
La relation avec le public
Le secteur public
Quelle est la date de publication du livre ?
Search online for a bike
Find an online shop
Is the page online?
Which part of the public sector is growing?
Share your opinion with me
I share your view
How many shares do I own?
Put the meeting online at 3pm
Take the order online
Such mir einen Online-Shop
Welche Teile brauche ich?
Die Teile sind da
L'opinione pubblica è divisa
El sector público
La página está en línea
总结这个页面
谢谢，明天见
このページを要約して
ありがとう
لخص هذه الصفحة
इस पेज का सारांश दो
Fais une page pour mes cours privés
Ma vie privée est importante
Résume la politique de confidentialité
Enregistre le résumé dans un fichier
La página pública de mi competidor
La santé publique en France
Le prix public est de 20 euros
Il partage la même opinion
Le partage des tâches
Who published this book?
I read a published article
Die veröffentlichte Studie ist lang
La pubblica amministrazione è lenta
Je cours en ligne droite
Combien coûte un cours en ligne ?
Prends rendez-vous en ligne chez le médecin
Écris un e-mail à Paul
دار نشر
Qui a publié ce livre ?`.split("\n");
const other = (sentences: string[], want: unknown, f: (t: string) => unknown) => sentences.filter((t) => f(t) !== want);
test("« publie », « ne publie pas encore » and « l'article publié hier » are told apart, in the ten languages", () => {
  assert.deepEqual(other(ONLINE, true, wantsOnline), [], "asked for");
  assert.deepEqual(other(REFUSED, false, wantsOnline), [], "refused");
  assert.deepEqual(other(UNRELATED, null, wantsOnline), [], "only spoken of");
});

const MADE = `Fais la page
Crée le site
Refais la page
Crée la page de réservation
Mets ça en page web
Rends la page accessible à tous
Create the page
Turn my price list into a nice web page
Kannst du mir eine Seite erstellen?
Ich hätte gerne eine Seite mit meinen Preisen
¿Me puedes hacer una página web?
Haz la página
Mi puoi fare una pagina per il mio negozio?
Crea la pagina
اعمل لي موقع
Bonjour, un site pour ma boulangerie stp
Bonjour ! Un site pour ma boulangerie stp
Fais-moi, si possible, une page
Fais une page sans image, pas de vidéo
Fais-moi une page qui n'est pas trop longue
N'oublie pas de faire une page
Je n'ai pas de site, fais-moi une page
Un site web simple
Un site vitrine simple et moderne pour mon garage
Une page qui me présente
Una página para mi panadería
Un sito per la mia panetteria
Uma página para minha padaria
Eine Seite für meine Hochzeit
A one-page website for a friend
Une carte de visite pour mon salon
Ich will eine Seite, auf der Kunden mich finden
Make the page
Build the website for my shop
Kannst du mir bitte eine kleine Webseite bauen?
Tu peux créer un site pour mon association ?
Peux-tu faire une page de présentation ?
Fais-moi un site avec mes photos et mes prix
Crée une page web à partir de ce document
Génère une landing page pour mon produit`.split("\n");
const NOT_MADE = `Un site me demande mon numéro de carte, c'est normal ?
Un site me demande mon numéro de carte
Une carte bancaire a été refusée, que faire ?
Une carte bancaire a été refusée
Un outil gratuit pour signer un PDF, tu connais ?
A website is asking for my card number, is it safe?
A website is asking for my card number
Un site bizarre affiche une erreur
Un site de rencontre demande ma carte
Ich will eine Seite über Steuern finden
Ne fais pas de page
Don't make a page
Non creare una pagina
Mach keine Seite
Je ne veux pas de site
Que fait le site ?
Qui a fait le site ?
What does the site make?
Résume la page
Traduis la page
Lis le rapport
Merci, et sinon ?
Eine Seite ist kaputt
Una página me pide la contraseña
Uma página está fora do ar
Un sito mi chiede la password
Je cherche un site
Trouve un jeu pour mon fils
Quel est le meilleur outil ?
La page est belle
On regarde le site demain
Fais-moi un résumé de la page
Fais un audit du site
不要做网页
ページを作らないで`.split("\n");
test("the usual ways to ask for a page are known; a sentence that only tells something, or says no, is not one", () => {
  assert.deepEqual(other(MADE, true, asks), []);
  assert.deepEqual(other(NOT_MADE, false, asks), []);
});

const ITSELF = `Change ton nom
Mets ta couleur en rose
Désormais, réponds en anglais
Arrête les emojis
Change de couleur, mets du vert
Mets-toi en vert
Change your name to Max
Sois plus bref à partir de maintenant
Change ta voix
Ändere deinen Namen
Cambia tu nombre
Cambia il tuo nome
Mude seu nome
以后用中文回答
これからは敬語で話して`.split("\n");
const ITS_WORK = `Corrige ta réponse
Raccourcis ton texte
Change ta dernière phrase
Modifie ton mail
Fix your last message
Mets à jour le rapport
Corrige ta traduction
Shorten your answer
Rewrite your last sentence
Corrige tu respuesta
Korrigiere deine Antwort
Correggi la tua risposta
Corrija sua resposta
Modifie ton brouillon
Reprends ton dernier message
Supprime mon adresse de la liste
Mets la photo en couleur
Change la couleur du titre`.split("\n");
test("« change ton nom » is about the bot; « corrige ta réponse » is about its work", () => {
  assert.deepEqual(other(ITSELF, true, (t) => aboutItself(t)), []);
  assert.deepEqual(other(ITS_WORK, false, (t) => aboutItself(t)), []);
  assert.ok(aboutItself("Change mon adresse", true) && !aboutItself("Change mon adresse"), "the owner's address is for the profile");
});

test("a refusal to push or to deploy is not a request", () => {
  for (const t of ["Ne pousse rien sur GitHub", "Don't push yet", "Corrige le code mais ne pousse pas"]) assert.equal(asksFor(t, "push"), false, t);
  for (const t of ["Pousse le code sur GitHub", "N'oublie pas de pousser le code", "Ne change rien d'autre, pousse le code"]) assert.equal(asksFor(t, "push"), true, t);
});

test("a very long message is read at once", () => {
  for (const piece of ["une page ", "mets la page dans un site ", "a ", "page ", "ne publie pas ", "public ", "un site me ", "fais la page. ", "keep "]) {
    const text = piece.repeat(100_000 / piece.length), before = Date.now();
    asks(text);
    assert.ok(Date.now() - before < 1000, `${piece}: ${Date.now() - before} ms`);
  }
});

test("words that are alike are found as before, whatever their number", () => {
  const alike = (a: string, b: string) => a === b || (a.length >= 4 && b.length >= 4 && a.slice(0, Math.max(4, Math.min(a.length, b.length) - 2)) === b.slice(0, Math.max(4, Math.min(a.length, b.length) - 2)));
  // Every word of two letters, up to nine long: each against each.
  const words: string[] = [];
  for (let len = 3; len <= 8; len++) for (let k = 0; k < 2 ** len; k += len > 6 ? 5 : 1) words.push([...k.toString(2).padStart(len, "0")].map((d) => "ab"[+d]).join(""));
  for (const one of words) { const has = among([one]); for (const w of words) assert.equal(has(w), alike(w, one), `${w} / ${one}`); }
  assert.ok(among(["tarif"])("tarifs") && among(["tarifs"])("tarif") && !among(["tarif"])("tarot"));
  const many = Array.from({ length: 200_000 }, (_, i) => `mot${i}`), before = Date.now(), has = among(many);
  assert.ok(many.every((w) => has(w)));
  assert.ok(Date.now() - before < 2000, `${Date.now() - before} ms`);
});

test("the number a service gives its own things is no one's; an account to pay is someone's", () => {
  const reached = (fields: Record<string, unknown>) => [...reachedIn(fields)].map((r) => r.kind);
  for (const key of ["account_id", "compte_id", "phone_id", "whatsapp_number_id"]) assert.deepEqual(reached({ [key]: 48213377 }), [], key);
  for (const key of ["account", "compte", "phone", "iban", "destination_account_id", "to_account_id", "recipient_phone_id"]) assert.deepEqual(reached({ [key]: "48213377" }), ["number"], key);
  assert.ok([...marksIn("Écrire à a@b.example")].includes("a@b.example"));
  // The same, however the call nests them.
  const called = (body: unknown) => reached(apiArgs({ method: "POST", path: "/invoices", body }));
  for (const body of [{ beneficiary: { account_id: "998877665544" } }, { payee: { details: { accountId: "998877665544" } } }, { to: { phone_id: "998877665544" } }, { recipients: [{ account_id: "998877665544" }] }, { receiver_account_id: "998877665544" }, { payout_account_id: 998877665544 }, { bank_account_id: "998877665544" }, { phone: { number: "0612345678" } }, { account: { number: "998877665544" } }])
    assert.deepEqual(called(body), ["number"], JSON.stringify(body));
  for (const body of [{ account: { id: 48213377 } }, { customer: { account_id: 48213377 } }, { invoice: { number: "20261222" } }, { items: [{ id: 48213377, quantity: 2 }] }]) assert.deepEqual(called(body), [], JSON.stringify(body));
});

// 1,180 messages written by people who had not seen the rules (invented, in ten languages). They hold what is understood
// today; they do not measure how a new sentence is understood (a fresh set was: 75 % of requests, 90 % of refusals, before
// its misses were looked at). What is not understood costs one card to approve.
test("invented messages keep being understood: no refusal passes, and no request is taken for a refusal", async () => {
  const { readFileSync } = await import("node:fs");
  const said = JSON.parse(readFileSync(new URL("./fixtures/owner-phrases.json", import.meta.url), "utf8")) as Record<"ask" | "refuse" | "other", string[]>;
  assert.deepEqual(said.refuse.filter(asks), [], "refused, or to wait");
  assert.deepEqual(said.ask.filter((t) => wantsOnline(t) === false), [], "asked for, and read as a refusal");
  const missed = said.ask.filter((t) => !asks(t)), wrong = said.other.filter(asks);
  assert.ok(missed.length <= 13, `not understood: ${missed.join(" / ")}`);
  assert.ok(wrong.length <= 1, `taken for a request: ${wrong.join(" / ")}`);
});
