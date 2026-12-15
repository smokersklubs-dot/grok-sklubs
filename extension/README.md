# Sklubot — extension navigateur (« Demander au bot »)

Parle à ton bot Sklubot depuis n'importe quelle page de ton navigateur, avec — si tu veux — la capture
de l'onglet courant jointe au message. C'est l'équivalent, côté navigateur de l'utilisateur, de ce que
les autres produits appellent « ask about the screen » : ton bot reçoit le message **et** la capture,
dans sa bibliothèque, comme une pièce jointe de la discussion.

## Installer (30 secondes)

1. Dans Sklubot, ouvre le bot concerné → Réglages → **Accès API** → crée une clé avec les permissions
   **read** et **write**, puis copie-la.
2. Chrome/Edge/Brave : `chrome://extensions` → active **Mode développeur** → **Charger l'extension non
   compressée** → choisis ce dossier `extension/`.
3. Ouvre le panneau (icône Sklubot dans la barre d'outils, ou panneau latéral), indique l'adresse de ton
   serveur (`https://ton-sklubot.exemple`), colle la clé, « Enregistrer ce profil ».

La clé reste dans le stockage local de l'extension sur ton ordinateur ; elle ne sert qu'à appeler
l'API Bot de ton serveur (`/api/v1`), avec les mêmes permissions et les mêmes garde-fous que tout
programme externe (voir `docs/API-BOT.md`). Révoke la clé dans Sklubot si elle a fuité.

## Au quotidien

- **Bouton de la barre d'outils** : ouvre le panneau ; écris, coche « Joindre la capture de l'onglet »
  si besoin, envoie. La réponse du bot s'affiche dans le panneau.
- **Raccourci** `Ctrl+Shift+S` (⌘⇧S sur Mac) : capture l'onglet visible et ouvre le panneau, capture
  déjà jointe — il ne reste qu'à écrire ta question.
- **Texte sélectionné** : sélectionne du texte dans la page, puis « Joindre le texte sélectionné » dans le
  panneau — il part en pièce jointe texte avec ton message (20 000 caractères au plus).
- **Plusieurs bots** : chaque profil = un bot (adresse + sa clé). Le sélecteur « Profil du bot » bascule
  de l'un à l'autre ; chaque bot ne voit que ses propres messages et captures.

## Limites connues (v1)

- La capture est celle de l'onglet **visible** (format PNG, onglet actif uniquement) ; les pages
  internes du navigateur (`chrome://…`) refusent la capture — l'extension le dit.
- Pas de lecture du DOM de la page : seuls le message tapé, la capture et le texte que tu sélectionnes
  toi-même partent (rien n'est aspiré en arrière-plan).
- Les profils sont ceux de l'extension (une clé par bot) ; les profils Chrome, eux, restent les tiens —
  rien n'est créé ni modifié dans ton navigateur au-delà de l'extension elle-même.
- Le bot répond comme pour un message venu de l'API : prudent (contenu extérieur), jamais à ta place
  pour les actions irréversibles — ses demandes d'accord t'attendent dans Sklubot.
