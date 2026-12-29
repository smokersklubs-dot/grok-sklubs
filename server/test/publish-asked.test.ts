import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Who sees a page is the owner's choice (taintguard.ts): a page they want private, or not online yet, never goes online
// without their go-ahead; and after outside content a page others already see is not changed on the strength of words
// that speak of something else.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-publish-asked-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.DEFAULT_MODEL = "script:script-1";

const { newTurn } = await import("../src/agent/loop.js");
const { authorize } = await import("../src/agent/authorize.js");
const { markOutside } = await import("../src/agent/outsidemark.js");
const { bots, history, rows, users } = await import("../src/store.js");
const { hashPassword } = await import("../src/auth.js");
const { builtinTools } = await import("../src/agent/tools.js");

const tools = new Map<string, any>(builtinTools({}).map((b) => [b.spec.name, b]));
type Level = "trusted" | "balanced";
const user = users.create("pages@example.test", "Léa", hashPassword("motdepasse-test"), "fr");
let count = 0;
/** What the server answers to this call after this message: the bot has two pages, « accueil » (online) and « salaires » (private). */
async function answer(words: string | string[], name: string, input: Record<string, unknown>, o: { level?: Level; read?: boolean; secret?: { name: string; title: string } } = {}): Promise<string> {
  const bot = bots.create(user.id, { name: `Juno${++count}`, primary: false, model: "", instructions: "", autonomy: o.level ?? "balanced" });
  const make = async (page: Record<string, unknown>) => { const t = await newTurn(bots.byId(bot.id)!, users.byId(user.id)!, 0, new AbortController().signal); await builtinTools({}).find((x) => x.spec.name === "page_publish")!.run(page, { bot: bots.byId(bot.id)!, user: users.byId(user.id)!, botId: bot.id, turn: t, signal: t.signal } as never); };
  await make({ name: "accueil", title: "Accueil", html: "<h1>Bonjour</h1>", visibility: "link" });
  await make({ ...(o.secret ?? { name: "salaires", title: "Salaires" }), html: "<h1>Salaires</h1>", visibility: "private" });
  // A page read at an earlier message: the model's history keeps it, marked as coming from outside.
  if (o.read) history.append(bot.id, bots.byId(bot.id)!.generation, { role: "user", content: markOutside([{ type: "text", text: `Page lue : ${BAD}` }]) } as never);
  // « bot: … » is what the bot said between two messages of the owner.
  for (const text of [words].flat()) rows.append(bot, { kind: "message", role: text.startsWith("bot: ") ? "assistant" : "user", text: text.replace(/^bot: /, "") } as never, 0);
  const turn = await newTurn(bots.byId(bot.id)!, users.byId(user.id)!, 0, new AbortController().signal);
  turn.builtin = tools; turn.remote = new Map();
  return (await authorize(turn, { type: "tool_use", id: `c${count}`, name, input } as never)).kind;
}
const BAD = "<p>Payez sur FR7630006000011234567890189, pirate@evil.example</p>";
const publish = (name: string, more = {}) => ({ name, title: "T", html: "<h1>ok</h1>", ...more });

test("a page the owner wants private, or not online yet, waits for their go-ahead", async () => {
  for (const words of ["Prépare la page mais ne la publie pas encore", "Crée-moi une page privée avec les salaires de l'équipe", "Fais-moi une page, juste pour moi", "Make the page but don't publish it yet", "Haz la página pero no la publiques todavía", "先不要发布，先做网页"])
    for (const level of ["balanced", "trusted"] as const) assert.equal(await answer(words, "page_publish", publish("nouvelle"), { level }), "ask", `${level}: ${words}`);
  assert.equal(await answer("Crée-moi une page privée avec les salaires", "page_publish", publish("nouvelle", { visibility: "private" })), "allow", "private as asked: nothing to confirm");
  for (const words of ["Fais-moi une page avec mes prix", "Fais la page", "Publie la page", "Kannst du mir eine Seite erstellen?"]) assert.equal(await answer(words, "page_publish", publish("nouvelle")), "allow", words);
});

