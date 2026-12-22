/**
 * The landing page's fixtures for the dev gallery (section=landing): the real template gallery as GET /api/public/landing
 * returns it (server/templates/*.md, dumped once), the default plans of migration 004, and sample downloads. Dev only.
 */
import type { AppDownloads } from "../types";
import type { LandingData } from "../components/Landing";

// prettier-ignore
const TEMPLATES: LandingData["templates"] = [{"id":"assistant-personnel","title":"Assistante personnelle","description":"Une assistante pour ta journée : point du matin, rappels, listes de courses et de tâches, et préparation des rendez-vous.","icon":"sun","category":"personal","bots":[{"name":"Paloma","role":"Organise tes journées, garde tes listes à jour et te prépare l'essentiel avant chaque rendez-vous.","look":{"shape":"egg","color":"amber","character":{"type":"companion","companion":"fantome-lilas","customColor":null,"eyes":"googly","mouth":true,"cheeks":false,"accessory":"none","idle":"breathe","intensity":0.6,"followCursor":true,"blink":true,"euphoria":true,"shout":true,"gemThreshold":85}}}]},{"id":"boutique-en-ligne","title":"Boutique en ligne","description":"Deux bots pour une petite boutique : l'une soigne le catalogue et les fiches produits, l'autre suit les commandes, les stocks et les colis.","icon":"star","category":"commerce","bots":[{"name":"Capucine","role":"Rédige et améliore les fiches produits, les collections et les textes de la boutique.","look":{"shape":"mochi","color":"rose","character":{"type":"companion","companion":"galet-rose","customColor":null,"eyes":"round","mouth":true,"cheeks":false,"accessory":"bow","idle":"float","intensity":0.6,"followCursor":true,"blink":true,"euphoria":true,"shout":true,"gemThreshold":85}}},{"name":"Gaspard","role":"Suit les commandes, les stocks et les expéditions, et prévient avant qu'un produit manque.","look":{"shape":"bear","color":"amber","character":{"type":"companion","companion":"champignon-lilas","customColor":null,"eyes":"oval","mouth":true,"cheeks":false,"accessory":"cap","idle":"breathe","intensity":0.6,"followCursor":true,"blink":true,"euphoria":true,"shout":true,"gemThreshold":85}}}]},{"id":"prospection-b2b","title":"Prospection B2B","description":"Trouver des entreprises qui ont besoin de toi et leur écrire au bon moment : un bot repère et qualifie les prospects, l'autre prépare des messages personnalisés et les relances.","icon":"target","category":"sales","bots":[{"name":"Hector","role":"Repère des entreprises qui correspondent à ta clientèle idéale et les qualifie avant tout contact.","look":{"shape":"shield","color":"slate","character":{"type":"companion","companion":"eclair-jaune","customColor":null,"eyes":"visor","mouth":true,"cheeks":false,"accessory":"antenna","idle":"breathe","intensity":0.6,"followCursor":true,"blink":true,"euphoria":true,"shout":true,"gemThreshold":85}}},{"name":"Margaux","role":"Écrit les premiers messages de prospection et les relances, personnalisés pour chaque prospect.","look":{"shape":"bean","color":"plum","character":{"type":"companion","companion":"haricot-violet","customColor":null,"eyes":"wide","mouth":true,"cheeks":false,"accessory":"headset","idle":"bounce","intensity":0.6,"followCursor":true,"blink":true,"euphoria":true,"shout":true,"gemThreshold":85}}}]},{"id":"reseaux-sociaux","title":"Réseaux sociaux","description":"Un bot qui tient le calendrier éditorial, écrit les publications pour chaque réseau et prépare les réponses aux commentaires.","icon":"image","category":"marketing","bots":[{"name":"Lou","role":"Prépare le calendrier éditorial et rédige les publications pour Instagram, LinkedIn et Facebook.","look":{"shape":"star","color":"ember","character":{"type":"companion","companion":"coeur-corail","customColor":null,"eyes":"googly","mouth":true,"cheeks":true,"accessory":"sprout","idle":"bounce","intensity":0.6,"followCursor":true,"blink":true,"euphoria":true,"shout":true,"gemThreshold":85}}}]},{"id":"secretariat","title":"Secrétariat et administratif","description":"Une assistante qui trie les e-mails, tient l'agenda, prépare devis et factures, et te rappelle les échéances administratives.","icon":"calendar","category":"admin","bots":[{"name":"Odile","role":"Trie la boîte mail, organise l'agenda, prépare les devis et factures, et suit les échéances administratives.","look":{"shape":"squircle","color":"sky","character":{"type":"companion","companion":"cube-bleu-ciel","customColor":null,"eyes":"round","mouth":true,"cheeks":false,"accessory":"headset","idle":"breathe","intensity":0.6,"followCursor":true,"blink":true,"euphoria":true,"shout":true,"gemThreshold":85}}}]},{"id":"seo-contenu","title":"Référencement et contenus","description":"Un duo pour être trouvé sur Google : l'un cherche les bons mots-clés et vérifie les pages, l'autre écrit les articles et les pages qui répondent aux questions des clients.","icon":"search","category":"marketing","bots":[{"name":"Noé","role":"Analyse le référencement du site, trouve les mots-clés utiles et propose les priorités du mois.","look":{"shape":"hexagon","color":"teal","character":{"type":"companion","companion":"lune-menthe","customColor":null,"eyes":"googly","mouth":true,"cheeks":false,"accessory":"none","idle":"still","intensity":0.6,"followCursor":true,"blink":true,"euphoria":true,"shout":true,"gemThreshold":85}}},{"name":"Iris","role":"Écrit les articles de blog, les guides et les pages qui répondent aux questions des clients.","look":{"shape":"drop","color":"indigo","character":{"type":"companion","companion":"flamme-violet","customColor":null,"eyes":"googly","mouth":true,"cheeks":false,"accessory":"none","idle":"sway","intensity":0.6,"followCursor":true,"blink":true,"euphoria":true,"shout":true,"gemThreshold":85}}}]},{"id":"service-client","title":"Service client","description":"Un bot qui prépare des réponses rapides et justes aux clients, suit les réclamations jusqu'à leur résolution et surveille les avis.","icon":"chat","category":"support","bots":[{"name":"Basile","role":"Prépare les réponses aux clients, suit les réclamations et tient la foire aux questions à jour.","look":{"shape":"cloud","color":"moss","character":{"type":"companion","companion":"nuage-menthe","customColor":null,"eyes":"round","mouth":true,"cheeks":false,"accessory":"headset","idle":"float","intensity":0.6,"followCursor":true,"blink":true,"euphoria":true,"shout":true,"gemThreshold":85}}}]},{"id":"suivi-finances","title":"Suivi des finances","description":"Un bot qui suit la trésorerie, classe les dépenses, relance les factures impayées et prépare le point mensuel pour le comptable.","icon":"chart","category":"finance","bots":[{"name":"Colette","role":"Suit la trésorerie et les dépenses, relance les impayés et prépare les documents pour le comptable.","look":{"shape":"diamond","color":"moss","character":{"type":"companion","companion":"trefle-menthe","customColor":null,"eyes":"oval","mouth":true,"cheeks":false,"accessory":"none","idle":"breathe","intensity":0.6,"followCursor":true,"blink":true,"euphoria":true,"shout":true,"gemThreshold":85}}}]},{"id":"veille-recherche","title":"Veille et recherche","description":"Un chercheur qui surveille tes concurrents, tes fournisseurs et ton marché, et te livre des synthèses sourcées.","icon":"book","category":"research","bots":[{"name":"Ernest","role":"Fait la veille sur les concurrents, les fournisseurs et les tendances du marché, et rédige des synthèses sourcées.","look":{"shape":"octagon","color":"ink","character":{"type":"companion","companion":"boule-violet","customColor":null,"eyes":"googly","mouth":true,"cheeks":false,"accessory":"none","idle":"still","intensity":0.6,"followCursor":true,"blink":true,"euphoria":true,"shout":true,"gemThreshold":85}}}]}];

