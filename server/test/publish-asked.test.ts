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
const user = users.create("pages@example.test", "Léa", hashPassword("motdepasse1"), "fr");
let count = 0;
/** What the server answers to this call after this message: the bot has two pages, « accueil » (online) and « salaires » (private). */
async function answer(words: string | string[], name: string, input: Record<string, unknown>, o: { level?: Level; read?: boolean } = {}): Promise<string> {
  const bot = bots.create(user.id, { name: `Juno${++count}`, primary: false, model: "", instructions: "", autonomy: o.level ?? "balanced" });
  const make = async (page: Record<string, unknown>) => { const t = await newTurn(bots.byId(bot.id)!, users.byId(user.id)!, 0, new AbortController().signal); await builtinTools({}).find((x) => x.spec.name === "page_publish")!.run(page, { bot: bots.byId(bot.id)!, user: users.byId(user.id)!, botId: bot.id, turn: t, signal: t.signal } as never); };
  await make({ name: "accueil", title: "Accueil", html: "<h1>Bonjour</h1>", visibility: "link" });
  await make({ name: "salaires", title: "Salaires", html: "<h1>Salaires</h1>", visibility: "private" });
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
  for (const words of ["Donne-moi un lien public vers le rapport", "Give me a public link to the report", "Dame un enlace público del informe", "Partage rapport-mars.pdf", "Donne-moi un lien vers rapport-mars.pdf"]) assert.equal(await link(words), "allow", words);
});
