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
const { makesPage, putsOnline, says } = await import("../src/agent/ownerwords.js");
const { among } = await import("../src/agent/taintguard.js");
const { marksIn, reachedIn } = await import("../src/agent/marks.js");
const asks = (t: string) => says(t, "publish") || putsOnline(t) || makesPage(t);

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

test("a very long message is read at once", () => {
  for (const piece of ["une page ", "mets la page dans un site ", "a ", "page "]) {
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
});