export function landingData(empty: boolean): LandingData {
  return {
    templates: empty ? [] : TEMPLATES,
    hosted: empty ? null : {
      plans: [
        { id: "free", kind: "free", nameFr: "Gratuit", nameEn: "Free", descriptionFr: "Pour essayer : les clés d'IA du service, un petit budget chaque mois.", descriptionEn: "To try it out: the service's AI keys, a small budget each month.", priceEur: 0, aiBudgetEur: 2, maxBots: 2, maxAwakeComputers: 1, storageGb: 1, maxRoutines: 3, public: true, position: 0, archived: false, sharedAgents: true, meetings: false },
        { id: "included", kind: "included", nameFr: "Tout inclus", nameEn: "All included", descriptionFr: "Les clés d'IA du service et un budget IA mensuel compris dans le prix.", descriptionEn: "The service's AI keys and a monthly AI budget included in the price.", priceEur: 39, aiBudgetEur: 20, maxBots: 10, maxAwakeComputers: 1, storageGb: 10, maxRoutines: 30, public: true, position: 1, archived: false, sharedAgents: true, meetings: true },
        { id: "byok", kind: "byok", nameFr: "J'apporte ma clé", nameEn: "Bring your own key", descriptionFr: "Tes propres clés d'API (DeepSeek, OpenAI…) : tu paies ton fournisseur directement.", descriptionEn: "Your own API keys (DeepSeek, OpenAI…): you pay your provider directly.", priceEur: 15, aiBudgetEur: 0, maxBots: 10, maxAwakeComputers: 1, storageGb: 10, maxRoutines: 30, public: true, position: 2, archived: false, sharedAgents: true, meetings: false },
      ],
      trialDays: 7, freeComputers: "pool", payable: false, contactUrl: "", trialBudgetEur: 2, freeModels: false, media: false,
      links: { pricing: "/tarifs", terms: "/cgu", legal: "/mentions-legales", privacy: "/confidentialite" },
    },
    verification: true,
    turnstile: false,
  };
}