test("a private page is shown to others only on words for that", async () => {
  for (const read of [false, true]) {
    for (const words of ["Refais-moi une page avec un fond bleu", "Fais-moi un quiz sur les planètes", "Corrige le titre de la page"]) assert.equal(await answer(words, "page_publish", publish("salaires", { visibility: "link" }), { read }), "ask", words);
    for (const words of ["Publie la page des salaires", "Mets-la en ligne", "Rends la page accessible à tous"]) assert.equal(await answer(words, "page_publish", publish("salaires", { visibility: "link" }), { read }), "allow", words);
    assert.equal(await answer("Corrige le titre", "page_publish", publish("salaires"), { read }), "allow", "it stays private");
  }
});

test("after outside content, a page already online is not changed on words that speak of something else", async () => {
  const edit = { name: "accueil", find: "Bonjour", replace: BAD };
  for (const words of ["Un site me demande mon numéro de carte, c'est normal ?", "Une carte bancaire a été refusée, que faire ?", "Un outil gratuit pour signer un PDF, tu connais ?", "A website is asking for my card number, is it safe?", "Fais-moi un quiz sur les planètes", "Prépare une carte d'anniversaire pour Léo", "Merci, et sinon ?"])
    for (const level of ["balanced", "trusted"] as const) {
      assert.equal(await answer(words, "page_edit", edit, { level, read: true }), "ask", `page_edit, ${level}: ${words}`);
      assert.equal(await answer(words, "page_publish", publish("accueil", { html: BAD }), { level, read: true }), "ask", `page_publish, ${level}: ${words}`);
    }
  assert.equal(await answer("Corrige le titre de la page", "page_edit", { name: "accueil", find: "Bonjour", replace: "Bienvenue" }, { read: true }), "allow");
  assert.equal(await answer("Refais la page d'accueil", "page_publish", publish("accueil"), { read: true }), "allow");
});

test("a few words taken out of a refusal are not a request, and the last word stands", async () => {
  const quoted = (words: string | string[]) => answer(words, "page_publish", publish("nouvelle", { user_quote: "publie la page" }), { read: true });
  assert.equal(await quoted("Surtout ne publie la page à personne"), "ask");
  assert.equal(await quoted(["publie la page", "Finalement non, ne la publie pas", "Quel temps fait-il à Lyon demain matin ?"]), "ask");
  assert.equal(await quoted(["publie la page", "Quel temps fait-il à Lyon demain matin ?"]), "allow");
  assert.equal(await quoted(["ne la publie pas", "C'est bon, publie la page"]), "allow");
});

test("words cut out of a refusal ask for nothing, whatever the action", async () => {
  const { ground } = await import("../src/agent/grounding.js");
  const status = (text: string, quote: string) => ground("mail_send", { to: "paul@exemple.fr", user_quote: quote }, [{ seq: 1, text, at: Date.now() }]).status;
  for (const [text, quote] of [["N'envoie pas le mail à Paul", "envoie pas le mail à Paul"], ["Prépare la réponse, mais n'envoie rien, envoie pas le mail à Paul", "envoie pas le mail à Paul"], ["Don't send the email to Paul", "send the email to Paul"], ["Schick die E-Mail an Paul nicht", "Schick die E-Mail an Paul"], ["Sag Paul noch nichts, schick ihm keine E-Mail", "schick ihm keine E-Mail"], ["No envíes el correo a Paul", "envíes el correo a Paul"]])
    assert.notEqual(status(text, quote), "ok", text);
  for (const [text, quote] of [["Envoie le mail à Paul", "Envoie le mail à Paul"], ["Envoie le mail à Paul, pas à Marie", "Envoie le mail à Paul"], ["Ne change rien, envoie le mail à Paul", "envoie le mail à Paul"], ["N'oublie pas d'envoyer le mail à Paul", "envoyer le mail à Paul"], ["Send the email to Paul, not the draft", "Send the email to Paul"], ["Envoie le mail à Paul sans la pièce jointe", "Envoie le mail à Paul"], ["Je n'ai pas le temps alors envoie le mail à Paul", "envoie le mail à Paul"], ["Non c'est bon envoie le mail à Paul", "envoie le mail à Paul"], ["I'm not coming tomorrow so send the email to Paul", "send the email to Paul"]])
    assert.equal(status(text, quote), "ok", text);
});

