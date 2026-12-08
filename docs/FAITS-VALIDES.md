# Faits validés et contrôle des allégations

Tes bots écrivent des posts, des fiches produits, des pages, des pubs, des scripts vidéo. Ils ne doivent y affirmer
que ce que tu as **validé toi-même** : une certification, un chiffre, un nom de client, une distinction, une garantie,
un « n°1 »… Sklubot garde pour cela une base de **faits validés** par compte et **contrôle les allégations** du contenu
marketing de tes bots.

Où : **Réglages → Pages → Faits validés** (juste sous la charte de marque).

## La base de faits

Chaque fait a un texte (une phrase, telle qu'elle peut être écrite), un type, une **preuve** (n° de certificat,
document, lien) et un état :

| État | Qui | Effet |
|---|---|---|
| **Proposé** | un bot (outil `fact_propose`) | attend ta décision ; n'appuie **aucune** allégation |
| **Validé** | **toi seul** (date et compte gardés) | les bots peuvent l'affirmer ; il appuie les allégations qui lui correspondent |
| **Retiré** | toi | n'est plus vrai : reste dans la liste, n'appuie plus rien ; « Revalider » le remet |

Un fait que tu écris toi-même est validé tout de suite. Un bot ne peut **que proposer** : une ligne apparaît dans le
chat (« Rédac propose un fait à valider… ») avec un bouton qui ouvre la liste. Types : certification, chiffre,
client / référence, distinction, garantie, classement, origine, environnement, ancienneté, autre.

Les faits validés sont donnés à chaque bot dans ses consignes (les 40 plus récents ; tous servent au contrôle), avec
la règle : n'affirmer que ce que ces faits appuient, sinon réécrire sans, ou proposer le fait. Un compte sans charte
de marque et sans fait ne reçoit rien de plus dans ses consignes.

## Le contrôle des allégations

Il est fait **par du code, sans modèle** : il marche hors ligne, donne le même résultat à chaque fois et est testé.

1. **Relevé** : les phrases du contenu sont lues (le HTML est réduit à son texte visible, le code est ignoré) et les
   allégations commerciales sont repérées — pourcentages, notes (« 4,8/5 »), nombres de clients ou de ventes,
   « 3 fois plus », certifications et labels (ISO, FSC, bio, CE en capitales…), « ils nous font confiance »,
   « utilisé par », prix et récompenses, garanties, « satisfait ou remboursé », « n°1 », « le meilleur », « leader »,
   « fabriqué en », « recyclable », « depuis 1998 ». Français et anglais d'abord, avec les mots courants des autres
   langues de l'appli. L'allégation retenue est le morceau de phrase autour du mot repéré.
2. **Comparaison** : une allégation est appuyée par un fait validé qui contient **tous ses repères** (ses nombres,
   ses sigles, les noms propres comme un client ou une ville — jamais le nom de ta marque), parle d'un **type
   compatible** et partage assez de ses mots. Exemple : « Plus de 10 000 clients satisfaits » est appuyée par
   « Plus de 10 000 clients depuis 2019 » ; « 98 % de satisfaction » ne l'est pas par « 98 % des colis livrés en 48 h ».
3. **Seulement pour du marketing** : un contenu est contrôlé s'il ressemble à du marketing (appel à l'action,
   « notre produit », hashtags, offre, « fiche produit », nom de ta marque…). Un « 98 % » dans une réponse ordinaire
   n'est pas signalé.

Ce qui est contrôlé, par défaut :

- ce que produisent les outils de contenu : pages (`page_publish`, `page_edit`), artefacts, textes enregistrés
  (`.md`, `.txt`, `.html`), documents en direct, e-mails du bot, plans et montages du studio vidéo, et les outils
  d'applications qui publient (posts, fiches produits, campagnes…) ;
- la réponse du bot elle-même (un post ou un slogan écrit dans le chat) ;
- dans un **chantier**, le contrôle `claims_supported` sur un fichier ou un dossier livré : le planificateur l'ajoute
  aux tâches qui écrivent des textes marketing, et la tâche échoue tant qu'une allégation n'est pas appuyée.

Une allégation sans fait validé est **signalée, jamais supprimée** :

- le bot reçoit une note dans le résultat de son outil : réécrire sans elle, ou la proposer avec `fact_propose`
  (avec sa preuve) et dire qu'elle attend ta validation ;
- une carte **« Allégations à vérifier »** apparaît dans le chat : pour chaque allégation, « Valider comme fait »
  (tu peux corriger le texte et noter la preuve), ou « Ignorer » la carte. Chaque allégation n'est signalée qu'une
  fois par tour.

Le bot peut aussi vérifier un texte avant de le livrer avec `claims_check`. Avec `deep: true`, un **petit modèle**
du compte (celui des passes annexes, voir `server/src/agent/sidemodel.ts`) cherche en plus les allégations implicites
(« apaise les peaux sensibles ») ; seules les phrases présentes mot pour mot dans le texte sont gardées, puis comparées
par le code. Sans petit modèle disponible, seul le relevé par motifs est utilisé. Aucun service payant n'est ajouté.

« Tester un texte » (en bas de la section) montre ce que le contrôle trouve dans un texte collé. L'interrupteur
« Contrôler les allégations » coupe le contrôle et la consigne pour tout le compte.

## Limites

- Le relevé est fait de motifs : il peut manquer une allégation tournée autrement, ou en signaler une qui n'en est
  pas une. D'où la carte (tu décides) et l'option `deep`.
- Une base par compte : la charte de marque est unique par compte, il n'y a pas encore de faits par marque.
- `page_edit` et `artifact_update` ne contrôlent que le texte modifié, pas toute la page.
- Une page publiée reste en ligne pendant que le bot la corrige : le contrôle signale, il ne bloque pas la publication.
- L'appli mobile n'a pas d'écran de réglages de marque : la liste se gère sur le web ; la carte n'y est pas affichée.

## Code et tests

- `server/src/claimcheck.ts` — relevé, comparaison, détection du marketing, passe optionnelle par modèle.
- `server/src/facts.ts`, `server/src/facttypes.ts` — la base (migration 33, `validated_facts` et `fact_settings`),
  la consigne des bots.
- `server/src/agent/facttools.ts` — `fact_propose`, `claims_check`, le contrôle après un outil et après une réponse.
- `server/src/factsroutes.ts` — routes du propriétaire (`/api/facts…`, la carte).
- `server/src/chantierchecks.ts` — le contrôle de chantier `claims_supported`.
- `web/src/components/ValidatedFacts.tsx` — la section des réglages et la carte.
- Tests : `server/test/validated-facts.test.ts` (données fictives uniquement).