/** Sample files (names and sizes are examples), or none with empty=1 (the "no build for this system" case). */
export function sampleDownloads(empty: boolean): AppDownloads {
  const releasesUrl = "https://github.com/smokersklubs-dot/grok-sklubs/releases";
  if (empty) return { android: null, desktop: [], releasesUrl };
  const v = "0.0.0-exemple";
  return {
    android: { url: "/downloads/sklubot.apk", size: 9_400_000, version: v, name: "sklubot.apk" },
    desktop: [
      { name: "Sklubot-Setup.exe", url: "/downloads/Sklubot-Setup.exe", os: "windows", kind: "exe", size: 88_000_000, version: v },
      { name: "Sklubot-win.zip", url: "/downloads/Sklubot-win.zip", os: "windows", kind: "zip", size: 120_000_000, version: v },
      { name: "Sklubot.deb", url: "/downloads/Sklubot.deb", os: "linux", kind: "deb", size: 80_000_000, version: v },
      { name: "Sklubot.AppImage", url: "/downloads/Sklubot.AppImage", os: "linux", kind: "AppImage", size: 110_000_000, version: v },
    ],
    releasesUrl,
  };
}

/**
 * The download page's sample (dev gallery, section=download): a release shaped like the real ones (names, kinds and
 * sizes of desktop-v1.1.1 and app-v1.2.0), with checksums and notes; none with empty=1.
 */
export function releaseDownloads(empty: boolean): AppDownloads {
  const releasesUrl = "https://github.com/smokersklubs-dot/grok-sklubs/releases";
  if (empty) return { android: null, desktop: [], releasesUrl };
  const tag = (t: string) => ({ sha256Url: `${releasesUrl}/download/${t}/SHA256SUMS.txt`, notesUrl: `${releasesUrl}/tag/${t}` });
  const desk = (os: "windows" | "mac" | "linux", kind: "exe" | "zip" | "dmg" | "AppImage" | "deb", size: number) => {
    const name = `Sklubot-1.1.1-${os === "windows" ? "win" : os}.${kind}`;
    return { name, url: `${releasesUrl}/download/desktop-v1.1.1/${name}`, os, kind, size, version: "1.1.1", ...tag("desktop-v1.1.1") };
  };
  return {
    android: { name: "sklubot-android-1.2.0.apk", url: `${releasesUrl}/download/app-v1.2.0/sklubot-android-1.2.0.apk`, size: 75_606_816, version: "1.2.0", ...tag("app-v1.2.0") },
    desktop: [desk("linux", "AppImage", 126_411_887), desk("linux", "deb", 101_256_048), desk("mac", "dmg", 223_376_862), desk("mac", "zip", 216_845_068), desk("windows", "exe", 121_905_599), desk("windows", "zip", 153_909_870)],
    releasesUrl,
  };
}
