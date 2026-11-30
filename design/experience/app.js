"use strict";
const ASSETS = {
  oru: "identity/oru-v1.png",
  vek: "identity/vek-v1.png",
  nim: "identity/nim-v1.png",
  tav: "identity/tav-v1.png",
  team: "identity/casting-v1.png"
};
const ICONS = {
  expand: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>',
  home: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z"/>',
  chat: '<path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8Z"/>',
  mission: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><path d="m12 12 7-7m-1-3v4h4"/>',
  creation: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  knowledge: '<path d="M12 6v15M3 3h5a4 4 0 0 1 4 3 4 4 0 0 1 4-3h5v16h-6a3 3 0 0 0-3 2 3 3 0 0 0-3-2H3Z"/>',
  agents: '<circle cx="9" cy="8" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M16 5a3 3 0 0 1 0 6m1 4a5 5 0 0 1 4 4v2"/>',
  apps: '<rect x="4" y="9" width="16" height="11" rx="3"/><path d="M8 9V4m8 5V4m-4 16v2"/>',
  settings: '<path d="m9 3-.7 3-2.8 1-2.3 2.8 1.8 2.7-.3 3.2L7 18l3 .5 2 2.5 2-2.5 3-.5 2.3-2.3-.3-3.2 1.8-2.7L18.5 7l-2.8-1L15 3Z"/><circle cx="12" cy="11.5" r="3"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  moon: '<path d="M21 12.9A9 9 0 0 1 11.1 3 9 9 0 1 0 21 12.9Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  "arrow-up-right": '<path d="M6 18 18 6M6 6h12v12"/>',
  chevron: '<path d="m9 5 7 7-7 7"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M8 13h8m-8 4h5"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8" cy="8" r="1.5"/><path d="m21 15-6-6L5 21"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c5 5 5 13 0 18-5-5-5-13 0-18Z"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.1"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  send: '<path d="m12 19 0-14m-6 6 6-6 6 6"/>',
  link: '<path d="m10 13 4-4m-6 6-2 2a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0m4 2 2-2a4 4 0 0 0-6-6l-2 2" transform="translate(3 3) scale(.85)"/>',
  list: '<path d="M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1"/>',
  monitor: '<rect x="3" y="3" width="18" height="13" rx="2"/><path d="M8 21h8m-4-5v5"/>',
  shield: '<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6Z"/><path d="m8 12 3 3 5-6"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  play: '<path d="m7 4 13 8-13 8Z"/>',
  folder: '<path d="M3 7V4h6l3 3h9v13H3Z"/>',
  fold: '<path d="M4 5h16l-7 7 7 7H4l7-7Z"/><path d="M4 5l9 7-9 7"/>',
  code: '<path d="m8 6-6 6 6 6m8-12 6 6-6 6M14 3l-4 18"/>',
  history: '<path d="M3 5v5h5M3.5 10A9 9 0 1 1 4 17M12 7v5l3 2"/>',
  upload: '<path d="M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0v5l-2 4h16l-2-4ZM10 21h4"/>'
};
function icon(name, size) {
  return '<svg width="' + (size || 18) + '" height="' + (size || 18) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || ICONS.fold) + "</svg>";
}
function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, function(c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}
function avatar(id, cls) {
  const a = agents.find(function(x) {
    return x.id === id;
  }) || agents[0];
  return '<img class="avatar agent-' + a.id + " " + (cls || "") + '" src="' + ASSETS[a.asset] + '" alt="">';
}
function button(label, action, cls, ico, extra) {
  if (ico === "arrow" || ico === "arrow-up-right") ico = null;
  return '<button type="button" class="button ' + (cls || "") + '" data-action="' + action + '" ' + (extra || "") + ">" + (ico ? icon(ico, 14) : "") + label + "</button>";
}
function statusLabel(status) {
  const names = { work: "En cours", wait: "À valider", done: "Terminé", pause: "En pause", ready: "Disponible" };
  return names[status] || status;
}
function badge(status) {
  return '<span class="status ' + status + '">' + statusLabel(status) + "</span>";
}
const NAV = [["accueil", "Accueil", "home"], ["conversations", "Conversations", "chat"], ["missions", "Missions", "mission"], ["creations", "Créations", "creation"], ["connaissances", "Connaissances", "knowledge"], ["agents", "Agents", "agents"], ["applications", "Applications", "apps"]];
const agents = [
  {
    "id": "oru",
    "name": "Oru",
    "role": "Coordination",
    "roleKey": "Coordination",
    "family": "Céramique",
    "asset": "oru",
    "description": "Clarifie l’objectif, relie les étapes et prépare les décisions qui font avancer le projet.",
    "tone": "Posé et attentif. Reformule l’objectif puis rend la prochaine décision claire.",
    "tools": [
      "Planification",
      "Documents",
      "Synthèse"
    ],
    "model": "Moteur à sélectionner"
  },
  {
    "id": "vek",
    "name": "Vek",
    "role": "Analyse",
    "roleKey": "Analyse",
    "family": "Céramique",
    "asset": "vek",
    "description": "Compare les informations, vérifie les hypothèses et fait apparaître ce qui compte.",
    "tone": "Précis et méthodique. Distingue les faits, les hypothèses et les points à vérifier.",
    "tools": [
      "Recherche",
      "Tableaux",
      "Calculs"
    ],
    "model": "Moteur à sélectionner"
  },
  {
    "id": "nim",
    "name": "Nim",
    "role": "Création",
    "roleKey": "Création",
    "family": "Céramique",
    "asset": "nim",
    "description": "Transforme le brief en pistes visuelles, textes et compositions que vous pouvez affiner.",
    "tone": "Curieux et expressif. Propose des variations concrètes et explique ses choix.",
    "tools": [
      "Atelier",
      "Images",
      "Écriture"
    ],
    "model": "Moteur à sélectionner"
  },
  {
    "id": "tav",
    "name": "Tav",
    "role": "Exécution",
    "roleKey": "Exécution",
    "family": "Céramique",
    "asset": "tav",
    "description": "Organise les actions, suit leur avancement et prépare un résultat prêt à être repris.",
    "tone": "Direct et fiable. Dit ce qui est fait, ce qui attend et ce qui nécessite votre accord.",
    "tools": [
      "Tâches",
      "Fichiers",
      "Vérification"
    ],
    "model": "Moteur à sélectionner"
  }
];
const initialMissions = [
  { id: "launch", title: "Préparer le lancement Atelier S.", agent: "oru", status: "wait", progress: 85, step: "La page attend votre regard", detail: "Une page de lancement, trois propositions de message et une liste de vérification. La version 3 est prête à être examinée.", when: "Aujourd’hui", cost: "1,24 $", result: "Page de lancement · v3", tags: ["Site web", "Recherche", "Lancement"] },
  { id: "research", title: "Comparer trois pistes de positionnement", agent: "vek", status: "work", progress: 62, step: "Synthèse des observations", detail: "Comparer les promesses, les publics et les points de différenciation à partir de trois documents locaux d’exemple.", when: "Aujourd’hui", cost: "0,78 $", result: "Note de recherche", tags: ["Analyse", "Stratégie"] },
  { id: "identity", title: "Affiner l’univers des personnages", agent: "nim", status: "work", progress: 40, step: "Une famille, quatre silhouettes", detail: "Affiner la famille Céramique : une arche pour Oru, un pli pour Vek, un éventail pour Nim et un pont pour Tav. Les portraits sont des concepts originaux à valider.", when: "Demain", cost: "0,61 $", result: "Casting original · v1", tags: ["Direction artistique", "Personnages"] },
  { id: "delivery", title: "Préparer la livraison du projet", agent: "tav", status: "pause", progress: 0, step: "Prêt à reprendre dans cet exemple", detail: "Rassembler les livrables, vérifier les fichiers attendus et préparer une liste de contrôle. Aucun travail n’a encore commencé dans cet exemple.", when: "À planifier", cost: "0,00 $", result: null, tags: ["Exécution", "Livraison"] },
  { id: "summary", title: "Organiser le dossier de référence", agent: "oru", status: "done", progress: 100, step: "Dossier disponible dans Créations", detail: "Un index de documents, des règles d’écriture et la synthèse des décisions de conception.", when: "Hier", cost: "0,46 $", result: "Synthèse du projet", tags: ["Documents", "Mémoire"] }
];
let missions = initialMissions.map(function(m) {
  return Object.assign({}, m);
});
const creations = [
  { id: "launch", title: "Page de lancement", type: "Sites", meta: "Atelier S. · version 3", agent: "oru", kind: "site" },
  { id: "research", title: "Note de positionnement", type: "Documents", meta: "Recherche · 4 sections", agent: "vek", kind: "report" },
  { id: "family", title: "Le casting ZOUVANE", type: "Images", meta: "Concept original · version 1", agent: "nim", kind: "photo" },
  { id: "results", title: "Tableau des résultats", type: "Sites", meta: "Données locales · exemple", agent: "vek", kind: "chart" },
  { id: "summary", title: "Synthèse du projet", type: "Documents", meta: "Décisions · version 1", agent: "oru", kind: "report" },
  { id: "personality", title: "Grammaire des personnages", type: "Documents", meta: "Apparence & comportement", agent: "nim", kind: "report" }
];
const documents = [
  { id: "brief", title: "Brief — Atelier S.", type: "Brief", meta: "Projet · ajouté à la démonstration", body: "OBJECTIF\nPrésenter une marque d’objets utiles et durables avec une page simple, chaleureuse et précise.\n\nPUBLIC\nPersonnes qui veulent comprendre la matière, l’usage et les choix de fabrication.\n\nDIRECTION\nDes espaces lisibles, une palette naturelle et une hiérarchie claire. Un message principal par section.\n\nRÉSULTAT ATTENDU\nUne page de lancement, trois messages courts et une vérification du parcours mobile." },
  { id: "voice", title: "Notre manière de parler", type: "Préférences", meta: "Équipe · exemple modifiable", body: "TON\nClair, simple et attentif.\n\nÉCRITURE\nDire ce qui a été fait, ce qui reste incertain et ce qui attend une décision. Les phrases doivent être courtes sans devenir sèches.\n\nÀ ÉVITER\nLes promesses vagues, les acronymes inexpliqués et les résultats inventés.\n\nDÉMONSTRATION\nCette préférence vit uniquement dans la session du prototype." },
  { id: "researchdoc", title: "Notes de recherche", type: "Sources", meta: "Analyse · 3 observations", body: "OBSERVATION 01\nLe message principal doit être lisible dès le premier écran.\n\nOBSERVATION 02\nUne preuve concrète rend une proposition plus facile à évaluer qu’une accumulation de fonctionnalités.\n\nOBSERVATION 03\nSur mobile, la décision attendue doit précéder les informations secondaires.\n\nPROVENANCE\nExemples rédigés pour cette proposition d’expérience. Aucun résultat de recherche externe n’est revendiqué." },
  { "id": "visual", "title": "La famille Céramique", "type": "Images", "meta": "Personnages originaux · concept v1", "body": "DIRECTION\nOru : coordination, céramique ivoire, arche asymétrique.\nVek : analyse, céramique pétrole, pli vertical.\nNim : création, céramique corail, éventail.\nTav : exécution, céramique olive, pont bas.\n\nMATIÈRE COMMUNE\nUne surface satinée, deux regards encastrés et une encoche à tranche bronze. Les silhouettes et les couleurs distinguent les agents.\n\nPROVENANCE\nConcepts originaux générés pour cette proposition ZOUVANE. Le casting et les quatre portraits sont conservés dans design/experience/identity.\n\nSTATUT\nConcept art v1 à valider. Ces images ne sont ni des modèles 3D éditables ni des avatars vectoriels finalisés.\n\nPRINCIPE\nLe nom, le rôle, l’apparence et le moteur sont distincts. Un changement de moteur ne change pas le personnage." }
];
documents.push({ id: "summarydoc", title: "Synthèse du projet", type: "Synthèse", meta: "Décisions · version 1", body: "DÉCISION 01\nOrganiser l’espace autour de sept rubriques : Accueil, Conversations, Missions, Créations, Connaissances, Agents et Applications.\n\nDÉCISION 02\nMettre la décision attendue avant les indicateurs et les historiques.\n\nDÉCISION 03\nConserver une palette ivoire et encre, avec un accent terracotta distinct des couleurs des agents.\n\nSTATUT\nProposition d’expérience et données locales de démonstration." });
documents.push({ "id": "personalitydoc", "title": "Grammaire des personnages", "type": "Direction artistique", "meta": "Céramique · concept v1", "body": "IDENTITÉ\nZOUVANE — Vos idées prennent forme.\nVotre équipe IA, dans un seul espace.\n\nQUATRE RÔLES\nOru coordonne. Vek analyse. Nim crée. Tav exécute.\n\nUNE FAMILLE\nCéramique : des volumes simples, une matière satinée, deux regards encastrés, une encoche à tranche bronze. La silhouette complète reste visible dans les portraits.\n\nSTATUT DU TRAVAIL\nL’état de l’agent provient de ses missions. Priorité : à valider, en cours, en pause, disponible. Il reste écrit en dehors du portrait.\n\nMOTEURS\nLes modèles et les outils se configurent séparément de l’identité.\n\nPROCHAINE ÉTAPE\nProduire les versions vectorielles adaptées à 24, 40 et 80 pixels. Les portraits de cette démonstration restent des concepts raster à valider." });
const applications = [
  { id: "drive", name: "Google Drive", mark: "G", description: "Retrouver les documents utiles à une mission et choisir les dossiers accessibles.", scopes: ["Lire les fichiers sélectionnés", "Créer des documents après validation"], enabled: true, category: "Documents" },
  { id: "github", name: "GitHub", mark: "GH", description: "Relier un dépôt au travail de l’agent et examiner ses propositions de changement.", scopes: ["Lire un dépôt choisi", "Préparer une proposition de modification"], enabled: true, category: "Développement" },
  { id: "slack", name: "Slack", mark: "#", description: "Utiliser le contexte de canaux sélectionnés et préparer des messages à relire.", scopes: ["Lire les canaux choisis", "Préparer un brouillon de message"], enabled: false, category: "Communication" },
  { id: "xai", name: "xAI · Grok", mark: "x", description: "Choisir un moteur de conversation. L’accès API et ses coûts restent distincts de l’application.", scopes: ["Envoyer les demandes autorisées", "Recevoir une réponse du modèle"], enabled: false, category: "Intelligence" },
  { id: "anthropic", name: "Anthropic", mark: "A", description: "Ajouter un moteur compatible aux missions de rédaction, de recherche ou de code.", scopes: ["Envoyer les demandes autorisées", "Utiliser les outils explicitement activés"], enabled: false, category: "Intelligence" },
  { id: "openai", name: "OpenAI", mark: "O", description: "Configurer un moteur et les capacités exposées par son API, selon votre accès.", scopes: ["Envoyer les demandes autorisées", "Traiter les pièces jointes sélectionnées"], enabled: false, category: "Intelligence" }
];
const state = { route: "accueil", missionFilter: "all", missionQuery: "", creationFilter: "Tout", agentFilter: "Tout", agentCompact: false, appFilter: "Tout", knowledgeQuery: "", workshopTab: "preview", version: 3, chatMobile: "chat", agentTab: "identity", agentSize: 80, agentId: "oru", chatAgent: "oru", chatTitle: "Lancement Atelier S.", messages: [], draft: "", theme: "light", motion: "calm", dense: false, modal: null };
const page = document.getElementById("page");
const dialog = document.getElementById("dialog");
let toastTimer;
function activeAgent(id) {
  return agents.find(function(a) {
    return a.id === id;
  }) || agents[0];
}
function pendingCount() {
  return missions.filter(function(m) {
    return m.status === "wait";
  }).length;
}
function agentStatus(agentId) {
  const owned = missions.filter(function(mission) {
    return mission.agent === agentId;
  });
  return ["wait", "work", "pause"].find(function(status) {
    return owned.some(function(mission) {
      return mission.status === status;
    });
  }) || "ready";
}
function creationCountLabel(count) {
  return count + (count === 1 ? " création d’exemple" : " créations d’exemple");
}
function navTo(route) {
  if (!NAV.some(function(n) {
    return n[0] === route;
  })) return;
  if (location.hash.slice(1) === route) {
    state.route = route;
    render();
  } else location.hash = route;
  closeDialog();
}
function renderIcons(root) {
  (root || document).querySelectorAll("[data-icon]").forEach(function(el) {
    el.innerHTML = icon(el.dataset.icon, 16);
  });
}
function renderNav() {
  document.getElementById("desktop-nav").innerHTML = NAV.map(function(n) {
    return '<a class="nav-link ' + (state.route === n[0] ? "active" : "") + '" href="#' + n[0] + '" ' + (state.route === n[0] ? 'aria-current="page"' : "") + ' title="' + n[1] + '">' + icon(n[2], 17) + '<span class="nav-label">' + n[1] + "</span>" + (n[0] === "missions" && pendingCount() ? '<span class="nav-count">' + pendingCount() + "</span>" : "") + "</a>";
  }).join("");
  document.getElementById("mobile-nav").innerHTML = NAV.slice(0, 4).map(function(n) {
    return '<a href="#' + n[0] + '" class="' + (state.route === n[0] ? "active" : "") + '" ' + (state.route === n[0] ? 'aria-current="page"' : "") + ">" + icon(n[2], 18) + "<span>" + n[1] + "</span></a>";
  }).join("") + '<button type="button" data-action="more" class="' + (NAV.slice(4).some(function(n) {
    return n[0] === state.route;
  }) ? "active" : "") + '" aria-label="Plus de rubriques">' + icon("more", 18) + "<span>Plus</span></button>";
  document.getElementById("team-mini").innerHTML = agents.map(function(a) {
    const status = agentStatus(a.id);
    const presence = status === "wait" ? "wait" : status === "pause" ? "pause" : status === "ready" ? "rest" : "";
    return '<button class="mini-agent" data-action="agent" data-id="' + a.id + '" type="button">' + avatar(a.id) + "<span>" + escapeHTML(a.name) + "<small>" + escapeHTML(a.role) + " · " + statusLabel(status) + '</small></span><i class="presence ' + presence + '" aria-hidden="true"></i></button>';
  }).join("");
  document.getElementById("crumb").textContent = NAV.find(function(n) {
    return n[0] === state.route;
  })[1];
}
function miniPage() {
  return '<div class="mini-page" aria-hidden="true"><small>ATELIER S.</small><strong>Moins.<br>Mais mieux.</strong><span>Des objets pensés pour durer.</span><i></i></div>';
}
function heading(eyebrow, title, description, action) {
  return '<div class="page-heading"><div><p class="eyebrow">' + eyebrow + "</p><h1>" + title + "</h1>" + (description ? '<p class="page-description">' + description + "</p>" : "") + "</div>" + (action || "") + "</div>";
}
function missionRow(m) {
  return '<button class="mission-row" data-action="mission" data-id="' + m.id + '" type="button">' + avatar(m.agent) + "<div><h3>" + escapeHTML(m.title) + "</h3><p>" + escapeHTML(activeAgent(m.agent).name) + " · " + escapeHTML(m.step) + '</p></div><div class="row-end">' + badge(m.status) + icon("chevron", 14) + "</div></button>";
}
function home() {
  const pending = missions.find(function(m) {
    return m.status === "wait";
  });
  const decision = pending ? '<section class="decision-card" aria-label="Votre décision prioritaire"><div class="decision-body"><div class="section-kicker">01 / UNE DÉCISION VOUS ATTEND</div><h2>La page de lancement est prête.</h2><p>Oru a rassemblé la recherche et préparé une proposition. <br>Un dernier regard avant de passer à la suite.</p><div class="decision-bottom"><div class="byline">' + avatar("oru", "avatar-sm") + "<span>Préparé par <strong>Oru</strong> · version 3</span></div>" + button("Examiner la proposition", "mission", "primary", "arrow", 'data-id="' + pending.id + '"') + '</div></div><div class="decision-art">' + miniPage() + "<small>ATELIER S. / APERÇU LOCAL</small></div></section>" : '<section class="decision-card"><div class="decision-body"><div class="section-kicker">LES DÉCISIONS SONT À JOUR</div><h2>Votre équipe a le champ libre.</h2><p>La proposition a été validée dans cette démonstration. Vous pouvez retrouver le document et revenir sur le travail.</p><div class="decision-bottom"><div class="byline">' + icon("check", 15) + "Validation locale enregistrée</div>" + button("Voir les créations", "navigate", "primary", "arrow", 'data-to="creations"') + '</div></div><div class="decision-art">' + miniPage() + "<small>VERSION 3 / EXEMPLE</small></div></section>";
  return heading("ZOUVANE · VOTRE VUE D’ENSEMBLE", "Vos idées<br>prennent forme.", "Votre équipe IA, dans un seul espace.", button("Nouvelle mission", "new-mission", "", "plus")) + decision + '<section class="metrics" aria-label="Indicateurs d’exemple"><div class="metric"><span class="metric-value">' + missions.filter(function(m) {
    return m.status === "work";
  }).length + '</span><span class="metric-text"><i class="dot ok"></i>En cours<br>missions suivies</span></div><div class="metric"><span class="metric-value">' + pendingCount() + '</span><span class="metric-text"><i class="dot warn"></i>À valider<br>votre attention</span></div><div class="metric"><span class="metric-value">04</span><span class="metric-text">Résultats prêts<br>dans votre espace</span></div><div class="metric"><span class="metric-value">3,09<span style="font-size:14px"> $</span></span><span class="metric-text">Budget illustratif<br>exemple du jour</span></div></section><div class="home-columns"><section><div class="section-heading"><h2>Les missions en mouvement <span class="count">' + missions.length + '</span></h2><button class="text-button" data-nav="missions">Tout voir </button></div><div class="panel">' + missions.slice(0, 4).map(missionRow).join("") + '</div></section><section><div class="section-heading"><h2>Votre équipe</h2><button class="text-button" data-nav="agents">Découvrir </button></div><div class="panel team-feature"><img src="' + ASSETS.team + '" alt="Casting original : Oru ivoire, Vek pétrole, Nim corail et Tav olive"><span class="reference-label">Concept original · v1</span><div class="team-feature-text"><h3>Quatre rôles. Une équipe.</h3><p>Oru coordonne. Vek analyse.<br>Nim crée. Tav exécute.</p><button class="text-button" data-nav="agents">Rencontrer les agents </button></div></div></section></div><section class="results-section"><div class="section-heading"><h2>Prêt à être utilisé</h2><button class="text-button" data-nav="creations">Toutes les créations </button></div><div class="results-grid">' + [["launch", "globe", "Page de lancement", "Site · Oru · v3"], ["research", "file", "Note de positionnement", "Document · Vek"], ["family", "image", "Le casting ZOUVANE", "Concept original · Nim"]].map(function(r) {
    return '<button class="result-card" data-action="creation" data-id="' + r[0] + '"><span class="result-icon">' + icon(r[1], 17) + "</span><span><h3>" + r[2] + "</h3><p>" + r[3] + "</p></span></button>";
  }).join("") + '</div></section><p class="footnote">' + icon("info", 12) + "Proposition d’expérience. Missions, budgets et résultats sont des exemples locaux ; aucune IA n’est exécutée.</p>";
}
function filters(items, selected, action) {
  return '<div class="filter-list" role="group" aria-label="Filtrer">' + items.map(function(item) {
    const pair = Array.isArray(item) ? item : [item, item];
    return '<button class="filter ' + (selected === pair[0] ? "active" : "") + '" data-action="' + action + '" data-value="' + pair[0] + '" aria-pressed="' + (selected === pair[0]) + '">' + pair[1] + "</button>";
  }).join("") + "</div>";
}
function missionsView() {
  const filtered = missions.filter(function(m) {
    return (state.missionFilter === "all" || m.status === state.missionFilter) && m.title.toLowerCase().includes(state.missionQuery.toLowerCase());
  });
  return heading("DU BRIEF AU RÉSULTAT", "Les missions.", "Un objectif, une équipe et une prochaine étape visible.", button("Nouvelle mission", "new-mission", "primary", "plus")) + '<div class="toolbar">' + filters([["all", "Toutes"], ["work", "En cours"], ["wait", "À valider"], ["done", "Terminées"], ["pause", "En pause"]], state.missionFilter, "mission-filter") + '<label class="search-field">' + icon("search", 14) + '<input type="search" data-search="missions" placeholder="Chercher une mission" aria-label="Chercher une mission" value="' + escapeHTML(state.missionQuery) + '"></label></div><div class="mission-grid">' + (filtered.length ? filtered.map(function(m) {
    return '<article class="mission-card"><div class="card-top"><span class="agent-signature">' + avatar(m.agent, "avatar-sm") + "<strong>" + escapeHTML(activeAgent(m.agent).name) + "</strong></span>" + badge(m.status) + "</div><h3>" + escapeHTML(m.title) + "</h3><p>" + escapeHTML(m.detail) + '</p><div><div class="progress-track" role="progressbar" aria-label="Avancement illustratif" aria-valuenow="' + m.progress + '" aria-valuemin="0" aria-valuemax="100"><span style="width:' + m.progress + '%"></span></div><div class="progress-meta"><span>' + escapeHTML(m.step) + "</span><span>" + m.progress + ' %</span></div></div><div class="card-bottom"><span>' + m.when + " · exemple</span>" + button("Ouvrir la mission", "mission", "small", "arrow", 'data-id="' + m.id + '"') + "</div></article>";
  }).join("") : '<div class="empty-state"><h3>Aucune mission dans cette vue.</h3><p>Choisissez un autre filtre ou créez une mission locale.</p></div>') + '</div><p class="footnote">' + icon("info", 12) + "Les actions modifient seulement les données de cette session de démonstration.</p>";
}
function previewSite() {
  return '<div class="site-preview"><div class="preview-nav"><strong>atelier s.</strong><span>LES OBJETS &nbsp;&nbsp; NOTRE APPROCHE</span></div><div class="preview-body"><div class="preview-eyebrow">L’ESSENTIEL, BIEN PENSÉ.</div><h2>' + (state.version === 1 ? "Des objets.<br>Du sens." : "Moins.<br>Mais mieux.") + '</h2><p>Des objets utiles, des matières sincères et le temps de bien faire les choses.</p><span class="preview-cta">Découvrir la collection</span><div class="preview-art" aria-hidden="true"><span></span><span></span><span></span></div></div></div><p class="preview-caption">Composition locale · version ' + state.version + " · page de démonstration</p>";
}
function codeText() {
  // The code view and download use the same markup and preview rules as the UI.
  // Select only preview styles from our own stylesheet, including responsive rules.
  const styleElement = document.getElementById("experience-styles");
  function previewRules(rules) {
    return Array.from(rules || []).map(function(rule) {
      if (rule.type === 1 && /\.(?:site-preview|preview-[\w-]+)/.test(rule.selectorText)) return rule.cssText;
      if (rule.type === 4) {
        const nested = previewRules(rule.cssRules);
        return nested ? "@media " + rule.conditionText + " {\n" + nested + "\n}" : "";
      }
      return "";
    }).filter(Boolean).join("\n");
  }
  const base = '* { box-sizing: border-box; }\nbody { margin: 0; background: #f4f2ee; color: #23262b; --faint: #77786f; font: 16px/1.5 Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif; }\nh1,h2,p { margin: 0; }\nmain { max-width: 620px; margin: 32px auto; padding: 20px; }';
  const css = base + "\n" + previewRules(styleElement && styleElement.sheet ? styleElement.sheet.cssRules : []);
  return '<!doctype html>\n<html lang="fr">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>Atelier S. — version ' + state.version + '</title>\n<style>\n' + css + '\n</style>\n</head>\n<body>\n<main aria-label="Page de lancement, exemple local">\n' + previewSite() + '\n</main>\n</body>\n</html>';
}
function workshopContent() {
  if (state.workshopTab === "code") return '<p class="field-hint" style="margin:0 0 12px">Document HTML de l’aperçu. Cette démonstration ne compile pas de projet React.</p><pre class="code-panel"><code>' + escapeHTML(codeText()) + "</code></pre>";
  if (state.workshopTab === "versions") return '<p class="field-hint" style="margin:0 0 15px">Choisissez une version pour actualiser l’aperçu local.</p>' + [3, 2, 1].map(function(n) {
    return '<button class="version-row ' + (state.version === n ? "active" : "") + '" data-action="version" data-value="' + n + '" aria-pressed="' + (state.version === n) + '"><span class="version-index">v' + n + "</span><span><strong>" + { 3: "Hiérarchie et lecture mobile", 2: "Message et composition", 1: "Première proposition" }[n] + "</strong><small>" + { 3: "Version proposée · Oru", 2: "Variation de mise en page", 1: "Exploration initiale" }[n] + "</small></span>" + (state.version === n ? icon("check", 15) : "") + "</button>";
  }).join("");
  return previewSite();
}
function chat() {
  const a = activeAgent(state.chatAgent);
  const threadData = [["Lancement Atelier S.", "Une proposition à examiner"], ["Notes de recherche", "Synthèse & sources"], ["Univers des personnages", "Direction artistique"]];
  return '<div class="page-heading chat-heading"><div><h1>Conversations</h1><p class="page-description">Le dialogue et le résultat, au même endroit.</p></div>' + button("Choisir un agent", "choose-agent", "", "agents") + '</div><div class="chat-mobile-tabs" role="group" aria-label="Vue de la conversation">' + button("Discussion", "chat-mobile", state.chatMobile === "chat" ? "active" : "", "chat", 'data-value="chat"') + button("Atelier · v" + state.version, "chat-mobile", state.chatMobile === "workshop" ? "active" : "", "creation", 'data-value="workshop"') + '</div><div class="chat-layout ' + (state.chatMobile === "workshop" ? "show-workshop" : "") + '"><aside class="thread-list" aria-label="Conversations d’exemple"><h2>Récemment</h2>' + threadData.map(function(t) {
    return '<button class="thread ' + (state.chatTitle === t[0] ? "active" : "") + '" data-action="thread" data-value="' + t[0] + '"><strong>' + t[0] + "</strong><small>" + t[1] + "</small></button>";
  }).join("") + '<p class="field-hint" style="padding:18px 8px;border-top:1px solid var(--line);margin-top:20px">Ces échanges sont des exemples préparés pour explorer l’interface.</p></aside><section class="chat-pane" aria-label="Discussion"><header class="chat-agent-head">' + avatar(a.id) + "<span><strong>" + escapeHTML(a.name) + "</strong><small>" + escapeHTML(a.role) + ' · exemple</small></span><button class="icon-btn" data-action="agent" data-id="' + a.id + '" aria-label="Ouvrir la fiche de ' + escapeHTML(a.name) + '">' + icon("more", 17) + '</button></header><div class="messages" id="messages"><div class="chat-date">CONVERSATION D’EXEMPLE · AUJOURD’HUI</div><div class="user-message">Prépare une page de lancement pour Atelier S. Quelque chose de simple, chaleureux et précis.</div><div class="message-label">' + avatar(a.id, "avatar-sm") + escapeHTML(a.name) + '<small>Exemple de réponse</small></div><div class="assistant-message"><p>La proposition est prête. J’ai gardé une idée centrale : <strong>moins d’objets, mieux pensés.</strong></p><p>Voici les trois choix qui structurent la page :</p><ol><li>Une promesse lisible dès le premier écran.</li><li>Une palette naturelle, avec une composition aérée.</li><li>Un parcours court vers la découverte des objets.</li></ol><p>Vous pouvez examiner la page dans l’atelier, comparer ses versions ou préciser ce qui doit évoluer.</p><button class="message-source" data-action="document" data-id="brief">' + icon("file", 11) + 'Brief · Atelier S.</button><button class="message-source" data-action="document" data-id="voice">' + icon("knowledge", 11) + 'Préférences d’écriture</button><button class="artifact-link" data-action="show-workshop"><span class="artifact-icon">' + icon("globe", 18) + "</span><span><strong>Page de lancement · Atelier S.</strong><small>Aperçu interactif local · version " + state.version + "</small></span>" + icon("expand", 15) + '</button><div class="message-actions"><button class="text-button" data-action="copy-message">' + icon("copy", 12) + 'Copier</button><button class="text-button" data-action="sources">' + icon("link", 12) + "Voir les sources</button></div></div>" + state.messages.map(function(m) {
    return '<div class="user-message" style="margin-top:24px">' + escapeHTML(m) + '</div><p class="field-hint" style="margin-bottom:16px">Message ajouté localement. Cette démonstration n’appelle aucun modèle d’IA.</p>';
  }).join("") + '</div><div class="composer-wrap"><form class="composer" id="chat-form"><textarea id="chat-input" aria-label="Message à ajouter à la démonstration" placeholder="Précisez ce que vous aimeriez changer…">' + escapeHTML(state.draft) + '</textarea><div class="composer-bottom"><span class="composer-model">' + icon("fold", 12) + 'Mode démonstration locale</span><button class="send-button" type="submit" aria-label="Ajouter ce message à la démonstration">' + icon("send", 16) + '</button></div></form><p class="composer-note">Aucune génération IA. Votre saisie reste dans cette page.</p></div></section><aside class="workshop" aria-label="Atelier"><header class="workshop-head"><span><strong>Atelier S. — Page de lancement</strong><small><i class="dot ok"></i>Exemple local · v' + state.version + '</small></span><button class="icon-btn" data-action="preview-large" aria-label="Agrandir l’aperçu">' + icon("expand", 15) + '</button></header><div class="workshop-tabs" role="tablist" aria-label="Vues de l’atelier">' + [["preview", "Aperçu"], ["code", "Code"], ["versions", "Versions"]].map(function(t) {
    return '<button role="tab" id="tab-' + t[0] + '" class="tab ' + (state.workshopTab === t[0] ? "active" : "") + '" aria-selected="' + (state.workshopTab === t[0]) + '" aria-controls="workshop-panel" tabindex="' + (state.workshopTab === t[0] ? "0" : "-1") + '" data-action="workshop-tab" data-value="' + t[0] + '">' + t[1] + "</button>";
  }).join("") + '</div><div class="workshop-content" id="workshop-panel" role="tabpanel" aria-labelledby="tab-' + state.workshopTab + '">' + workshopContent() + '</div><footer class="workshop-footer"><span>Version ' + state.version + " · document d’exemple</span>" + button("Exporter", "export-site", "small", "download") + "</footer></aside></div>";
}
function creationCover(c) {
  if (c.kind === "photo") return '<div class="creation-cover photo"><img src="' + ASSETS.team + '" alt="Casting original des quatre agents ZOUVANE"></div>';
  if (c.kind === "site") return '<div class="creation-cover site">' + miniPage() + "</div>";
  if (c.kind === "chart") return '<div class="creation-cover chart" aria-label="Exemple de résultats : 24, 36, 31 et 48"><div class="chart-cover"><span style="height:40%" data-value="24"></span><span style="height:70%" data-value="36"></span><span style="height:56%" data-value="31"></span><span style="height:94%" data-value="48"></span></div></div>';
  return '<div class="creation-cover report"><div class="paper-cover" aria-hidden="true"><small>ZOUVANE / NOTES</small><strong>' + { research: "Observer.<br>Comprendre.<br>Décider.", summary: "Le projet,<br>en quelques<br>décisions.", personality: "Une famille.<br>Quatre façons<br>de faire." }[c.id] + '</strong><div class="paper-lines"><span></span><span></span><span style="width:70%"></span></div><i class="paper-number">01 — 04</i></div></div>';
}
function creationsView() {
  const filtered = creations.filter(function(c) {
    return state.creationFilter === "Tout" || c.type === state.creationFilter;
  });
  return heading("UNE BIBLIOTHÈQUE DE RÉSULTATS", "Vos créations.", "Des documents, des pages et des visuels que vous pouvez retrouver et reprendre.", button("Demander une création", "create-request", "primary", "plus")) + '<div class="toolbar">' + filters(["Tout", "Sites", "Documents", "Images"], state.creationFilter, "creation-filter") + '<span class="field-hint" style="margin:0">' + creationCountLabel(filtered.length) + '</span></div><div class="library-grid">' + filtered.map(function(c) {
    return '<button class="creation-card" data-action="creation" data-id="' + c.id + '">' + creationCover(c) + '<div class="creation-info"><h3>' + c.title + "</h3><p>" + c.meta + '</p><div class="card-top"><span class="type-chip">' + c.type + "</span>" + avatar(c.agent, "avatar-sm") + "</div></div></button>";
  }).join("") + "</div>";
}
function knowledge() {
  const ds = documents.filter(function(d) {
    return (d.title + " " + d.type).toLowerCase().includes(state.knowledgeQuery.toLowerCase());
  });
  return heading("UN CONTEXTE PARTAGÉ", "Vos connaissances.", "Les documents et les préférences qui donnent du contexte au travail.", button("Ajouter un document", "import-document", "primary", "plus")) + '<input type="file" id="knowledge-file" accept=".txt,.md,.csv,.json" hidden><div class="toolbar"><span class="field-hint" style="margin:0">' + documents.length + ' documents · exemples et imports locaux</span><label class="search-field">' + icon("search", 14) + '<input type="search" data-search="knowledge" placeholder="Rechercher un document" aria-label="Rechercher un document" value="' + escapeHTML(state.knowledgeQuery) + '"></label></div><div class="knowledge-layout"><section><div class="panel">' + (ds.length ? ds.map(function(d) {
    return '<button class="document-row" data-action="document" data-id="' + d.id + '"><span class="document-icon">' + icon(d.type === "Images" ? "image" : "file", 17) + "</span><span><h3>" + escapeHTML(d.title) + "</h3><p>" + escapeHTML(d.meta) + "</p></span>" + icon("chevron", 15) + "</button>";
  }).join("") : '<div class="empty-state"><h3>Aucun document trouvé.</h3></div>') + '</div><div class="knowledge-notice">' + icon("shield", 20) + '<span>Un document ajouté ici reste dans la mémoire de cette page. Aucun fichier n’est téléversé ni envoyé à un fournisseur d’IA.</span></div></section><aside class="panel memory-card"><div class="section-kicker">PRÉFÉRENCES D’ÉQUIPE</div><h3 style="margin-top:12px">Ce que l’équipe garde en tête.</h3><div class="memory-note">Privilégier des réponses claires et structurées.<small>Préférence d’exemple · modifiable</small></div><div class="memory-note">Montrer les sources et signaler les incertitudes.<small>Préférence d’exemple · modifiable</small></div>' + button("Relire et modifier", "edit-memory", "", "knowledge") + "</aside></div>";
}
function agentsView() {
  const filtered = agents.filter(function(a) {
    return state.agentFilter === "Tout" || a.roleKey === state.agentFilter;
  });
  return heading("QUATRE RÔLES, UNE ÉQUIPE", "Les agents.", "Une identité stable. Des moteurs et des outils choisis séparément.") + '<section class="agents-banner"><div class="agents-banner-text"><div class="section-kicker">LA FAMILLE CÉRAMIQUE</div><h2>Une présence.<br>Une manière de faire.</h2><p>Oru, Vek, Nim et Tav accompagnent chaque étape. Leurs silhouettes se répondent ; leurs rôles se complètent.</p><span class="reference-label">Personnages originaux · concept v1</span></div><img src="' + ASSETS.team + '" alt="De gauche à droite : Oru, Vek, Nim et Tav, concepts originaux en céramique"></section><div class="toolbar">' + filters(["Tout", "Coordination", "Analyse", "Création", "Exécution"], state.agentFilter, "agent-filter") + '<div class="segmented" role="group" aria-label="Présentation des agents">' + button("Portraits", "agent-view", !state.agentCompact ? "primary small" : "small", "creation", 'data-value="portraits" aria-pressed="' + !state.agentCompact + '"') + button("Compacte", "agent-view", state.agentCompact ? "primary small" : "small", "list", 'data-value="compact" aria-pressed="' + state.agentCompact + '"') + '</div></div><div class="agent-grid ' + (state.agentCompact ? "compact" : "") + '">' + filtered.map(function(a) {
    return '<article class="agent-card agent-' + a.id + '"><div class="agent-portrait"><img src="' + ASSETS[a.asset] + '" alt="Concept original de ' + escapeHTML(a.name) + ', famille Céramique"><span class="reference-label">Concept v1</span></div><div class="agent-card-body"><div><div class="card-top"><h3>' + escapeHTML(a.name) + "</h3>" + badge(agentStatus(a.id)) + '</div><p class="agent-role">' + escapeHTML(a.role) + '</p></div><p class="agent-description">' + escapeHTML(a.description) + '</p><div class="card-bottom"><span>Céramique</span>' + button("Découvrir", "agent", "small", null, 'data-id="' + a.id + '"') + "</div></div></article>";
  }).join("") + '</div><p class="footnote">' + icon("info", 14) + "Concepts originaux à valider. Les portraits sont des rendus de proposition ; les avatars vectoriels de petite taille restent à produire.</p>";
}
function appsView() {
  const filtered = applications.filter(function(a) {
    return state.appFilter === "Tout" || (state.appFilter === "Configurées" ? a.enabled : !a.enabled);
  });
  return heading("LES BONS OUTILS, AU BON ENDROIT", "Les applications.", "Un accès visible et choisi pour chaque service.") + '<div class="integration-note">' + icon("shield", 22) + '<p><strong>Vous gardez la main sur les accès.</strong>Chaque connexion précise ce que l’agent peut lire ou préparer. Ce prototype présente les réglages ; il ne connecte aucun compte et ne demande aucune clé.</p></div><div class="toolbar">' + filters(["Tout", "Configurées", "À découvrir"], state.appFilter, "app-filter") + '<span class="field-hint" style="margin:0">Configurations illustratives</span></div><div class="application-grid">' + filtered.map(function(a) {
    return '<article class="application-card"><div class="card-top"><span class="app-logo">' + a.mark + '</span><span class="type-chip">' + a.category + "</span></div><h3>" + a.name + "</h3><p>" + a.description + '</p><span class="status ' + (a.enabled ? "done" : "") + '">' + (a.enabled ? "Exemple configuré" : "À découvrir") + "</span>" + button("Voir les accès", "application", "", "arrow", 'data-id="' + a.id + '"') + "</article>";
  }).join("") + "</div>";
}
function render() {
  renderNav();
  const views = { accueil: home, conversations: chat, missions: missionsView, creations: creationsView, connaissances: knowledge, agents: agentsView, applications: appsView };
  page.innerHTML = views[state.route]();
  document.title = "ZOUVANE — " + NAV.find(function(n) {
    return n[0] === state.route;
  })[1] + " · Prototype";
  renderIcons(page);
}
function toast(message) {
  const el = document.getElementById("toast");
  el.textContent = message;
  el.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function() {
    el.classList.remove("visible");
  }, 4e3);
}
function openDialog(title, body, wide) {
  document.getElementById("dialog-content").innerHTML = '<header class="dialog-head"><h2 id="dialog-title">' + title + '</h2><button class="icon-btn" data-action="close" aria-label="Fermer">' + icon("close", 17) + '</button></header><div class="dialog-body">' + body + "</div>";
  dialog.classList.toggle("wide", !!wide);
  if (!dialog.open) dialog.showModal();
}
function closeDialog() {
  if (dialog.open) dialog.close();
  state.modal = null;
}
function missionTimeline(mission) {
  const started = Number(mission.progress) > 0;
  const hasResult = typeof mission.result === "string" && mission.result.trim() !== "" && !/^Aucun résultat/i.test(mission.result.trim());
  const steps = [
    started ? { kind: "done", title: "Brief préparé dans l’exemple", detail: "Objectif, documents et limites rassemblés." } : { kind: "pending", title: "Brief à examiner", detail: "Aucune préparation n’est encore indiquée pour cette mission." },
    hasResult ? { kind: mission.status === "done" ? "done" : "current", title: "Résultat disponible dans l’exemple", detail: mission.result } : { kind: "pending", title: "Aucun résultat pour l’instant", detail: "Un résultat apparaîtra ici après sa préparation." }
  ];
  if (mission.status === "done") {
    steps.push({ kind: "done", title: "Mission terminée dans l’exemple", detail: mission.step });
  } else if (mission.status === "wait") {
    steps.push({ kind: "current", title: "Votre validation est attendue", detail: mission.step });
  } else if (mission.status === "pause") {
    steps.push({ kind: "pending", title: "La mission est en pause", detail: started ? "La progression indiquée est conservée dans l’exemple." : "Aucun travail n’a commencé." });
  } else {
    steps.push({ kind: "current", title: started ? "Travail en cours dans l’exemple" : "Travail à commencer dans l’exemple", detail: mission.step });
  }
  return '<ol class="timeline">' + steps.map(function(step) {
    return '<li class="' + step.kind + '"><span><strong>' + escapeHTML(step.title) + "</strong><small>" + escapeHTML(step.detail) + "</small></span></li>";
  }).join("") + "</ol>";
}
function missionDialog(id) {
  const m = missions.find(function(x) {
    return x.id === id;
  });
  if (!m) return;
  state.modal = "mission";
  state.modalId = id;
  const actions = (m.status === "wait" ? button("Valider la proposition", "approve-mission", "brand", "check", 'data-id="' + id + '"') : m.status === "work" ? button("Mettre en pause", "pause-mission", "", "pause", 'data-id="' + id + '"') : m.status === "pause" ? button("Reprendre", "resume-mission", "", "play", 'data-id="' + id + '"') : "") + button("Ouvrir dans l’atelier", "mission-chat", "primary", "arrow", 'data-id="' + id + '"');
  openDialog("La mission en détail", '<div class="card-top"><span class="agent-signature">' + avatar(m.agent) + "<strong>" + escapeHTML(activeAgent(m.agent).name) + "</strong></span>" + badge(m.status) + "</div><h3>" + escapeHTML(m.title) + "</h3><p>" + escapeHTML(m.detail) + '</p><div class="tag-list">' + m.tags.map(function(t) {
    return '<span class="tag">' + t + "</span>";
  }).join("") + '</div><div class="detail-stats"><span><small>Échéance</small><strong>' + m.when + "</strong></span><span><small>Avancement illustratif</small><strong>" + m.progress + " %</strong></span><span><small>Budget d’exemple</small><strong>" + m.cost + "</strong></span></div>" + missionTimeline(m) + '<div class="field-hint">Les boutons ci-dessous modifient l’exemple local. Aucun travail serveur n’est lancé.</div><div class="dialog-actions">' + actions + "</div>");
}
function newMission() {
  state.modal = "new-mission";
  openDialog("Une nouvelle mission", '<p>Définissez un objectif. Il sera ajouté à votre liste locale de démonstration.</p><form id="mission-form"><label class="field-label" for="mission-name">Quel résultat attendez-vous ?</label><input class="input" id="mission-name" name="title" required maxlength="110" placeholder="Ex. Préparer une synthèse du projet"><label class="field-label" for="mission-brief">Quelques précisions</label><textarea class="input textarea" id="mission-brief" name="brief" placeholder="Le contexte, les documents et les points à vérifier…"></textarea><label class="field-label" for="mission-agent">L’agent responsable</label><select class="input" id="mission-agent" name="agent">' + agents.map(function(a) {
    return '<option value="' + a.id + '">' + escapeHTML(a.name) + " · " + escapeHTML(a.role) + "</option>";
  }).join("") + '</select><p class="field-hint">La mission sera créée en pause. Aucun modèle ni service externe ne sera appelé.</p><div class="dialog-actions">' + button("Annuler", "close", "quiet") + '<button type="submit" class="button primary">' + icon("plus", 14) + "Créer dans la démonstration</button></div></form>");
}
function documentDialog(id) {
  const d = documents.find(function(x) {
    return x.id === id;
  });
  if (!d) return;
  openDialog(escapeHTML(d.title), '<div class="card-top"><span class="type-chip">' + escapeHTML(d.type) + '</span><small style="color:var(--muted)">Document local</small></div><p class="document-body">' + escapeHTML(d.body) + '</p><div class="dialog-actions">' + button("Télécharger le texte", "export-document", "", "download", 'data-id="' + id + '"') + button("Fermer", "close", "primary") + "</div>");
}
function creationDialog(id) {
  if (id === "results") {
    openDialog("Tableau des résultats", '<p>Quatre valeurs d’exemple, entièrement locales. Ce tableau ne représente pas une activité réelle.</p><table class="result-table"><thead><tr><th scope="col">Période</th><th scope="col">Résultats illustratifs</th></tr></thead><tbody><tr><th scope="row">Semaine 1</th><td>24</td></tr><tr><th scope="row">Semaine 2</th><td>36</td></tr><tr><th scope="row">Semaine 3</th><td>31</td></tr><tr><th scope="row">Semaine 4</th><td>48</td></tr></tbody></table><div class="dialog-actions">' + button("Exporter le CSV", "export-results", "", "download") + button("Fermer", "close", "primary") + "</div>");
    return;
  }
  if (id === "launch") {
    state.chatMobile = "workshop";
    state.workshopTab = "preview";
    navTo("conversations");
    if (id === "results") toast("L’atelier présente la page d’exemple. Les barres du tableau illustrent 24, 36, 31 et 48.");
    return;
  }
  if (id === "family") {
    openDialog("Le casting ZOUVANE — concept v1", '<img src="' + ASSETS.team + '" alt="Casting original ZOUVANE : Oru, Vek, Nim et Tav" style="width:100%;border-radius:10px"><p>Oru, Vek, Nim et Tav : quatre rôles au sein de la famille Céramique. Ce casting original est une <strong>proposition v1 à valider</strong>, conservée avec les portraits individuels dans le dossier d’identité du projet.</p><div class="dialog-actions">' + button("Voir les agents", "navigate", "primary", "agents", 'data-to="agents"') + "</div>", true);
    return;
  }
  const map = { research: "researchdoc", summary: "summarydoc", personality: "personalitydoc" };
  documentDialog(map[id] || "brief");
}
function agentTabBody(a) {
  if (state.agentTab === "appearance") {
    const sizes = [24, 40, 80].map(function(n) {
      return '<button class="size-option ' + (state.agentSize === n ? "active" : "") + '" data-action="avatar-size" data-value="' + n + '" aria-pressed="' + (state.agentSize === n) + '">' + n + " px</button>";
    }).join("");
    return "<p>La famille <strong>" + a.family + '</strong> définit la présence visuelle. Le statut du travail reste affiché séparément.</p><div class="avatar-size-preview agent-' + a.id + '"><img id="size-preview" class="' + (state.motion === "expressive" ? "calm-float" : "") + '" src="' + ASSETS[a.asset] + '" alt="Aperçu du portrait concept à ' + state.agentSize + ' pixels" style="width:' + state.agentSize + "px;height:" + state.agentSize + 'px"></div><div class="size-options" role="group" aria-label="Taille de l’aperçu">' + sizes + '</div><p class="field-hint">Aperçu d’un portrait concept. À 24 ou 40 pixels, il ne remplace pas un avatar vectoriel adapté ; la lisibilité finale reste à vérifier.</p><label class="field-label" for="agent-motion">Présence et mouvement</label><select class="input" id="agent-motion" data-setting="motion"><option value="calm" ' + (state.motion === "calm" ? "selected" : "") + '>Calme</option><option value="expressive" ' + (state.motion === "expressive" ? "selected" : "") + '>Expressive · aperçu léger</option><option value="none" ' + (state.motion === "none" ? "selected" : "") + '>Sans mouvement</option></select><p class="field-hint">La préférence de réduction des animations de l’appareil reste prioritaire. Les sons ne sont pas implémentés dans ce prototype.</p>';
  }
  if (state.agentTab === "tools") return "<p>L’identité de " + escapeHTML(a.name) + ' reste la même lorsque son moteur change.</p><div class="source-entry" style="margin-top:15px"><strong>' + a.model + '</strong><small>Configuration indicative · aucun fournisseur connecté</small></div><div class="tag-list">' + a.tools.map(function(t) {
    return '<span class="tag">' + t + "</span>";
  }).join("") + '</div><p style="margin-top:15px">Les accès aux documents et aux applications se décident séparément pour chaque mission.</p>' + button("Examiner les applications", "navigate", "small", "apps", 'data-to="applications" style="margin-top:16px"');
  return "<p>" + escapeHTML(a.description) + '</p><label class="field-label" for="agent-name">Nom</label><input class="input" id="agent-name" value="' + escapeHTML(a.name) + '" maxlength="30"><label class="field-label" for="agent-role">Rôle</label><input class="input" id="agent-role" value="' + escapeHTML(a.role) + '" maxlength="65"><label class="field-label" for="agent-tone">Manière de répondre</label><textarea class="input textarea" id="agent-tone" style="min-height:80px">' + escapeHTML(a.tone) + '</textarea><p class="field-hint">Modifications locales, limitées à cette session.</p>' + button("Enregistrer le profil local", "save-agent", "small", "check", 'data-id="' + a.id + '" style="margin-top:12px"');
}
function agentDialog(id, keepTab) {
  const a = activeAgent(id);
  state.agentId = id;
  state.modal = "agent";
  if (!keepTab) state.agentTab = "identity";
  openDialog("L’agent, en détail", '<div class="agent-detail"><aside class="agent-detail-image agent-' + a.id + '"><img src="' + ASSETS[a.asset] + '" alt="Concept original de ' + escapeHTML(a.name) + '"><p><strong>Concept original · v1.</strong><br>Famille ' + a.family + ". Une proposition de personnage à valider.</p></aside><section><h3>" + escapeHTML(a.name) + '</h3><p class="agent-role">' + escapeHTML(a.role) + "</p>" + badge(agentStatus(a.id)) + '<div class="workshop-tabs" role="tablist" aria-label="Profil de l’agent">' + [["identity", "Identité"], ["appearance", "Apparence"], ["tools", "Moteur & outils"]].map(function(t) {
    return '<button class="tab ' + (state.agentTab === t[0] ? "active" : "") + '" role="tab" id="agent-tab-' + t[0] + '" aria-selected="' + (state.agentTab === t[0]) + '" aria-controls="agent-tab-panel" tabindex="' + (state.agentTab === t[0] ? 0 : -1) + '" data-action="agent-tab" data-value="' + t[0] + '">' + t[1] + "</button>";
  }).join("") + '</div><div class="agent-tab-content" id="agent-tab-panel" role="tabpanel" aria-labelledby="agent-tab-' + state.agentTab + '">' + agentTabBody(a) + '</div></section></div><div class="dialog-actions">' + button("Ouvrir une conversation", "agent-chat", "primary", "chat", 'data-id="' + a.id + '"') + "</div>", true);
}
function applicationDialog(id) {
  const a = applications.find(function(x) {
    return x.id === id;
  });
  if (!a) return;
  openDialog(a.name + " — les accès", '<div class="card-top"><span class="app-logo" style="margin:0">' + a.mark + '</span><span class="type-chip">' + a.category + "</span></div><p>" + a.description + '</p><h3 style="font-size:16px">Exemple de périmètre</h3>' + a.scopes.map(function(s, i) {
    return '<label class="check-row"><input type="checkbox" name="scope" ' + (a.enabled || i === 0 ? "checked" : "") + "><span>" + s + "</span></label>";
  }).join("") + '<p class="field-hint">Ces choix illustrent le parcours. Aucun compte réel, jeton ou clé n’est demandé ni enregistré.</p><div class="dialog-actions">' + button(a.enabled ? "Désactiver l’exemple" : "Activer l’exemple", "toggle-application", a.enabled ? "" : "primary", "check", 'data-id="' + id + '"') + "</div>");
}
function settingsDialog() {
  state.modal = "settings";
  openDialog("Réglages de l’expérience", '<p>Personnalisez cette démonstration. Les préférences d’affichage restent locales.</p><section class="setting-section"><h3>Apparence</h3><div class="segmented">' + button("Clair", "set-theme", state.theme === "light" ? "primary" : "", "sun", 'data-value="light"') + button("Sombre", "set-theme", state.theme === "dark" ? "primary" : "", "moon", 'data-value="dark"') + '</div></section><section class="setting-section"><h3>Densité</h3><label class="check-row"><input type="checkbox" data-setting="dense" ' + (state.dense ? "checked" : "") + '><span><strong>Listes compactes</strong><small>Réduit l’espacement des missions et de leurs cartes.</small></span></label></section><section class="setting-section"><h3>Mouvement</h3><select class="input" data-setting="motion" aria-label="Mouvement"><option value="calm" ' + (state.motion === "calm" ? "selected" : "") + '>Calme</option><option value="expressive" ' + (state.motion === "expressive" ? "selected" : "") + '>Expressif</option><option value="none" ' + (state.motion === "none" ? "selected" : "") + '>Sans mouvement</option></select><p class="field-hint">Le réglage système de réduction du mouvement est toujours respecté.</p></section><section class="setting-section"><h3>Repartir de l’exemple</h3><p class="field-hint">Rétablit les missions et efface les messages de démonstration ajoutés pendant cette session.</p>' + button("Réinitialiser la démonstration", "reset", "", "history", 'style="margin-top:12px"') + "</section>");
}
function applyTheme(theme) {
  state.theme = theme;
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem("zouvane.experience.theme", theme);
  } catch (e) {
  }
  const b = document.querySelector(".theme-control");
  b.innerHTML = icon(theme === "dark" ? "sun" : "moon", 16);
  b.setAttribute("aria-label", theme === "dark" ? "Activer le thème clair" : "Activer le thème sombre");
}
function about() {
  openDialog("Vos idées prennent forme.", '<h3 style="margin-top:0">ZOUVANE — proposition d’expérience</h3><p>Votre équipe IA, dans un seul espace. ZOUVANE se prononce « zou-vane ». Cette proposition réunit sept espaces de travail et quatre personnages originaux : Oru, Vek, Nim et Tav.</p><div class="source-list"><div class="source-entry"><strong>Les parcours à explorer</strong><small>Navigation, thème, filtres, profils, aperçu/code/versions, décisions de démonstration, missions locales et téléchargement de documents.</small></div><div class="source-entry"><strong>Des exemples locaux</strong><small>Messages, missions, budgets, états d’agents et connexions sont illustratifs. Aucun appel à une IA ni à un serveur externe.</small></div><div class="source-entry"><strong>Les personnages</strong><small>Famille Céramique : casting et quatre portraits créés pour cette proposition. Concepts v1 à valider, sans modèle 3D éditable ni avatar vectoriel final. Le nom commercial reste une proposition.</small></div></div><p>Les missions et les imports ajoutés restent en mémoire jusqu’au rechargement. Seule la préférence de thème peut être conservée dans le navigateur.</p><div class="dialog-actions">' + button("Explorer l’espace", "close", "primary") + "</div>");
}
function searchDialog() {
  state.modal = "search";
  openDialog("Retrouver un espace ou une mission", '<label class="search-field" style="max-width:none">' + icon("search", 16) + '<input id="global-search" type="search" placeholder="Rechercher…" aria-label="Recherche globale"></label><div id="search-results">' + searchResults("") + "</div>");
  setTimeout(function() {
    const input = document.getElementById("global-search");
    if (input) input.focus();
  }, 0);
}
function searchResults(query) {
  const q = query.toLowerCase();
  const results = NAV.filter(function(n) {
    return n[1].toLowerCase().includes(q);
  }).map(function(n) {
    return '<button class="search-result" data-nav="' + n[0] + '"><span>' + n[1] + "</span><small>Espace </small></button>";
  });
  missions.filter(function(m) {
    return m.title.toLowerCase().includes(q);
  }).forEach(function(m) {
    results.push('<button class="search-result" data-action="mission" data-id="' + m.id + '"><span>' + escapeHTML(m.title) + "</span><small>Mission</small></button>");
  });
  return results.join("") || '<p class="field-hint" style="padding:20px 0">Aucun résultat dans cette démonstration.</p>';
}
function downloadFile(name, text, type) {
  const blob = new Blob([text], { type: type || "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(function() {
    URL.revokeObjectURL(url);
  }, 2e3);
  toast("Le document local a été préparé pour téléchargement.");
}
async function copyText(text) {
  try {
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(text);
    } else {
      const t = document.createElement("textarea");
      t.value = text;
      document.body.appendChild(t);
      t.select();
      if (!document.execCommand("copy")) throw Error();
      t.remove();
    }
    toast("Texte d’exemple copié.");
  } catch (e) {
    toast("Le navigateur a bloqué la copie. Vous pouvez sélectionner le texte manuellement.");
  }
}
function refocus(selector) {
  const el = document.querySelector(selector);
  if (el) el.focus();
}
function handleAction(action, el) {
  const id = el.dataset.id, value = el.dataset.value;
  if (action === "close") {
    closeDialog();
    return;
  }
  if (action === "navigate") {
    navTo(el.dataset.to);
    return;
  }
  if (action === "theme") {
    applyTheme(state.theme === "light" ? "dark" : "light");
    return;
  }
  if (action === "set-theme") {
    applyTheme(value);
    settingsDialog();
    return;
  }
  if (action === "settings") {
    settingsDialog();
    return;
  }
  if (action === "about") {
    about();
    return;
  }
  if (action === "search") {
    searchDialog();
    return;
  }
  if (action === "more") {
    openDialog("Votre espace de travail", '<div class="mobile-more-list">' + NAV.slice(4).map(function(n) {
      return button(n[1], "navigate", "", n[2], 'data-to="' + n[0] + '"');
    }).join("") + button("Réglages", "settings", "", "settings") + '</div><p class="field-hint" style="margin-top:20px">Prototype interactif · exemples locaux.</p>');
    return;
  }
  if (action === "mission") {
    missionDialog(id);
    return;
  }
  if (action === "new-mission") {
    newMission();
    return;
  }
  if (action === "mission-filter") {
    state.missionFilter = value;
    render();
    refocus('[data-action="mission-filter"][data-value="' + value + '"]');
    return;
  }
  if (action === "approve-mission" || action === "pause-mission" || action === "resume-mission") {
    const m = missions.find(function(x) {
      return x.id === id;
    });
    if (!m) return;
    m.status = action === "approve-mission" ? "done" : action === "pause-mission" ? "pause" : "work";
    m.progress = action === "approve-mission" ? 100 : m.progress;
    m.step = action === "approve-mission" ? "Proposition validée localement" : action === "pause-mission" ? "En pause dans la démonstration" : "Reprise illustrée localement";
    render();
    missionDialog(id);
    toast(action === "approve-mission" ? "Validation enregistrée dans la démonstration." : action === "pause-mission" ? "Mission mise en pause dans l’exemple local." : "Mission reprise dans l’exemple local.");
    return;
  }
  if (action === "mission-chat") {
    const m = missions.find(function(x) {
      return x.id === id;
    });
    state.chatAgent = m.agent;
    state.chatTitle = m.id === "launch" ? "Lancement Atelier S." : m.title;
    state.chatMobile = "chat";
    navTo("conversations");
    return;
  }
  if (action === "creation-filter") {
    state.creationFilter = value;
    render();
    refocus('[data-action="creation-filter"][data-value="' + value + '"]');
    return;
  }
  if (action === "creation") {
    creationDialog(id);
    return;
  }
  if (action === "create-request") {
    state.draft = "J’aimerais créer ";
    state.chatMobile = "chat";
    navTo("conversations");
    setTimeout(function() {
      refocus("#chat-input");
    }, 30);
    return;
  }
  if (action === "thread") {
    state.chatTitle = value;
    state.chatAgent = value.includes("recherche") ? "vek" : value.includes("personnages") ? "nim" : "oru";
    render();
    toast("Conversation d’exemple sélectionnée. Le document de l’atelier reste disponible.");
    return;
  }
  if (action === "chat-mobile") {
    state.chatMobile = value;
    render();
    refocus('[data-action="chat-mobile"][data-value="' + value + '"]');
    return;
  }
  if (action === "show-workshop") {
    state.chatMobile = "workshop";
    state.workshopTab = "preview";
    render();
    refocus("#tab-preview");
    return;
  }
  if (action === "workshop-tab") {
    state.workshopTab = value;
    render();
    refocus("#tab-" + value);
    return;
  }
  if (action === "version") {
    state.version = Number(value);
    state.workshopTab = "preview";
    render();
    refocus("#tab-preview");
    toast("Version " + state.version + " affichée dans l’aperçu local.");
    return;
  }
  if (action === "preview-large") {
    openDialog("Atelier S. — aperçu local", previewSite() + '<div class="dialog-actions">' + button("Exporter le HTML", "export-site", "", "download") + button("Fermer", "close", "primary") + "</div>");
    return;
  }
  if (action === "export-results") {
    downloadFile("resultats-exemple.csv", "periode,resultats\nSemaine 1,24\nSemaine 2,36\nSemaine 3,31\nSemaine 4,48\n", "text/csv;charset=utf-8");
    return;
  }
  if (action === "export-site") {
    downloadFile("atelier-s-exemple-v" + state.version + ".html", codeText(), "text/html;charset=utf-8");
    return;
  }
  if (action === "copy-message") {
    copyText("La proposition est prête. Une promesse lisible, une palette naturelle et un parcours court vers la découverte des objets. Exemple local du prototype ZOUVANE.");
    return;
  }
  if (action === "sources") {
    openDialog("Les sources de cette proposition", '<p>La conversation est un exemple préparé. Son contexte peut être relu ici ; aucun résultat de recherche externe n’est revendiqué.</p><div class="source-list">' + ["brief", "voice", "researchdoc"].map(function(did) {
      const d = documents.find(function(x) {
        return x.id === did;
      });
      return '<button class="source-entry" style="text-align:left" data-action="document" data-id="' + did + '"><strong>' + d.title + "</strong><small>Document local d’exemple · ouvrir</small></button>";
    }).join("") + "</div>");
    return;
  }
  if (action === "document") {
    documentDialog(id);
    return;
  }
  if (action === "export-document") {
    const d = documents.find(function(x) {
      return x.id === id;
    });
    downloadFile("zouvane-document-" + id + ".txt", d.title + "\n\n" + d.body);
    return;
  }
  if (action === "import-document") {
    document.getElementById("knowledge-file").click();
    return;
  }
  if (action === "edit-memory") {
    const d = documents.find(function(x) {
      return x.id === "voice";
    });
    openDialog("Préférences d’équipe", '<form id="memory-form"><label class="field-label" for="memory-text">Votre manière de travailler</label><textarea id="memory-text" class="input textarea" style="min-height:260px">' + escapeHTML(d.body) + '</textarea><p class="field-hint">Le document « Notre manière de parler » sera modifié dans la session locale.</p><div class="dialog-actions"><button type="submit" class="button primary">Enregistrer localement</button></div></form>');
    return;
  }
  if (action === "agent-filter") {
    state.agentFilter = value;
    render();
    refocus('[data-action="agent-filter"][data-value="' + value + '"]');
    return;
  }
  if (action === "agent-view") {
    state.agentCompact = value === "compact";
    render();
    refocus('[data-action="agent-view"][data-value="' + value + '"]');
    return;
  }
  if (action === "agent") {
    agentDialog(id);
    return;
  }
  if (action === "agent-tab") {
    state.agentTab = value;
    agentDialog(state.agentId, true);
    refocus("#agent-tab-" + value);
    return;
  }
  if (action === "avatar-size") {
    state.agentSize = Number(value);
    agentDialog(state.agentId, true);
    refocus('[data-action="avatar-size"][data-value="' + value + '"]');
    return;
  }
  if (action === "save-agent") {
    const a = activeAgent(id);
    a.name = document.getElementById("agent-name").value.trim() || a.name;
    a.role = document.getElementById("agent-role").value.trim() || a.role;
    a.tone = document.getElementById("agent-tone").value.trim() || a.tone;
    render();
    agentDialog(id, true);
    toast("Profil enregistré dans cette session locale.");
    return;
  }
  if (action === "agent-chat") {
    state.chatAgent = id;
    state.chatMobile = "chat";
    navTo("conversations");
    return;
  }
  if (action === "choose-agent") {
    openDialog("Avec qui souhaitez-vous travailler ?", '<div class="source-list">' + agents.map(function(a) {
      return '<button class="mission-row" data-action="agent-chat" data-id="' + a.id + '">' + avatar(a.id) + "<span><h3>" + escapeHTML(a.name) + "</h3><p>" + escapeHTML(a.role) + "</p></span></button>";
    }).join("") + "</div>");
    return;
  }
  if (action === "app-filter") {
    state.appFilter = value;
    render();
    refocus('[data-action="app-filter"][data-value="' + value + '"]');
    return;
  }
  if (action === "application") {
    applicationDialog(id);
    return;
  }
  if (action === "toggle-application") {
    const a = applications.find(function(x) {
      return x.id === id;
    });
    a.enabled = !a.enabled;
    render();
    applicationDialog(id);
    toast("Configuration d’exemple modifiée. Aucun compte connecté.");
    return;
  }
  if (action === "reset") {
    missions = initialMissions.map(function(m) {
      return Object.assign({}, m);
    });
    state.messages = [];
    state.draft = "";
    state.version = 3;
    render();
    closeDialog();
    toast("Missions et messages de démonstration réinitialisés.");
    return;
  }
}
document.addEventListener("click", function(event) {
  const el = event.target.closest("[data-action],[data-nav]");
  if (!el) return;
  if (el.dataset.nav) {
    event.preventDefault();
    navTo(el.dataset.nav);
    return;
  }
  if (el.dataset.action) {
    event.preventDefault();
    handleAction(el.dataset.action, el);
  }
});
dialog.addEventListener("click", function(event) {
  if (event.target === dialog) {
    const r = dialog.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) closeDialog();
  }
});
dialog.addEventListener("close", function() {
  state.modal = null;
});
document.addEventListener("submit", function(event) {
  if (event.target.id === "chat-form") {
    event.preventDefault();
    const input = document.getElementById("chat-input");
    const text = input.value.trim();
    if (!text) {
      input.focus();
      return;
    }
    state.messages.push(text);
    state.draft = "";
    render();
    const ms = document.getElementById("messages");
    ms.scrollTop = ms.scrollHeight;
    refocus("#chat-input");
  }
  if (event.target.id === "mission-form") {
    event.preventDefault();
    const form = new FormData(event.target);
    missions.unshift({ id: "local-" + Date.now(), title: String(form.get("title")).trim(), detail: String(form.get("brief")).trim() || "Mission d’exemple créée dans la session locale.", agent: String(form.get("agent")), status: "pause", progress: 0, step: "À préparer · exemple local", when: "À définir", cost: "0,00 $", result: null, tags: ["Mission locale"] });
    state.missionFilter = "all";
    closeDialog();
    navTo("missions");
    toast("Mission locale créée. Aucun travail IA lancé.");
  }
  if (event.target.id === "memory-form") {
    event.preventDefault();
    documents.find(function(d) {
      return d.id === "voice";
    }).body = document.getElementById("memory-text").value;
    closeDialog();
    toast("Préférences modifiées dans cette session.");
  }
});
let searchTimer;
document.addEventListener("input", function(event) {
  const el = event.target;
  if (el.id === "chat-input") {
    state.draft = el.value;
  }
  if (el.id === "global-search") {
    document.getElementById("search-results").innerHTML = searchResults(el.value);
  }
  if (el.dataset.search) {
    const kind = el.dataset.search;
    const query = el.value;
    const start = el.selectionStart;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(function() {
      if (kind === "missions") state.missionQuery = query;
      else state.knowledgeQuery = query;
      render();
      const input = document.querySelector('[data-search="' + kind + '"]');
      if (input) {
        input.focus();
        try {
          input.setSelectionRange(start, start);
        } catch (e) {
        }
      }
    }, 180);
  }
});
document.addEventListener("change", function(event) {
  const el = event.target;
  if (el.dataset.setting === "dense") {
    state.dense = el.checked;
    document.body.classList.toggle("dense", state.dense);
  }
  if (el.dataset.setting === "motion") {
    state.motion = el.value;
    document.documentElement.dataset.motion = state.motion;
    if (state.modal === "agent") agentDialog(state.agentId, true);
  }
  if (el.id === "knowledge-file" && el.files && el.files[0]) {
    const file = el.files[0];
    if (file.size > 2 * 1024 * 1024) {
      toast("Pour cette démonstration, choisissez un texte de moins de 2 Mo.");
      return;
    }
    const reader = new FileReader();
    reader.onload = function() {
      documents.unshift({ id: "import-" + Date.now(), title: file.name, type: "Import local", meta: "Ajouté dans cette session · non téléversé", body: String(reader.result) });
      render();
      toast("Document ajouté à cette page, sans téléversement.");
    };
    reader.onerror = function() {
      toast("Le navigateur n’a pas pu lire ce fichier local.");
    };
    reader.readAsText(file);
  }
});
document.addEventListener("keydown", function(event) {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    searchDialog();
    return;
  }
  if ((event.metaKey || event.ctrlKey) && event.key === ",") {
    event.preventDefault();
    settingsDialog();
    return;
  }
  if (event.target.getAttribute("role") === "tab" && ["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) {
    event.preventDefault();
    const tabs = Array.from(event.target.parentElement.querySelectorAll('[role="tab"]'));
    const at = tabs.indexOf(event.target);
    const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (at + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
    tabs[next].click();
  }
});
window.addEventListener("hashchange", function() {
  const next = location.hash.slice(1);
  state.route = NAV.some(function(n) {
    return n[0] === next;
  }) ? next : "accueil";
  closeDialog();
  render();
  window.scrollTo(0, 0);
  page.focus({ preventScroll: true });
});
(function init() {
  let initial = "light";
  try {
    initial = localStorage.getItem("zouvane.experience.theme") || initial;
  } catch (e) {
  }
  const themeParam = new URLSearchParams(location.search).get("theme");
  if (themeParam === "dark" || themeParam === "light") initial = themeParam;
  state.route = NAV.some(function(n) {
    return n[0] === location.hash.slice(1);
  }) ? location.hash.slice(1) : "accueil";
  renderIcons();
  applyTheme(initial === "dark" ? "dark" : "light");
  render();
})();
