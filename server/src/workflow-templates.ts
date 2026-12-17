/**
 * Ready-made workflows (« Modèles ») offered by the studio. Each is a complete graph the runner can execute as soon as
 * the owner fills in what is theirs (an address of their own, a saved key). The public services used without a key are
 * free and need no account: Open-Meteo (weather) and Frankfurter (exchange rates, European Central Bank data).
 * A template is copied into a new draft owned by the caller; nothing runs until the owner starts it.
 */
import type { WorkflowEdge, WorkflowNode } from "./workflow-draft.js";

export interface WorkflowTemplate { id: string; name: string; description: string; category: "Données" | "Surveillance" | "Notifications" | "API"; needs: string[]; nodes: WorkflowNode[]; edges: WorkflowEdge[] }

const at = (x: number, y: number) => ({ x, y });
const chain = (ids: string[]): WorkflowEdge[] => ids.slice(1).map((id, i) => ({ id: `e${i + 1}`, source: ids[i]!, target: id }));

export const WORKFLOW_TEMPLATES: WorkflowTemplate[] = [
  {
    id: "weather", name: "Météo du jour", category: "API", needs: [],
    description: "Interroge Open-Meteo (gratuit, sans clé) pour une ville et garde la température actuelle et le vent.",
    nodes: [
      { id: "start", kind: "trigger", label: "Démarrage", position: at(40, 120), config: { source: "manual", input: { ville: "Paris", latitude: 48.85, longitude: 2.35 } } },
      { id: "call", kind: "action", label: "Appel Open-Meteo", position: at(260, 120), config: { operation: { kind: "http", method: "GET", url: "https://api.open-meteo.com/v1/forecast?latitude={{/latitude}}&longitude={{/longitude}}&current=temperature_2m,wind_speed_10m&timezone=Europe%2FParis", retries: 2, timeoutMs: 15000 } } },
      { id: "pick", kind: "action", label: "Garder la mesure actuelle", position: at(480, 120), config: { operation: { kind: "select", path: "/body/current" } } },
      { id: "report", kind: "report", label: "Rapport météo", position: at(700, 120) },
    ],
    edges: chain(["start", "call", "pick", "report"]),
  },
  {
    id: "rates", name: "Taux de change EUR", category: "Données", needs: [],
    description: "Récupère les taux du jour de la BCE (Frankfurter, gratuit, sans clé) pour le dollar, la livre et le franc suisse.",
    nodes: [
      { id: "start", kind: "trigger", label: "Chaque matin", position: at(40, 120), config: { source: "schedule", input: { base: "EUR", devises: "USD,GBP,CHF" } } },
      { id: "call", kind: "action", label: "Appel Frankfurter", position: at(260, 120), config: { operation: { kind: "http", method: "GET", url: "https://api.frankfurter.dev/v1/latest?from={{/base}}&to={{/devises}}", retries: 3, timeoutMs: 15000 } } },
      { id: "pick", kind: "action", label: "Garder les taux", position: at(480, 120), config: { operation: { kind: "select", path: "/body/rates" } } },
      { id: "report", kind: "report", label: "Taux du jour", position: at(700, 120) },
    ],
    edges: chain(["start", "call", "pick", "report"]),
  },
  {
    id: "uptime", name: "Surveiller un site", category: "Surveillance", needs: ["L'adresse du site à surveiller"],
    description: "Appelle une adresse ; si elle ne répond pas « 200 », la branche FAUX produit une alerte. À programmer toutes les 15 minutes.",
    nodes: [
      { id: "start", kind: "trigger", label: "Toutes les 15 minutes", position: at(40, 160), config: { source: "schedule", input: { site: "https://example.com/" } } },
      { id: "call", kind: "action", label: "Vérifier le site", position: at(260, 160), config: { operation: { kind: "http", method: "GET", url: "{{/site}}", retries: 2, timeoutMs: 10000, continueOnFail: true } } },
      { id: "check", kind: "condition", label: "Répond 200 ?", position: at(480, 160), config: { test: { path: "/status", op: "eq", value: 200 }, branches: { yes: "ok", no: "alert" } } },
      { id: "ok", kind: "report", label: "Site en ligne", position: at(700, 60) },
      { id: "alert", kind: "report", label: "Alerte : site en panne", position: at(700, 260) },
    ],
    edges: [{ id: "e1", source: "start", target: "call" }, { id: "e2", source: "call", target: "check" }, { id: "e3", source: "check", target: "ok" }, { id: "e4", source: "check", target: "alert" }],
  },
  {
    id: "webhook-discord", name: "Webhook → message Discord", category: "Notifications", needs: ["L'adresse webhook de ton salon Discord"],
    description: "Reçoit des données par l'adresse web du workflow et les poste dans un salon Discord.",
    nodes: [
      { id: "start", kind: "trigger", label: "Appel de l'adresse web", position: at(40, 120), config: { source: "webhook", input: { titre: "Nouvelle commande", montant: 42 } } },
      { id: "post", kind: "action", label: "Poster sur Discord", position: at(260, 120), config: { operation: { kind: "http", method: "POST", url: "https://discord.com/api/webhooks/REMPLACER/PAR-TON-ADRESSE", body: { mode: "json", value: { content: "{{/titre}} : {{/montant}} €" } }, retries: 3, timeoutMs: 10000 } } },
      { id: "report", kind: "report", label: "Envoi confirmé", position: at(480, 120) },
    ],
    edges: chain(["start", "post", "report"]),
  },
  {
    id: "orders", name: "Trier des commandes", category: "Données", needs: [],
    description: "Filtre les commandes de 10 € ou plus et ne garde que leur numéro et leur client (traitement local, sans appel).",
    nodes: [
      { id: "start", kind: "trigger", label: "Commandes reçues", position: at(40, 120), config: { source: "webhook", input: [{ id: "A-1", client: "Léa", total: 20 }, { id: "A-2", client: "Hugo", total: 5 }, { id: "A-3", client: "Inès", total: 64 }] } },
      { id: "filter", kind: "action", label: "10 € ou plus", position: at(260, 120), config: { operation: { kind: "filter", test: { path: "/total", op: "gte", value: 10 } } } },
      { id: "map", kind: "action", label: "Numéro et client", position: at(480, 120), config: { operation: { kind: "map", fields: { numero: "/id", client: "/client" } } } },
      { id: "report", kind: "report", label: "Commandes retenues", position: at(700, 120) },
    ],
    edges: chain(["start", "filter", "map", "report"]),
  },
  {
    id: "dedupe-contacts", name: "Dédoublonner des contacts", category: "Données", needs: [],
    description: "Retire les contacts en double (même e-mail) et affiche un tableau propre (traitement local, sans appel).",
    nodes: [
      { id: "start", kind: "trigger", label: "Contacts reçus", position: at(40, 120), config: { source: "webhook", input: [{ nom: "Léa", email: "lea@example.test" }, { nom: "Hugo", email: "hugo@example.test" }, { nom: "Léa D.", email: "lea@example.test" }] } },
      { id: "uniq", kind: "action", label: "Un seul par e-mail", position: at(260, 120), config: { operation: { kind: "unique", path: "/email" } } },
      { id: "table", kind: "action", label: "Tableau lisible", position: at(480, 120), config: { operation: { kind: "format", mode: "table", columns: { Nom: "/nom", Email: "/email" } } } },
      { id: "report", kind: "report", label: "Contacts uniques", position: at(700, 120) },
    ],
    edges: chain(["start", "uniq", "table", "report"]),
  },
  {
    id: "sales-by-country", name: "Ventes par pays", category: "Données", needs: [],
    description: "Regroupe des commandes par pays : nombre de commandes, total et panier moyen (traitement local, sans appel).",
    nodes: [
      { id: "start", kind: "trigger", label: "Commandes reçues", position: at(40, 120), config: { source: "webhook", input: [{ id: 1, pays: "FR", total: 30 }, { id: 2, pays: "BE", total: 10 }, { id: 3, pays: "FR", total: 20 }] } },
      { id: "sum", kind: "action", label: "Regrouper par pays", position: at(260, 120), config: { operation: { kind: "summarize", groupBy: "/pays", aggregates: [{ name: "commandes", fn: "count" }, { name: "total", fn: "sum", path: "/total" }, { name: "panier_moyen", fn: "avg", path: "/total" }] } } },
      { id: "table", kind: "action", label: "Tableau lisible", position: at(480, 120), config: { operation: { kind: "format", mode: "table" } } },
      { id: "report", kind: "report", label: "Ventes par pays", position: at(700, 120) },
    ],
    edges: chain(["start", "sum", "table", "report"]),
  },
  {
    id: "price-ttc", name: "Prix TTC arrondis", category: "Données", needs: [],
    description: "Ajoute à chaque produit son prix TTC (TVA 20 %) arrondi à 2 décimales (traitement local, sans appel).",
    nodes: [
      { id: "start", kind: "trigger", label: "Produits reçus", position: at(40, 120), config: { source: "webhook", input: [{ produit: "Sac Mylar", prix_ht: 12.5 }, { produit: "Sticker", prix_ht: 0.99 }] } },
      { id: "calc", kind: "action", label: "Calculer le TTC", position: at(260, 120), config: { operation: { kind: "transform", fields: { ttc_brut: { fn: "mul", path: "/prix_ht", by: 1.2 } } } } },
      { id: "round", kind: "action", label: "Arrondir", position: at(480, 120), config: { operation: { kind: "transform", fields: { prix_ttc: { fn: "round", path: "/ttc_brut", digits: 2 } } } } },
      { id: "table", kind: "action", label: "Tableau lisible", position: at(700, 120), config: { operation: { kind: "format", mode: "table", columns: { Produit: "/produit", "Prix HT": "/prix_ht", "Prix TTC": "/prix_ttc" } } } },
      { id: "report", kind: "report", label: "Prix TTC", position: at(920, 120) },
    ],
    edges: chain(["start", "calc", "round", "table", "report"]),
  },
  {
    id: "top-clients", name: "Meilleurs clients", category: "Données", needs: [],
    description: "Classe des clients par montant dépensé et garde les 3 premiers (traitement local, sans appel).",
    nodes: [
      { id: "start", kind: "trigger", label: "Clients reçus", position: at(40, 120), config: { source: "webhook", input: [{ client: "Léa", depense: 120 }, { client: "Hugo", depense: 45 }, { client: "Inès", depense: 310 }, { client: "Tom", depense: 80 }] } },
      { id: "sort", kind: "action", label: "Du plus au moins dépensé", position: at(260, 120), config: { operation: { kind: "sort", path: "/depense", order: "desc" } } },
      { id: "top", kind: "action", label: "Garder les 3 premiers", position: at(480, 120), config: { operation: { kind: "limit", count: 3 } } },
      { id: "table", kind: "action", label: "Tableau lisible", position: at(700, 120), config: { operation: { kind: "format", mode: "table", columns: { Client: "/client", Dépense: "/depense" } } } },
      { id: "report", kind: "report", label: "Top 3 clients", position: at(920, 120) },
    ],
    edges: chain(["start", "sort", "top", "table", "report"]),
  },
  {
    id: "clean-names", name: "Nettoyer noms et e-mails", category: "Données", needs: [],
    description: "Retire les espaces en trop et met les e-mails en minuscules (traitement local, sans appel).",
    nodes: [
      { id: "start", kind: "trigger", label: "Contacts reçus", position: at(40, 120), config: { source: "webhook", input: [{ nom: "  Léa Martin ", email: " LEA@Example.TEST " }, { nom: "Hugo  ", email: "Hugo@example.test" }] } },
      { id: "name", kind: "action", label: "Retirer les espaces", position: at(260, 120), config: { operation: { kind: "transform", keep: true, fields: { nom_propre: { fn: "trim", path: "/nom" }, email_propre: { fn: "trim", path: "/email" } } } } },
      { id: "mail", kind: "action", label: "E-mail en minuscules", position: at(480, 120), config: { operation: { kind: "transform", keep: false, fields: { nom: { fn: "toText", path: "/nom_propre" }, email: { fn: "lower", path: "/email_propre" } } } } },
      { id: "report", kind: "report", label: "Contacts nettoyés", position: at(700, 120) },
    ],
    edges: chain(["start", "name", "mail", "report"]),
  },
  {
    id: "sales-text", name: "Résumé de ventes en une phrase", category: "Données", needs: [],
    description: "Calcule le nombre de commandes et le total, puis écrit un résumé lisible (traitement local, sans appel).",
    nodes: [
      { id: "start", kind: "trigger", label: "Commandes reçues", position: at(40, 120), config: { source: "webhook", input: [{ id: 1, total: 30 }, { id: 2, total: 10 }, { id: 3, total: 20 }] } },
      { id: "sum", kind: "action", label: "Compter et additionner", position: at(260, 120), config: { operation: { kind: "summarize", aggregates: [{ name: "commandes", fn: "count" }, { name: "total", fn: "sum", path: "/total" }] } } },
      { id: "text", kind: "action", label: "Écrire la phrase", position: at(480, 120), config: { operation: { kind: "format", mode: "text", template: "{{/commandes}} commande(s) pour {{/total}} € au total." } } },
      { id: "report", kind: "report", label: "Résumé", position: at(700, 120) },
    ],
    edges: chain(["start", "sum", "text", "report"]),
  },
  {
    id: "order-lines", name: "Une ligne par article", category: "Données", needs: [],
    description: "Éclate des commandes en une ligne par article, en gardant le numéro et le client (traitement local, sans appel).",
    nodes: [
      { id: "start", kind: "trigger", label: "Commandes reçues", position: at(40, 120), config: { source: "webhook", input: [{ id: "A-1", client: "Léa", articles: [{ ref: "SAC-1", qte: 2 }, { ref: "STK-9", qte: 10 }] }, { id: "A-2", client: "Hugo", articles: [{ ref: "SAC-1", qte: 1 }] }] } },
      { id: "split", kind: "action", label: "Une ligne par article", position: at(260, 120), config: { operation: { kind: "split", path: "/articles", keep: { commande: "/id", client: "/client" } } } },
      { id: "table", kind: "action", label: "Tableau lisible", position: at(480, 120), config: { operation: { kind: "format", mode: "table", columns: { Commande: "/commande", Client: "/client", Référence: "/ref", Quantité: "/qte" } } } },
      { id: "report", kind: "report", label: "Lignes de commande", position: at(700, 120) },
    ],
    edges: chain(["start", "split", "table", "report"]),
  },
  {
    id: "due-dates", name: "Échéances à 30 jours", category: "Données", needs: [],
    description: "Ajoute 30 jours à la date de chaque facture et écrit l'échéance au format jj/mm/aaaa (traitement local, sans appel).",
    nodes: [
      { id: "start", kind: "trigger", label: "Factures reçues", position: at(40, 120), config: { source: "webhook", input: [{ facture: "F-101", date: "2026-01-10", montant: 120 }, { facture: "F-102", date: "2026-02-15", montant: 80 }] } },
      { id: "add", kind: "action", label: "Ajouter 30 jours", position: at(260, 120), config: { operation: { kind: "transform", fields: { echeance_iso: { fn: "addDays", path: "/date", by: 30 } } } } },
      { id: "fr", kind: "action", label: "Date en français", position: at(480, 120), config: { operation: { kind: "transform", fields: { echeance: { fn: "date", path: "/echeance_iso", format: "fr" } } } } },
      { id: "table", kind: "action", label: "Tableau lisible", position: at(700, 120), config: { operation: { kind: "format", mode: "table", columns: { Facture: "/facture", Montant: "/montant", Échéance: "/echeance" } } } },
      { id: "report", kind: "report", label: "Échéances", position: at(920, 120) },
    ],
    edges: chain(["start", "add", "fr", "table", "report"]),
  },
  {
    id: "low-stock", name: "Alerte stock bas", category: "Données", needs: [],
    description: "Garde les produits dont le stock est inférieur à 5 et les classe du plus bas au plus haut (traitement local, sans appel).",
    nodes: [
      { id: "start", kind: "trigger", label: "Stocks reçus", position: at(40, 120), config: { source: "webhook", input: [{ produit: "Sac Mylar", stock: 3 }, { produit: "Sticker", stock: 120 }, { produit: "Grinder", stock: 0 }, { produit: "Plateau", stock: 4 }] } },
      { id: "low", kind: "action", label: "Moins de 5 en stock", position: at(260, 120), config: { operation: { kind: "filter", test: { path: "/stock", op: "lt", value: 5 } } } },
      { id: "sort", kind: "action", label: "Du plus bas au plus haut", position: at(480, 120), config: { operation: { kind: "sort", path: "/stock", order: "asc" } } },
      { id: "table", kind: "action", label: "Tableau lisible", position: at(700, 120), config: { operation: { kind: "format", mode: "table", columns: { Produit: "/produit", Stock: "/stock" } } } },
      { id: "report", kind: "report", label: "Stocks à réapprovisionner", position: at(920, 120) },
    ],
    edges: chain(["start", "low", "sort", "table", "report"]),
  },
  {
    id: "tag-contacts", name: "Étiqueter des contacts", category: "Données", needs: [],
    description: "Ajoute une source et une étiquette à chaque contact, et renomme le champ e-mail (traitement local, sans appel).",
    nodes: [
      { id: "start", kind: "trigger", label: "Contacts reçus", position: at(40, 120), config: { source: "webhook", input: [{ nom: "Léa", email: "lea@example.test" }, { nom: "Hugo", email: "hugo@example.test" }] } },
      { id: "tag", kind: "action", label: "Ajouter source et étiquette", position: at(260, 120), config: { operation: { kind: "set", fields: { contact: "/email" }, constants: { source: "salon", etiquette: "à rappeler" } } } },
      { id: "table", kind: "action", label: "Tableau lisible", position: at(480, 120), config: { operation: { kind: "format", mode: "table", columns: { Nom: "/nom", Contact: "/contact", Source: "/source", Étiquette: "/etiquette" } } } },
      { id: "report", kind: "report", label: "Contacts étiquetés", position: at(700, 120) },
    ],
    edges: chain(["start", "tag", "table", "report"]),
  },
  {
    id: "merge-lists", name: "Fusionner deux listes de contacts", category: "Données", needs: [],
    description: "Réunit deux listes de contacts en une seule et retire les doublons d'e-mail (traitement local, sans appel).",
    nodes: [
      { id: "start", kind: "trigger", label: "Deux listes reçues", position: at(40, 120), config: { source: "webhook", input: [[{ nom: "Léa", email: "lea@example.test" }, { nom: "Hugo", email: "hugo@example.test" }], [{ nom: "Hugo", email: "hugo@example.test" }, { nom: "Inès", email: "ines@example.test" }]] } },
      { id: "merge", kind: "action", label: "Réunir les listes", position: at(260, 120), config: { operation: { kind: "merge" } } },
      { id: "uniq", kind: "action", label: "Un seul par e-mail", position: at(480, 120), config: { operation: { kind: "unique", path: "/email" } } },
      { id: "table", kind: "action", label: "Tableau lisible", position: at(700, 120), config: { operation: { kind: "format", mode: "table", columns: { Nom: "/nom", "E-mail": "/email" } } } },
      { id: "report", kind: "report", label: "Liste fusionnée", position: at(920, 120) },
    ],
    edges: chain(["start", "merge", "uniq", "table", "report"]),
  },
  {
    id: "product-labels", name: "Étiquettes de produits", category: "Données", needs: [],
    description: "Met la référence en majuscules et compose une ligne « RÉFÉRENCE — nom — prix » par produit (traitement local, sans appel).",
    nodes: [
      { id: "start", kind: "trigger", label: "Produits reçus", position: at(40, 120), config: { source: "webhook", input: [{ ref: "sac-1", nom: "Sac Mylar", prix: 12.5 }, { ref: "stk-9", nom: "Sticker holo", prix: 0.99 }] } },
      { id: "code", kind: "action", label: "Référence en majuscules", position: at(260, 120), config: { operation: { kind: "transform", fields: { code: { fn: "upper", path: "/ref" } } } } },
      { id: "label", kind: "action", label: "Composer la ligne", position: at(480, 120), config: { operation: { kind: "transform", keep: false, fields: { etiquette: { fn: "concat", parts: [{ path: "/code" }, " — ", { path: "/nom" }, " — ", { path: "/prix" }, " €"] } } } } },
      { id: "text", kind: "action", label: "Une ligne par produit", position: at(700, 120), config: { operation: { kind: "format", mode: "text", template: "{{/etiquette}}" } } },
      { id: "report", kind: "report", label: "Étiquettes", position: at(920, 120) },
    ],
    edges: chain(["start", "code", "label", "text", "report"]),
  },
  {
    id: "price-range", name: "Fourchette de prix par catégorie", category: "Données", needs: [],
    description: "Pour chaque catégorie : nombre de produits, prix le plus bas et prix le plus haut (traitement local, sans appel).",
    nodes: [
      { id: "start", kind: "trigger", label: "Produits reçus", position: at(40, 120), config: { source: "webhook", input: [{ categorie: "Sacs", prix: 12.5 }, { categorie: "Sacs", prix: 9 }, { categorie: "Stickers", prix: 0.99 }, { categorie: "Stickers", prix: 1.5 }, { categorie: "Sacs", prix: 20 }, { categorie: "Stickers", prix: 2 }] } },
      { id: "sum", kind: "action", label: "Regrouper par catégorie", position: at(260, 120), config: { operation: { kind: "summarize", groupBy: "/categorie", aggregates: [{ name: "produits", fn: "count" }, { name: "prix_min", fn: "min", path: "/prix" }, { name: "prix_max", fn: "max", path: "/prix" }] } } },
      { id: "table", kind: "action", label: "Tableau lisible", position: at(480, 120), config: { operation: { kind: "format", mode: "table" } } },
      { id: "report", kind: "report", label: "Fourchettes de prix", position: at(700, 120) },
    ],
    edges: chain(["start", "sum", "table", "report"]),
  },
  {
    id: "api-key", name: "API privée avec clé", category: "API", needs: ["Une clé enregistrée pour le site de l'API"],
    description: "Appelle une API qui demande une clé (exemple : GitHub). La clé est rangée côté serveur et n'apparaît jamais dans le journal.",
    nodes: [
      { id: "start", kind: "trigger", label: "Démarrage", position: at(40, 120), config: { source: "manual", input: { depot: "octocat/Hello-World" } } },
      { id: "call", kind: "action", label: "Lire le dépôt", position: at(260, 120), config: { operation: { kind: "http", method: "GET", url: "https://api.github.com/repos/{{/depot}}", headers: { Accept: "application/vnd.github+json" }, retries: 2, timeoutMs: 15000 } } },
      { id: "pick", kind: "action", label: "Garder les étoiles", position: at(480, 120), config: { operation: { kind: "select", path: "/body/stargazers_count" } } },
      { id: "report", kind: "report", label: "Nombre d'étoiles", position: at(700, 120) },
    ],
    edges: chain(["start", "call", "pick", "report"]),
  },
  {
    id: "failure-alert", name: "Alerte quand une routine échoue", category: "Notifications", needs: ["Une adresse qui reçoit l'alerte (webhook Slack, Discord, n8n…)"],
    description: "Se déclenche à chaque échec d'une routine de tes agents et envoie son nom et son résultat à ton adresse.",
    nodes: [
      { id: "start", kind: "trigger", label: "Une routine échoue", position: at(40, 120), config: { source: "event", event: "routine.run_failed", input: { event: "routine.run_failed", label: "Exemple de routine", data: { result: "erreur" } } } },
      { id: "post", kind: "action", label: "Envoyer l'alerte", position: at(260, 120), config: { operation: { kind: "http", method: "POST", url: "https://hooks.example.com/REMPLACER", body: { mode: "json", value: { text: "Échec de la routine « {{/label}} »", detail: "{{/data/result}}" } }, retries: 3, timeoutMs: 10000 } } },
      { id: "report", kind: "report", label: "Alerte envoyée", position: at(480, 120) },
    ],
    edges: chain(["start", "post", "report"]),
  },
];