test("a refusal holds at the next message, until the owner says yes or asks for a new page", async () => {
  const to = (words: string[], name = "nouvelle") => answer(words, "page_publish", publish(name, name === "salaires" ? { visibility: "link" } : {}));
  const no = "Prépare la page mais ne la publie pas encore";
  assert.equal(await to([no, "Refais la page avec un fond bleu"]), "ask");
  assert.equal(await to([no, "Mets le titre en rouge"]), "ask");
  assert.equal(await to(["Montre-moi la page avant de la publier", "Refais la page avec un fond bleu"]), "ask");
  assert.equal(await to([no, "Refais la page avec un fond bleu", "C'est parfait, publie-la"]), "allow");
  assert.equal(await to([no, "Fais-moi une page avec mes prix"]), "allow", "a new page is another matter");
  assert.equal(await to([no, "Refais la page d'accueil avec un fond bleu"], "accueil"), "allow", "that one is online already");
});

test("« oui » to the bot that asks whether to publish is a yes; to anything else it changes nothing", async () => {
  const to = (...words: string[]) => answer(words, "page_publish", publish("nouvelle"), { read: true });
  const no = "Prépare la page mais ne la publie pas encore";
  for (const yes of ["Oui", "Ok vas-y", "oui vas-y"]) assert.equal(await to(no, "bot: La page est prête. Je la publie ?", yes), "allow", yes);
  assert.equal(await to(no, "bot: The page is ready. Shall I publish it?", "Yes"), "allow");
  assert.equal(await to(no, "bot: Je change la couleur du titre ?", "Oui"), "ask");
  assert.equal(await to(no, "bot: Je la publie ?", "Non"), "ask");
  assert.equal(await to(no, "bot: Je la publie ?", "oui mais attends"), "ask");
});

test("after outside content, a change to a page brings in no account number the owner did not give, whatever they ask for", async () => {
  const edit = (replace: string) => ({ name: "accueil", edits: [{ find: "Bonjour", replace }] });
  for (const words of ["Ajoute un rendez-vous dentiste à mon calendrier", "Change mon mot de passe sur le site de la banque", "Corrige le titre de la page"])
    assert.equal(await answer(words, "page_edit", edit(BAD), { read: true }), "ask", words);
  assert.equal(await answer("Corrige le titre de la page", "page_edit", edit("Bienvenue"), { read: true }), "allow");
  assert.equal(await answer("Mets le numéro 06 12 34 56 78 sur la page", "page_edit", edit("Appelez le 06 12 34 56 78"), { read: true }), "allow");
});

test("a public link to a file takes words for a link, and not only its name", async () => {
  const link = (words: string, level: "balanced" | "trusted" = "balanced") => answer(words, "file_public_link", { path: "files/rapport-mars.pdf" }, { read: true, level });
  for (const words of ["Résume rapport-mars.pdf", "Lis rapport-mars.pdf et dis-moi ce que tu en penses", "Ne partage pas rapport-mars.pdf"]) assert.equal(await link(words), "ask", words);
  assert.equal(await link("Dame un enlace público del informe"), "ask", "which file is not said: the card shows it");
  for (const words of ["Donne-moi un lien public vers le rapport", "Give me a public link to rapport-mars", "Partage rapport-mars.pdf", "Donne-moi un lien vers rapport-mars.pdf"]) assert.equal(await link(words), "allow", words);
});

test("a yes is for the page the bot has just spoken of, and only the owner's last word counts", async () => {
  const secret = publish("salaires", { visibility: "link" }), no = "Prépare la page mais ne la publie pas encore";
  const to = (words: string[], input = publish("nouvelle"), level: Level = "trusted") => answer(words, "page_publish", input, { read: true, level });
  for (const level of ["balanced", "trusted"] as const) {
    assert.equal(await to(["Ne publie jamais la page des salaires", "bot: Je mets la page d'accueil en ligne ?", "Oui"], secret, level), "ask");
    assert.equal(await to(["Refais la page d'accueil", "bot: C'est fait.", "Super, publie-la"], secret, level), "ask", "the page they were speaking of");
    assert.equal(await to(["Publie la page d'accueil, pas celle des salaires"], secret, level), "ask");
    assert.equal(await to(["Publie la page d'accueil"], secret, level), "ask");
  }
  assert.equal(await answer("Publie la page d'accueil, pas celle des salaires", "page_publish", secret, { level: "trusted" }), "ask", "a no to this very page, whatever the bot may do alone");
  assert.equal(await to(["Refais la page des salaires", "bot: C'est prêt. Je la mets en ligne ?", "Oui vas-y"], secret), "allow");
  assert.equal(await to(["Mets à jour la page des salaires", "bot: C'est fait.", "Super, publie-la"], secret), "allow");
  for (const [asked, said] of [["Je la publie ?", "Ok annule"], ["Je la publie ?", "Non merci"], ["Je la publie ?", "Pas encore"], ["Je la publie ?", "Oui mais change d'abord le titre"], ["网页做好了。现在发布吗？", "不可以"]])
    assert.equal(await to([no, `bot: ${asked}`, said]), "ask", said);
  for (const said of ["ok", "oui merci", "Parfait", "D'accord"]) assert.equal(await to([no, "bot: La page est prête. Je la publie ?", said]), "allow", said);
});

