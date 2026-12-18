# Guide du Workflow Studio

Un workflow est une suite de **blocs** reliés par des flèches : un départ, des étapes de traitement, un rapport. Il se règle dans le Studio, s'exécute à la demande ou automatiquement, et garde l'historique de ses 50 dernières exécutions.

Ce guide ne décrit que ce qui fonctionne aujourd'hui. Les limites sont à la fin.

## 1. Les blocs

| Bloc | À quoi il sert |
|---|---|
| **Départ** | Les données de départ (un test à la main, ou ce que reçoit l'adresse web / l'événement). |
| **Traitement des données** | Prendre un champ, filtrer, trier, regrouper, calculer du texte, des nombres, des dates, mettre en forme. Rien n'est envoyé nulle part. |
| **Appel à un service** | Appeler une adresse web (GET, POST, PUT, PATCH, DELETE) avec une clé enregistrée. |
| **Lecture d'un connecteur** | Lire (jamais écrire) dans un connecteur déjà branché. |
| **Condition** | Deux sorties (vrai / faux) ou plusieurs sorties (Switch) selon des tests. |
| **Rapport** | Le résultat final. |

Limites par workflow : 50 blocs, 20 appels à un service, 5 minutes, 512 Ko de données qui circulent.

## 2. Lire les données d'une étape précédente

Dans un champ, `{{/champ}}` lit un champ de l'étape juste avant. `{{@Nom de l'étape/champ}}` lit n'importe quelle étape déjà exécutée (le nom ne doit pas contenir `/`, `{` ni `}`, et deux étapes ne doivent pas porter le même nom).

Quand l'étape reçoit une **liste**, les chemins se donnent pour **un élément** : `/client`, pas `/0/client`.

L'éditeur d'un bloc de traitement a trois volets : **Entrée** (les champs de l'étape précédente, à cliquer pour les insérer), **Paramètres**, **Sortie** (aperçu en direct, sans rien envoyer). Lance le workflow une fois pour que les champs apparaissent.

## 3. Texte, nombres, dates

Le bloc « Texte, nombres, dates » calcule un champ par ligne : `nom=fonction:/champ:réglage`.

```
maj=upper:/client
ttc=mul:/prix:1.2
rond=round:/prix:2
jour=date:/date:fr
fiche=concat:Client |/nom
```

Texte : `upper`, `lower`, `trim`, `length`, `replace` (`:ancien|nouveau`), `substring` (`:début|fin`), `concat`. Nombre : `toNumber`, `round`, `abs`, `add`, `sub`, `mul`, `div`. Date : `date` (`iso`, `date`, `time`, `fr`, `timestamp`), `addDays`.

Un calcul impossible (texte non numérique, division par zéro, date invalide, champ absent) **arrête le bloc avec un message** : jamais de valeur inventée.

## 4. Conditions

- **Deux sorties** : une série de tests (égal, contient, commence par, dans une liste, vide…) reliés par ET ou OU. Relie la sortie « vrai » et la sortie « faux ».
- **Plusieurs sorties (Switch)** : jusqu'à 10 cas, chacun relié à un bloc, plus « Sinon ». Le premier cas vrai gagne ; si rien ne correspond et qu'il n'y a pas de « Sinon », rien ne suit.

## 5. Appeler un service

- Une **clé** enregistrée (chiffrée, liée à un site) est envoyée seulement à son site, jamais affichée dans l'historique.
  - Pour une authentification **Basic**, mets le préfixe `Basic` et la clé `utilisateur:mot de passe` : elle est encodée pour toi. Un jeton déjà encodé (sans `:`) est envoyé tel quel.
- **Pour chaque élément** (appel à un service) : un appel par élément de la liste reçue, 20 au plus, 100 appels par exécution.
- **En cas d'erreur : continuer** : le bloc suivant reçoit `{ error }` et peut le tester avec une condition. Une écriture dont le résultat est **incertain** arrête toujours le workflow.

## 6. Les écritures et ton approbation

Une écriture (POST, PUT, PATCH, DELETE) lancée **à la main** (« Exécuter maintenant ») part tout de suite. Une écriture d'une exécution **automatique** (planifiée, adresse web, événement) **attend ton approbation** :

1. L'exécution passe en « en attente d'approbation » : rien n'a été envoyé.
2. Tu vois la requête exacte et tu approuves ou tu refuses. Une approbation sans réponse expire au bout de 24 h : rien n'est envoyé.
3. Après approbation, la requête part **une seule fois** et le reste du workflow reprend avec la réponse du service.

Un résultat incertain (délai dépassé, connexion coupée, serveur arrêté pendant l'envoi) n'est **jamais renvoyé** : vérifie dans le service avant de recommencer. Supprimer un workflow annule ses approbations en attente.

## 7. Tester sans appeler : données épinglées

Dans « Réglages du bloc » d'une étape de traitement, **Données épinglées** fixe sa sortie (JSON, 100 Ko au plus), ou reprend la dernière sortie d'un clic. En **« Exécuter maintenant »** uniquement, le bloc n'est pas exécuté : aucun appel, aucune écriture. Les exécutions automatiques **ignorent toujours** l'épinglage. Vide = pas d'épinglage.

Dans le panneau d'exécution, **« Jusqu'où exécuter »** lance un test partiel : le bloc choisi et ceux qui le précèdent s'exécutent (les écritures qui le précèdent partent vraiment, comme dans une exécution manuelle), les suivants sont sautés. Épingle un bloc d'écriture pour ne pas l'envoyer pendant le test.

Dans « Réglages du bloc », **Désactiver ce bloc** le met de côté sans le supprimer : il ne s'exécute jamais (ni à la main, ni en automatique), n'envoie rien, et les données reçues passent telles quelles au bloc suivant. Une **note** de 500 caractères au plus peut expliquer le rôle du bloc.

## 8. Démarrer automatiquement

Dans le panneau « Routine » du Studio, choisis un agent et un départ : **à heure fixe** (toutes les 15 minutes, toutes les heures, chaque jour, ou une expression cron, avec fuseau), **adresse web** (webhook), ou **événement** (par exemple « une routine échoue »). La routine est créée **en pause** : tu l'actives toi-même. Un workflow qui doit réagir à un échec se déclenche sur l'événement « une routine échoue ».

## 9. Limites connues

- L'adresse web accepte un POST JSON ; sa signature et ses limites se règlent dans la page de l'agent (routine). Les sous-workflows sont limités : « Réutiliser un autre workflow ici » (dans un bloc de traitement) exécute un de tes workflows qui ne contient que du traitement de données, sans appel à un service, sans écriture et sans autre sous-workflow ; il apparaît aussi dans son propre historique. Pas d'autres sous-workflows, pas de bloc « attendre », pas d'OAuth2 (jeton, en-tête personnalisé, Basic et clé en paramètre d'adresse sont possibles).
- « Pour chaque élément » ne s'applique qu'à l'appel de service.
- Pas de port « erreur » dessiné sur un bloc : utilise « continuer malgré l'erreur » puis une condition.
- Les blocs « agent » et « validation humaine » ne s'exécutent pas ici : ils passent par un chantier.
- L'historique ne garde qu'un aperçu (environ 4 Ko) de chaque sortie ; l'aperçu en direct de l'éditeur ne remplace pas une exécution.
- Si tu modifies un workflow pendant qu'une approbation attend, la suite reprend avec la version qui était en cours quand l'écriture a été tenue.
- Tout ceci a été vérifié avec des services simulés, jamais avec de vrais services.
