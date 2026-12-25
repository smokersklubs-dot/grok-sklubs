/**
 * L162: what Sklubot says on Slack, Discord and Telegram to the owner and to the people who ask for access, in the
 * owner's language (English key, French text), like telegramplus.ts tgText.
 */
import type { Locale } from "./shared.js"; import { localize } from "./lang/index.js";

const FR: Record<string, string> = {
  "Yes": "Oui", "No": "Non",
  "✅ Allowed": "✅ Autorisé", "❌ Refused": "❌ Refusé",
  "This request was already answered.": "Cette demande a déjà une réponse.",
  "🔒 This one must be answered in the app.": "🔒 Celle-ci se valide dans l'appli.",
  "🔒 Only the owner of this bot can answer.": "🔒 Seul le propriétaire de ce bot peut répondre.",
  "✅ {bot} is linked to you here.": "✅ {bot} est relié à toi ici.",
  "🔒 To link this bot, send the code shown in Sklubot.": "🔒 Pour relier ce bot, envoie le code affiché dans Sklubot.",
  "🔒 {bot} only talks to people its owner approved. Your request code: {code} (valid 1 hour). Give it to the owner so they can approve you in Sklubot.":
    "🔒 {bot} ne parle qu'aux personnes que son propriétaire a acceptées. Ton code de demande : {code} (valable 1 heure). Donne-le au propriétaire pour qu'il t'accepte dans Sklubot.",
  "🔒 Your request is waiting for the owner. Your code: {code}.": "🔒 Ta demande attend le propriétaire. Ton code : {code}.",
  "🔒 Too many requests are waiting for the owner. Try again in an hour.": "🔒 Trop de demandes attendent le propriétaire. Réessaie dans une heure.",
  "🔒": "🔒",
  "✅ The owner approved you: you can now write to {bot}.": "✅ Le propriétaire t'a accepté : tu peux maintenant écrire à {bot}.",
  "🔒 Only the owner can send files to {bot}. Write your message as text.": "🔒 Seul le propriétaire peut envoyer des fichiers à {bot}. Écris ton message en texte.",
  "Slow down a little: too many messages in a minute.": "Doucement : trop de messages en une minute.",
  "That message is too long.": "Ce message est trop long.",
  "⏸ {bot} is paused: your message is kept and will be handled when it is resumed.": "⏸ {bot} est en pause : ton message est gardé et sera traité à la reprise.",
  "Write to me in a direct message.": "Écris-moi en message privé.",
  "This file is over 20 MB: send it from the app instead.": "Ce fichier dépasse 20 Mo : envoie-le depuis l'appli.",
  "I could not get this file. Try again, or send it from the app.": "Je n'ai pas pu récupérer ce fichier. Réessaie, ou envoie-le depuis l'appli.",
  "(file: {name})": "(fichier : {name})",
  "“{name}” is too big for this channel. It is in the app.": "« {name} » est trop gros pour ce canal. Il est dans l'appli.",
  "👍 = yes · 👎 = no": "👍 = oui · 👎 = non",
  "🔒 Answer in the app.": "🔒 Réponds dans l'appli.",
  "“{name}” is in the app.": "« {name} » est dans l'appli.",
  "Group “{name}” on {channel}": "Groupe « {name} » sur {channel}",
  "{bot} was called in the group “{group}” on {channel}: turn it on in Sklubot if you want it to answer there.": "{bot} a été appelé dans le groupe « {group} » sur {channel} : active ce groupe dans Sklubot si tu veux qu'il y réponde.",
  "🔒 {bot} does not answer in this group yet: its owner must turn the group on in Sklubot.": "🔒 {bot} ne répond pas encore dans ce groupe : son propriétaire doit activer le groupe dans Sklubot.",
  "🔒 {name}, {bot} only answers people its owner approved. Write to it in a direct message to ask for access.": "🔒 {name}, {bot} ne répond qu'aux personnes que son propriétaire a acceptées. Écris-lui en message privé pour demander l'accès.",
  "🔒 Files are not taken in a group: send them to {bot} in a direct message.": "🔒 Les fichiers ne sont pas pris dans un groupe : envoie-les à {bot} en message privé.",
  "Conversation with {name} on {channel}": "Conversation avec {name} sur {channel}",
  "{name} asks to talk to {bot} on {channel} (code {code}).": "{name} demande à parler à {bot} sur {channel} (code {code}).",
  // Matrix (matrix.ts): no buttons, no end-to-end encryption, the homeserver and access token typed in the settings.
  "Answer “yes” or “no” (as a reply to this message if several questions wait).": "Réponds « oui » ou « non » (en réponse à ce message si plusieurs questions attendent).",
  "🔒 This room is end-to-end encrypted: {bot} cannot read it. Create a room with encryption turned off, invite {bot} there and write to it in that room.":
    "🔒 Ce salon est chiffré de bout en bout : {bot} ne peut pas le lire. Crée un salon sans chiffrement, invites-y {bot} et écris-lui dans ce salon.",
  "Enter the homeserver address (for example https://matrix.org).": "Indique l'adresse du serveur d'accueil (par exemple https://matrix.org).",
  "That does not look like a Matrix access token (Element → Settings → Help & About → Advanced → Access token).": "Ce n'est pas un jeton d'accès Matrix (Element → Paramètres → Aide et à propos → Avancé → Jeton d'accès).",
  "The homeserver refused this access token ({why}).": "Le serveur d'accueil refuse ce jeton d'accès ({why}).",
  "The homeserver address points to a private or local network: refused.": "L'adresse du serveur d'accueil pointe vers un réseau privé ou local : refusé.",
  "Could not reach the homeserver ({why}).": "Impossible de joindre le serveur d'accueil ({why}).",
  // Signal (signal.ts): the owner's signal-cli REST service and the bot's number, typed in the settings.
  "Enter the bot's Signal number in international format (for example +33600000000).": "Indique le numéro Signal du bot au format international (par exemple +33600000000).",
  "Enter the address of the Signal service (for example http://signal-api:8080).": "Indique l'adresse du service Signal (par exemple http://signal-api:8080).",
  "The Signal service is on a private network: only the owner of this server can connect one. Use a public https:// address instead.": "Le service Signal est sur un réseau privé : seul le propriétaire de ce serveur peut en relier un. Utilise plutôt une adresse publique en https://.",
  "A Signal service on the internet must use an https:// address.": "Un service Signal sur Internet doit avoir une adresse en https://.",
  "Could not reach the Signal service ({why}).": "Impossible de joindre le service Signal ({why}).",
  "This address does not answer like the signal-cli REST API ({why}).": "Cette adresse ne répond pas comme l'API REST signal-cli ({why}).",
  "The number {number} is not registered in this Signal service: register or link it there first.": "Le numéro {number} n'est pas enregistré dans ce service Signal : enregistre-le ou relie-le d'abord dans le service.",
  // WhatsApp (whatsapp.ts): a linked device of a dedicated number, paired by QR in the settings.
  "WhatsApp refused to start on this bot.": "WhatsApp a refusé de démarrer sur ce bot.",
  "WhatsApp is not connected.": "WhatsApp n'est pas connecté.",
  "This file is over 16 MB: send it from the app instead.": "Ce fichier dépasse 16 Mo : envoie-le depuis l'appli.",
  // iMessage (imessage.ts): the owner's BlueBubbles service on a dedicated Mac and its password.
  "Enter the BlueBubbles server password.": "Indique le mot de passe du serveur BlueBubbles.",
  "Enter the address of the BlueBubbles service (for example https://my-mac.example.com).": "Indique l'adresse du service BlueBubbles (par exemple https://my-mac.example.com).",
  "The iMessage service is on a private network: only the owner of this server can connect one. Use a public https:// address instead.": "Le service iMessage est sur un réseau privé : seul le propriétaire de ce serveur peut en relier un. Utilise plutôt une adresse publique en https://.",
  "An iMessage service on the internet must use an https:// address.": "Un service iMessage sur Internet doit avoir une adresse en https://.",
  "Could not reach the iMessage service ({why}).": "Impossible de joindre le service iMessage ({why}).",
  "This address does not answer like a BlueBubbles server ({why}).": "Cette adresse ne répond pas comme un serveur BlueBubbles ({why}).",
  "iMessage is not connected.": "iMessage n'est pas connecté.",
};

export const chText = (locale: Locale | undefined, en: string, vars: Record<string, string | number> = {}) =>
  localize(locale, en, FR).replace(/\{(\w+)\}/g, (_m, k) => String(vars[k] ?? ""));

export const CHANNEL_LABEL: Record<string, string> = { telegram: "Telegram", slack: "Slack", discord: "Discord", matrix: "Matrix", signal: "Signal", whatsapp: "WhatsApp", imessage: "iMessage", imap: "IMAP", sms: "SMS", whatsapp_cloud: "WhatsApp Business" };