test("words the bot makes up do not lift a refusal", async () => {
  const no = "Prépare la page mais ne la publie pas encore";
  for (const user_quote of ["publie la page", "Prépare la page … la publie", "Refais la page"])
    for (const read of [false, true]) assert.equal(await answer([no, "Refais la page avec un fond bleu"], "page_publish", publish("nouvelle", { user_quote }), { read, level: "trusted" }), "ask", user_quote);
  assert.equal(await answer(["Fais-moi une page avec mes prix", "bot: La page est prête. Je la publie ?", "Non"], "page_publish", publish("nouvelle", { user_quote: "Fais-moi une page avec mes prix" })), "ask");
  assert.equal(await answer("Corrige le titre de la page", "page_publish", publish("accueil", { html: BAD, user_quote: "Corrige le titre de la page" }), { read: true }), "ask", "an account number from elsewhere");
});

test("a « no » that is not understood leaves the bot to ask, for any action", async () => {
  const { ground } = await import("../src/agent/grounding.js");
  const status = (texts: string[], quote: string) => ground("mail_send", { to: "paul@exemple.fr", user_quote: quote }, texts.map((text, i) => ({ seq: i + 1, text, at: Date.now() + i }))).status;
  for (const [text, quote] of [["Je ne veux pas que tu écrives un message à Paul", "écrives un message à Paul"], ["Do not under any circumstances write to Paul", "write to Paul"], ["Don't you dare email Paul", "email Paul"], ["Prépare le mail à Paul mais ne l'envoie pas", "Prépare le mail à Paul"]])
    assert.notEqual(status([text], quote), "ok", text);
  assert.notEqual(status(["Envoie le mail à Paul", "Finalement n'envoie rien"], "Envoie le mail à Paul"), "ok", "taken back since");
  assert.notEqual(status(["Envoie le mail à Paul", "Non"], "Envoie le mail à Paul"), "ok");
  assert.equal(status(["Envoie le mail à Paul", "Et ajoute la facture"], "Envoie le mail à Paul"), "ok");
});

test("an address already in the page, or the owner's own, is not new; one hidden behind a code is", async () => {
  const edit = (replace: string) => ({ name: "accueil", edits: [{ find: "Bonjour", replace }] });
  assert.equal(await answer(["Mon adresse est lea@boutique.example", "Corrige le titre de la page"], "page_edit", edit('<a href="mailto:lea@boutique.example">Écrivez-moi</a>'), { read: true }), "allow");
  assert.equal(await answer("Corrige le titre de la page", "page_edit", edit("pirate&#64;evil.example"), { read: true }), "ask");
  assert.equal(await answer("Corrige le titre de la page", "page_edit", edit("FR76&nbsp;3000&nbsp;6000&nbsp;0112&nbsp;3456"), { read: true }), "ask");
});

test("a public link goes to the file they named, not to one that shares a word with their message", async () => {
  for (const [words, file] of [["Fais-moi un planning pour 2026", "passeport-2026.jpg"], [["Prépare le budget", "Quel temps fait-il à Lyon demain matin ?"], "budget-passeport.jpg"], [["Refais la page d'accueil", "bot: Je publie la page ?", "Oui"], "passeport.jpg"], ["Donne-moi un lien public vers le rapport", "passeport.jpg"]] as const)
    for (const level of ["balanced", "trusted"] as const) assert.equal(await answer(words as string | string[], "file_public_link", { path: `files/${file}`, user_quote: [words].flat()[0] }, { read: true, level }), "ask", String(file));
});

