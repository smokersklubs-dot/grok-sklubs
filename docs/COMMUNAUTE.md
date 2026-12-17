# Communauté : la place de marché du serveur

La **Communauté** est le troisième onglet du **Catalogue** (bouton **+** de la barre latérale → « Catalogue de bots et
compétences » → « Communauté »). On y trouve ce que les comptes d'un même serveur Sklubot ont **choisi** de partager :
des **compétences** et des **applications** (Artifacts). Chacun peut en installer une **copie privée** dans l'un de
ses bots.

![Bob lit une compétence partagée avant de l'installer](screenshots/communaute/installer-1280.png)

## Partager

« Partager une compétence ou une application » : on choisit quoi partager, un titre, une description courte et,
si on veut, un nom affiché (sinon « Un membre de ce serveur »). Le bouton **Publier** reste grisé tant que la case
« Je partage ceci avec tous les comptes de ce serveur » n'est pas cochée.

- **Ce qui part** : seulement le texte d'une compétence, ou le code d'une application et ses fichiers locaux.
  Jamais ses données (valeurs, enregistrements), ses commentaires, ses rôles, sa mémoire ou son historique.
- **Une photo figée** : modifier la source ensuite ne change pas ce qui est partagé. Publier à nouveau la même
  source crée la version suivante.
- **Contrôle de sécurité** (le même que pour les compétences, `skillscan.ts`), sans « accepter quand même » : un
  danger, une clé ou un secret écrit dans le texte, une forme de clé connue, ou une valeur du coffre de l'auteur
  font refuser la publication. Une compétence en brouillon (non activée) ne peut pas être partagée.
- **Limites** : 20 éléments partagés par compte, 2 Mo par élément, 10 publications par heure.
- **Retirer** : l'auteur peut retirer son élément à tout moment. Les copies déjà installées chez les autres restent.

## Installer

« Voir le contenu » montre **tout** ce qui serait installé, avec le résultat du contrôle de sécurité. « Installer
une copie » met la copie dans le bot choisi :

- une **compétence** arrive **en brouillon** : on la relit, puis on l'active dans les réglages du bot ;
- une **application** arrive comme une nouvelle application **privée**, sans aucune donnée (même moteur de copie
  que « Copie privée », `artifactdata.ts` `copyIntoBot`).

Le contrôle de sécurité est refait à l'installation. On ne peut installer que dans ses propres bots.

## Signaler et modérer

- **Signaler** : un signalement par compte. Après **3 signalements** de comptes différents, l'élément est masqué
  pour tout le monde sauf son auteur et le responsable du serveur.
- **Le responsable du serveur** (le premier compte créé, ou un compte au rôle « operator ») voit aussi les éléments
  masqués et le nombre de signalements, et peut **Masquer**, **Remettre** ou **Supprimer**. Pour tout autre compte,
  ces actions n'existent pas (réponse 404).
- `COMMUNITY=off` dans l'environnement du serveur coupe toute la Communauté.

![L'auteur voit que son élément a été masqué (largeur téléphone)](screenshots/communaute/masque-390.png)

## Vie privée

- Seuls les comptes **connectés** au même serveur voient la Communauté. Rien n'est sur une page publique.
- Les autres comptes ne voient jamais l'e-mail, l'identifiant du compte, ni l'identifiant de la source de l'auteur.
- Aucun outil d'agent ne lit la Communauté ; rien n'en va dans la mémoire, les index de recherche, Deep Scanner ou la
  mémoire collective.
- Supprimer un compte supprime ce qu'il a partagé.
- Un nom ou une adresse écrits **dans** le texte ou le code ne peuvent pas être détectés automatiquement : c'est pour
  cela que l'aperçu et la case de consentement sont obligatoires. Sur un serveur hébergé pour d'autres, le
  responsable du serveur répond de ce qui y est publié.

## Pas encore fait

- **Greffons** : pas dans la Communauté pour l'instant. Installer un greffon lance un programme venu d'ailleurs ; s'il
  arrive plus tard, ce sera par le chemin actuel (`plugins.propose`), toujours « À relire » avant de tourner.
- **Mises à jour** : une copie installée ne suit pas les nouvelles versions publiées.
- **Messages d'erreur du serveur** : en français et en anglais ; les autres langues affichent l'anglais.
- **Entre serveurs** : la Communauté est propre à chaque serveur ; il n'y a pas de place de marché commune à tous
  les serveurs Sklubot.

## Où est le code

| Partie | Fichiers |
|---|---|
| Serveur | `server/src/community.ts` (règles, contrôle, tables `community_items` et `community_reports`), `server/src/communityroutes.ts`, `server/src/clientshared/community.ts` |
| Copie d'application | `server/src/artifactdata.ts` (`pageSource`, `copyIntoBot`, partagés avec « Copie privée ») |
| Interface | `web/src/components/CatalogueCommunity.tsx`, `web/src/components/Catalogue.tsx` (onglet), `web/src/lib/community.ts` |
| Tests | `server/test/community-marketplace.test.ts` (vraies routes, comptes fictifs), `web/scripts/community.test.mjs` |
