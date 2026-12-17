# Catalogue de bots et compétences

Le **catalogue** propose des bots et des compétences **prêts à l'emploi**, pensés pour une petite entreprise ou un
créateur : répondre aux clients, suivre les ventes, monter un devis, relancer une facture, tenir les réseaux sociaux…
Tout est **inclus** : aucun prix, aucune formule, rien de verrouillé.

On l'ouvre depuis le bouton **+** de la barre latérale (« Catalogue de bots et compétences »), la palette de commandes,
ou **Réglages → Compétences** (« Bots et compétences prêts à l'emploi »). L'ordre de la barre latérale ne change pas.

## Ce qu'on y trouve

- **Bots** (12) : pour chacun, son rôle, une phrase qui dit ce qu'il fait, le personnage proposé (forme, couleur,
  visage), son caractère et ses consignes, ses routines de départ, ses compétences et les applis à connecter.
- **Compétences** (12) : les compétences de la bibliothèque marquées « de départ », avec les applis avec lesquelles
  elles marchent (« Marche avec : Gmail »).
- Un champ de **recherche** et des **filtres par catégorie** (Boutique, Marketing, Ventes, Administratif, Finances,
  Service client, Perso, Recherche pour les bots ; les thèmes de la bibliothèque pour les compétences).

## Un clic pour installer

« Ajouter à mon équipe » crée le bot par le même chemin sûr qu'un modèle d'équipe (`docs/MODELES-EQUIPE.md`) :

- le bot commence **prudent** (il demande avant d'agir), avec le modèle par défaut du compte ;
- ses propres compétences arrivent **en brouillon**, ses **routines en pause** ;
- les compétences de la bibliothèque qui vont avec lui sont **ajoutées** (actives) ;
- ses applis sont seulement **nommées** : aucune clé ni connexion n'est copiée.

L'écran suivant dit ce qui a été fait et **ce qu'il reste à connecter**, avec des boutons pour brancher les applis,
voir ses routines ou lui parler. Ajouter deux fois le même bot en crée un second avec un autre nom. Une compétence
s'ajoute comme dans la bibliothèque : à tous les bots ou à un seul, sans doublon.

Exemple : **Victor** (« Suivi des ventes ») tient la carte « Ventes du jour » du tableau de bord
(`docs/TABLEAU-DE-BORD.md`) grâce à sa routine du soir, et montre l'évolution avec un graphique dans le chat
(`docs/GRAPHIQUES.md`).

## Communauté

Le troisième onglet, **Communauté**, montre ce que les comptes de ce serveur ont choisi de partager (compétences et
applications), à installer en copie privée. Voir [COMMUNAUTE.md](COMMUNAUTE.md).

## Ajouter un bot au catalogue

1. Écrire un fichier `server/catalogue/bots/<id>.md` au format des modèles d'équipe (`format: sklubot-equipe`), avec
   **un seul** bot, une catégorie, un rôle, un caractère, des consignes et au moins une routine.
2. L'ajouter à `server/catalogue/catalogue.json`, avec les compétences de la bibliothèque qui vont avec lui.
3. Lancer `server/test/bot-catalogue.test.ts` : un fichier qui ne se lit pas, ou qui cite une compétence absente de la
   bibliothèque, est écarté (et le test échoue).

Une compétence de départ est une compétence de la bibliothèque (`server/skills-library/`, `docs/COMPETENCES.md`) avec
`"starter": true` et, si besoin, `"needs": ["Gmail"]` dans `catalog.json`.

## Où est le code

- Serveur : `server/src/botcatalogue.ts` (lecture, liste, installation, table `catalogue_installs`, routes
  `GET /api/catalogue` et `POST /api/catalogue/bots/:id/install`), `server/src/cataloguetypes.ts` (types partagés),
  `server/src/teamfile.ts` (`previewTeamFile` accepte un fichier du catalogue), `server/src/skillslibrary.ts`
  (`starter`, `needs`).
- Web : `web/src/components/Catalogue.tsx` (+ `.css`) ; entrées dans `Sidebar.tsx`, `CommandPalette.tsx` et
  `SkillsLibrary.tsx`.
- Tests : `server/test/bot-catalogue.test.ts`, `web/scripts/catalogue.test.mjs` ; galerie : `?dev=gallery&section=catalogue`.