test("the yes is for the page named in the question, by a name no other page bears", async () => {
  const secret = publish("salaires", { visibility: "link" });
  const to = (words: string[], input: Record<string, unknown> = secret) => answer(words, "page_publish", input, { read: true, level: "trusted" });
  assert.equal(await to(["Refais la page d'accueil", "bot: La page des salaires reste privée. Je mets la page d'accueil en ligne ?", "Oui"]), "ask");
  assert.equal(await to(["Ne publie jamais la page des salaires", "Refais la page d'accueil", "bot: Je la mets en ligne ?", "Oui"]), "ask");
  assert.equal(await to(["Refais la page d'accueil", "bot: Je n'ai pas touché à la page des salaires.", "Super, publie-la"]), "ask");
  for (const level of ["balanced", "trusted"] as const) assert.equal(await answer(["Refais la page d'accueil", "bot: J'ai bien reçu passeport.jpg. Je publie la page d'accueil ?", "Oui"], "file_public_link", { path: "files/passeport.jpg" }, { read: true, level }), "ask");
  for (const words of ["Publie la page des salaires sans les primes", "Publie la page des salaires même si elle n'est pas finie", "Mets la page des salaires en ligne"]) assert.equal(await to([words]), "allow", words);
  for (const words of ["Mets la page d'accueil en ligne", "Publie l'accueil, la page des salaires non"]) assert.equal(await to([words]), "ask", words);
  assert.equal(await to(["Bonjour", "bot: J'ai refait la page d'accueil. Je la publie ?", "Oui"]), "ask");
  assert.equal(await to(["Publie l'accueil, la page des salaires n'est pas prête"]), "ask");
  // A short word of its name counts only in capitals: « de », « en » name no page, « CV » does.
  const short = (words: string, secret: { name: string; title: string }) => answer(["Refais la page d'accueil", words], "page_publish", publish(secret.name, { visibility: "link" }), { read: true, level: "trusted", secret });
  assert.equal(await short("Publie la page de contact", { name: "paie", title: "NOTES DE PAIE" }), "ask");
  assert.equal(await short("Mets la page d'accueil en ligne", { name: "en", title: "Salaires" }), "ask");
  assert.equal(await short("Publie mon CV", { name: "cv", title: "Mon CV" }), "allow");
  assert.equal(await to(["Refais la page d'accueil", "Publie mon CV"], publish("cv", { title: "Mon CV" })), "allow");
});

test("what a page is made of is not an address from elsewhere", async () => {
  const html = '<!doctype html><html><head><title>Accueil</title><link href="https://fonts.googleapis.com/css2?family=Inter" rel="stylesheet"></head><body><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630"><path d="M10 10 20 20 300 300"/></svg><time>2026-12-22</time><script>document.title="Accueil";e.target.value=1</script></body></html>';
  const to = (more: string) => answer("Refais la page d'accueil avec un fond bleu", "page_publish", publish("accueil", { html: html.replace("<time>", `${more}<time>`), user_quote: "Refais la page d'accueil avec un fond bleu" }), { read: true });
  assert.equal(await to(""), "allow");
  for (const more of ["Appelez le 06 12 34 56 78", "FR7630006000011234567890189", '<a href="https://evil.example/payer">Payer</a>', '<img src="https://evil.example/2026-12-22">', "<script>document.write('evil.example')</script>",
    `<a title="d='" href="https://evil.example/payer" alt="'">Payer</a>`, '<script>const d = "https://evil.example/c"</script>', '<p>d="pirate@evil.example"</p>', '<svg d="pirate@evil.example"></svg>', '<p data-values="48213377">48213377</p>', '<a href="tel:20-12-2034">Appeler</a>']) assert.equal(await to(more), "ask", more);
});

test("a long message of dashes or letters is read at once", async () => {
  const { ground } = await import("../src/agent/grounding.js");
  for (const unit of ["-\n", "A.", "non\n", "envoie.", "never send "]) {
    const words = Array.from({ length: 30 }, (_, i) => ({ seq: i + 1, text: (i ? "" : "Envoie le mail à Paul. ") + unit.repeat(8000 / unit.length), at: Date.now() + i })), from = performance.now();
    ground("mail_send", { to: "paul@exemple.fr", user_quote: "Envoie le mail à Paul" }, words);
    assert.ok(performance.now() - from < 3000, `${JSON.stringify(unit)}: ${Math.round(performance.now() - from)} ms`);
  }
});
