import { mailConfigured } from "./accountmail.js";
import { backupView } from "./autobackup.js";
import { subscriptionsOn } from "./billing/paddle.js";
import { config } from "./config.js";
import { paymentsOn } from "./credits.js";
import { q } from "./db.js";
import { freeLlmEnabled } from "./freellmapi.js";
import { sharedModelsOn } from "./freemodels.js";
import { googleEnabled } from "./googlelogin.js";
import { hostedSettings, isOperator } from "./hosted.js";
import { contactHtml } from "./hostedpages.js";
import { listProviders } from "./llm/index.js";
import { MODEL_PRESETS } from "./modelpresets.js";
import { offerFacts } from "./publicoffer.js";
import { turnstileKeys, unverifiedTtlMs, verificationActive } from "./publicsignup.js";
import { reachAvailable } from "./reach.js";

/**
 * The privacy policy's own part in hosted mode (privacy.ts adds what the apps do): who runs the service, what it keeps,
 * who receives what, how long, and people's rights. Written from what the server is really set up with: a service that is
 * off is not named, one that is on is. The publisher's identity comes from Settings → Administration → Legal details and
 * is said to be missing while it is — never made up. To be checked by a professional, like the terms (docs/MODE-HEBERGE.md).
 */
type Loc = "fr" | "en";
const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
const hostOf = (url: string) => { try { return new URL(url).hostname; } catch { return ""; } };

const KNOWN = new Map<string, string>([["openrouter.ai", "OpenRouter"], ["api.anthropic.com", "Anthropic"], ...MODEL_PRESETS.filter((p) => !p.local).map((p) => [hostOf(p.baseUrl), p.name] as [string, string])]);

/** The AI companies the service's own keys lead to; `other`: one of them is not a company this server can name. */
function aiCompanies(): { names: string[]; other: boolean } {
  const names = new Set<string>();
  let other = false;
  const add = (name: string | undefined) => { if (name) names.add(name); else other = true; };
  if (sharedModelsOn()) names.add("OpenRouter");
  if (freeLlmEnabled()) names.add("Kilo"); // its free model answers without a key (freellmapi.ts)
  for (const p of listProviders()) {
    if (p.id === "demo" || p.allowedFor || !p.available()) continue;
    add(p.id === "anthropic" ? "Anthropic" : p.id === "xai" ? "xAI" : p.id === "meta" ? "Meta" : p.id === "openai" ? KNOWN.get(hostOf(process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1")) : undefined);
  }
  for (const r of q.all<{ user_id: string; base_url: string }>("SELECT user_id, base_url FROM user_providers WHERE shared_hosted = 1 AND key_enc IS NOT NULL")) if (isOperator(r.user_id)) add(KNOWN.get(hostOf(r.base_url)));
  return { names: [...names].sort(), other };
}

const TEXT = {
  fr: {
    title: "Politique de confidentialité de Sklubot", updated: "Dernière mise à jour : 21 décembre 2026.", scope: (site: string) => `Service Sklubot en ligne (${site}) et applis Sklubot (Android, iPhone).`,
    brief: "En bref", briefText: "Ton compte, tes conversations, tes fichiers et tes accès sont gardés sur les serveurs de ce service. Tes mots de passe d'applis et tes clés sont chiffrés dans un coffre. Pour te répondre, tes bots envoient le texte utile à un fournisseur de modèle d'IA. Il n'y a ni publicité, ni mesure d'audience, ni traceur publicitaire, et tes données ne sont pas vendues.",
    who: "Qui est responsable de tes données", whoIs: (n: string, a: string) => `${n}${a ? `, ${a}` : ""}, qui édite ce service.`, whoMissing: "L'éditeur de ce service. Son nom n'est pas encore publié ici.", write: "Pour toute question ou demande sur tes données, écris à", noContact: "L'adresse où écrire à l'éditeur n'est pas encore publiée ici.",
    keeps: "Ce que le service garde, et pourquoi",
    keepsItems: [
      "<strong>Ton compte</strong> : adresse e-mail, nom, langue, mot de passe (gardé sous forme d'empreinte, jamais en clair), type de navigateur et empreinte de tes appareils, pour te connecter et te prévenir d'une connexion nouvelle.",
      "<strong>Ton travail</strong> : conversations, fichiers, souvenirs, routines et pages de tes bots, et ce qui se trouve sur leur ordinateur, pour que tes bots fassent ce que tu leur demandes.",
      "<strong>Tes accès</strong> : mots de passe, clés et connexions aux applis que tu ajoutes, chiffrés, pour les utiliser à ta demande.",
      "<strong>Ton usage</strong> : offre, consommation des modèles d'IA et historique des actions de ton compte, pour appliquer les limites de l'offre et te les montrer.",
    ],
    sends: "À qui des données sont envoyées", hoster: (h: string) => (h ? `<strong>L'hébergeur</strong> du service : ${h}.` : "<strong>L'hébergeur</strong> du service, dont le nom n'est pas encore publié ici."),
    ai: "<strong>Le fournisseur du modèle d'IA de ton bot</strong> reçoit ton message, la partie utile de la conversation et des souvenirs, et les images ou fichiers à lire.",
    aiNamed: (n: string, other: boolean) => ` Fournisseurs utilisés avec les clés du service : ${n}${other ? " et d'autres fournisseurs choisis par l'éditeur" : ""}.`, aiOther: " Les fournisseurs utilisés avec les clés du service sont choisis par l'éditeur.",
    aiOwn: " Si tu branches ta propre clé ou ton propre abonnement, c'est ce fournisseur-là qui reçoit ces données, selon tes conditions avec lui.",
    aiFree: " Certains modèles gratuits peuvent garder les messages reçus ou s'en servir pour s'améliorer : n'y mets rien de sensible.",
    apps: "<strong>Les applis et services que tu connectes</strong> (messagerie, agenda, téléphone, réseaux…) reçoivent ce que tu demandes à tes bots d'y faire, et les sites que tes bots visitent voient leurs visites.",
    media: "<strong>Le service d'images ou de vidéos</strong> reçoit ta description et les images que tu donnes, quand tu demandes une création.",
    search: (who: string) => `<strong>Les services de recherche et de lecture du web</strong> (${who}) reçoivent les mots que tes bots cherchent et les adresses des pages qu'ils leur font lire.`, searxng: "les moteurs que le service interroge",
    voice: "<strong>Un service de voix extérieur</strong> (par exemple OpenAI, ElevenLabs ou Fish Audio), quand tu en choisis un dans tes réglages de voix, reçoit le son de tes appels et messages vocaux, ou le texte à lire.", voiceOwn: " Sinon, ta voix est traitée sur les serveurs du service, ou par ton navigateur ou ton téléphone.", voiceDefault: " OpenAI est choisi par défaut sur ce service.",
    mail: "<strong>Le prestataire d'envoi d'e-mails</strong> du service reçoit ton adresse et les e-mails que le service t'envoie.",
    turnstile: "<strong>Cloudflare</strong> (Turnstile) vérifie à l'inscription ou à la connexion que tu n'es pas un robot : il reçoit ton adresse IP et des informations techniques de ton navigateur.",
    google: "<strong>Google</strong>, seulement si tu choisis « Se connecter avec Google » : il nous transmet ton adresse e-mail et ton nom.",
    paddle: "<strong>Paddle</strong>, notre revendeur, traite les paiements : il reçoit tes données de paiement et de facturation. Le service ne reçoit pas ta carte lors d'un paiement.",
    push: "<strong>Le service de notifications de ton navigateur ou de ton téléphone</strong>, seulement si tu actives les notifications : leur contenu est chiffré vers le navigateur, et absent sur le téléphone.",
    backup: "<strong>L'hébergeur des sauvegardes</strong> garde une copie chiffrée du service, qu'il ne peut pas lire.",
    keep: "Combien de temps", keepText: "Tes données sont gardées tant que ton compte existe, même s'il est suspendu. Tu peux supprimer une conversation, un souvenir, un fichier ou un bot à tout moment.",
    unverified: (h: number) => ` Un compte dont l'adresse e-mail n'est pas confirmée est supprimé au bout de ${h} h.`,
    removal: "Quand tu supprimes ton compte (Réglages → Compte → Supprimer mon compte), son contenu est effacé du serveur. Le service garde seulement son journal d'administration (la date de création du compte, les changements d'offre",
    held: " Si le service avait lui-même suspendu ton compte, il garde aussi pendant 12 mois une empreinte de ton adresse, qui ne permet pas de la relire, pour refuser une nouvelle inscription.",
    removalPaid: ", les références des paiements", removalEnd: "), sans ton nom ni ton adresse e-mail", rotation: (d: number, w: number) => ` Les sauvegardes s'effacent à leur rotation : ${d} quotidiennes et ${w} hebdomadaires sont gardées.`, rotationOther: " Les sauvegardes du serveur, s'il y en a, s'effacent à leur rotation.",
    noAccess: `Sans accès au site ni à l'appli : <a href="/suppression-compte">demander la suppression du compte</a>.`,
    rights: "Tes droits", rightsText: "Tu peux demander l'accès à tes données, leur correction, leur effacement, leur copie, ou t'opposer à leur utilisation. Tu peux le faire en partie toi-même : Réglages → Compte → Exporter mes données, ou Supprimer mon compte. Tu peux aussi adresser une réclamation à la CNIL (cnil.fr).",
    app: "Les applis Sklubot", appText: "Dans la suite, « ton serveur » désigne les serveurs de ce service. Ce qu'ils transmettent ensuite est décrit plus haut.", contact: "Contact",
  },
  en: {
    title: "Sklubot privacy policy", updated: "Last updated: December 21, 2026.", scope: (site: string) => `The Sklubot online service (${site}) and the Sklubot apps (Android, iPhone).`,
    brief: "In short", briefText: "Your account, conversations, files and access details are kept on this service's servers. Your app passwords and keys are encrypted in a vault. To answer you, your bots send the text they need to an AI model provider. There are no ads, no analytics, no advertising trackers, and your data is not sold.",
    who: "Who is responsible for your data", whoIs: (n: string, a: string) => `${n}${a ? `, ${a}` : ""}, the publisher of this service.`, whoMissing: "The publisher of this service. Its name is not published here yet.", write: "For any question or request about your data, write to", noContact: "The address to write to the publisher is not published here yet.",
    keeps: "What the service keeps, and why",
    keepsItems: [
      "<strong>Your account</strong>: e-mail address, name, language, password (kept as a hash, never in clear), kind of browser and a hash of your devices, to sign you in and tell you about a new sign-in.",
      "<strong>Your work</strong>: your bots' conversations, files, memories, routines and pages, and what is on their computer, so your bots can do what you ask.",
      "<strong>Your access details</strong>: passwords, keys and sign-ins to the apps you add, encrypted, to use them when you ask.",
      "<strong>Your usage</strong>: plan, use of the AI models and history of your account's actions, to apply the plan's limits and show them to you.",
    ],
    sends: "Who data is sent to", hoster: (h: string) => (h ? `<strong>The host</strong> of the service: ${h}.` : "<strong>The host</strong> of the service, whose name is not published here yet."),
    ai: "<strong>The provider of your bot's AI model</strong> receives your message, the useful part of the conversation and memories, and the images or files to read.",
    aiNamed: (n: string, other: boolean) => ` Providers used with the service's keys: ${n}${other ? " and other providers chosen by the publisher" : ""}.`, aiOther: " The providers used with the service's keys are chosen by the publisher.",
    aiOwn: " If you connect your own key or subscription, that provider receives this data, under your terms with it.",
    aiFree: " Some free models may keep the messages they receive or use them to improve: do not put anything sensitive there.",
    apps: "<strong>The apps and services you connect</strong> (mail, calendar, phone, networks…) receive what you ask your bots to do there, and the websites your bots visit see their visits.",
    media: "<strong>The image or video service</strong> receives your description and the images you give, when you ask for a creation.",
    search: (who: string) => `<strong>Web search and reading services</strong> (${who}) receive the words your bots search for and the addresses of the pages they have them read.`, searxng: "the search engines this service queries",
    voice: "<strong>An outside voice service</strong> (for example OpenAI, ElevenLabs or Fish Audio), when you choose one in your voice settings, receives the sound of your calls and voice messages, or the text to read out.", voiceOwn: " Otherwise your voice is processed on the service's servers, or by your browser or phone.", voiceDefault: " OpenAI is this service's default.",
    mail: "<strong>The service's e-mail provider</strong> receives your address and the e-mails the service sends you.",
    turnstile: "<strong>Cloudflare</strong> (Turnstile) checks at sign-up or sign-in that you are not a robot: it receives your IP address and technical details of your browser.",
    google: "<strong>Google</strong>, only if you choose “Sign in with Google”: it gives us your e-mail address and name.",
    paddle: "<strong>Paddle</strong>, our reseller, handles payments: it receives your payment and billing details. The service does not receive your card when you pay.",
    push: "<strong>Your browser's or phone's notification service</strong>, only if you turn notifications on: their content is encrypted to the browser, and absent on the phone.",
    backup: "<strong>The backup host</strong> keeps an encrypted copy of the service, which it cannot read.",
    keep: "How long", keepText: "Your data is kept as long as your account exists, even while it is suspended. You can delete a conversation, a memory, a file or a bot at any time.",
    unverified: (h: number) => ` An account whose e-mail address is not confirmed is deleted after ${h} h.`,
    removal: "When you delete your account (Settings → Account → Delete my account), its content is erased from the server. The service only keeps its administration log (the account's creation date, plan changes",
    held: " If the service itself had suspended your account, it also keeps for 12 months a fingerprint of your address, from which it cannot be read back, to refuse a new sign-up.",
    removalPaid: ", the payment references", removalEnd: "), without your name or e-mail address", rotation: (d: number, w: number) => ` Backups are erased as they rotate: ${d} daily and ${w} weekly ones are kept.`, rotationOther: " The server's backups, if any, are erased as they rotate.",
    noAccess: `Without access to the website or the app: <a href="/account-deletion">request the account's deletion</a>.`,
    rights: "Your rights", rightsText: "You can ask to access, correct, erase or copy your data, or object to its use. You can do part of it yourself: Settings → Account → Export my data, or Delete my account. You can also complain to the CNIL, the French data protection authority (cnil.fr).",
    app: "The Sklubot apps", appText: "Below, “your server” means this service's servers. What they then pass on is described above.", contact: "Contact",
  },
};

/** Where to write about one's data, or that it is not published yet. */
function writeTo(loc: Loc): string {
  const s = hostedSettings.get();
  return s.legal.email.trim() || s.contactUrl ? `${TEXT[loc].write} ${contactHtml(loc, s.legal, s.contactUrl)}.` : TEXT[loc].noContact;
}

/** Everything before the part about the apps. */
export function hostedPrivacyHead(loc: Loc): string {
  const w = TEXT[loc], s = hostedSettings.get(), l = s.legal, ai = aiCompanies();
  const paddle = subscriptionsOn() || paymentsOn();
  const backup = backupView();
  // The two settings against data collection are OpenRouter's: they say nothing about Kilo.
  const free = freeLlmEnabled() || (sharedModelsOn() && process.env.FREE_DATA_COLLECTION?.trim() !== "deny" && process.env.FREE_ZDR !== "1");
  // The searches this server can make (providers.ts, xsearch.ts); Agent Reach (reach.ts) searches with Exa and reads through Jina.
  const web = [...(process.env.BRAVE_API_KEY ? ["Brave Search"] : []), ...(process.env.SEARXNG_URL ? [w.searxng] : []), ...(reachAvailable() ? ["Exa", "Jina"] : []), ...(process.env.X_BEARER_TOKEN ? ["X"] : [])];
  const sends = [
    w.hoster(esc(l.host.trim())),
    w.ai + (ai.names.length ? w.aiNamed(esc(ai.names.join(", ")), ai.other) : ai.other ? w.aiOther : "") + w.aiOwn + (free ? w.aiFree : ""),
    w.apps, ...(offerFacts().media ? [w.media] : []), ...(web.length ? [w.search(web.join(", "))] : []), w.voice + (config.voiceSttProvider === "openai" || config.voiceTtsProvider === "openai" ? w.voiceDefault : w.voiceOwn), ...(mailConfigured() ? [w.mail] : []), ...(turnstileKeys() ? [w.turnstile] : []),
    ...(googleEnabled() ? [w.google] : []), ...(paddle ? [w.paddle] : []), w.push, ...(backup.enabled ? [w.backup] : []),
  ];
  const items = (list: string[]) => `<ul>\n${list.map((t) => `<li>${t}</li>`).join("\n")}\n</ul>`;
  return `<h1>${w.title}</h1>
<p class="muted">${w.scope(esc(hostOf(config.publicUrl)))} ${w.updated}</p>
<h2>${w.brief}</h2>
<p>${w.briefText}</p>
<h2>${w.who}</h2>
<p>${l.company.trim() ? w.whoIs(esc(l.company.trim()), esc(l.address.trim())) : w.whoMissing} ${writeTo(loc)}</p>
<h2>${w.keeps}</h2>
${items(w.keepsItems)}
<h2>${w.sends}</h2>
${items(sends)}
<h2>${w.keep}</h2>
<p>${w.keepText}${verificationActive() ? w.unverified(Math.round(unverifiedTtlMs() / 3_600_000)) : ""}</p>
<p>${w.removal}${paddle ? w.removalPaid : ""}${w.removalEnd}.${w.held}${backup.enabled ? w.rotation(backup.keepDaily, backup.keepWeekly) : w.rotationOther} ${w.noAccess}</p>
<h2>${w.rights}</h2>
<p>${w.rightsText}</p>
<h2>${w.app}</h2>
<p>${w.appText}</p>`;
}
/** The last section: who to write to. */
export function hostedPrivacyContact(loc: Loc): string {
  return `<h2>${TEXT[loc].contact}</h2>\n<p>${writeTo(loc)}</p>`;
}
