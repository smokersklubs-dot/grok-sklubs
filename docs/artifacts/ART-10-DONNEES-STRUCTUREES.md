# ART-10 — Une vraie base de données par application

Jusqu'ici, une mini-application enregistrait **une seule valeur JSON** par portée. La limite était de 64 Kio par valeur et de 8 Mio par compte. ART-10 ajoute des **collections d'enregistrements** (clients, devis, factures…) pour les applications plus volumineuses. La valeur unique existante est conservée sans changement.

## Pour la mini-application

```js
const devis = window.sklubot.records('quotes', 'personal'); // ou 'shared'
const created = await devis.create({ client: 'Client Alpha', total: 291 }, 'q1');   // { id, revision }
await devis.list({ q: 'alpha', where: { client: 'Client Alpha' }, limit: 100, offset: 0 }); // { records, total, hasMore }
await devis.get('q1');                                              // { id, revision, value, createdAt, updatedAt }
const updated = await devis.update('q1', { client: 'Client Alpha', total: 300 }, created.revision);
await devis.remove('q1', updated.revision);
```

- **Approbation** : comme pour `load` et `save`, chaque demande est présentée à la personne avant d'être exécutée. Une lecture est aussi relue avant d'être transmise à l'application.
- **Conflits** : une révision périmée est refusée (409). Rien n'est écrasé en silence. La révision est un jeton de concurrence opaque : toujours réutiliser celle renvoyée par la création, la lecture ou la modification, ne pas supposer qu'une création commence à 1. Après une suppression, un plancher monotone par application, personne et portée empêche une ancienne révision de correspondre à un nouvel enregistrement, y compris après restauration. Ce plancher ne conserve ni les identifiants ni les valeurs effacés ; il disparaît avec la page ou le compte. Les anciennes suppressions antérieures à ce correctif ne peuvent pas être reconstituées. Hors ligne, une création en attente et ses retouches utilisent des révisions provisoires, traduites uniquement après réception d'une réponse confirmant l'identifiant et la révision réelle. Aucun jeton provisoire n'est envoyé au serveur.
- **Personnes invitées** : pour une personne invitée, `personal` désigne ses propres enregistrements. En lecture seule, `shared` ne s'écrit pas.

## Côté serveur (`server/src/artifactdata.ts`, `server/src/artifacts/data-store.ts`)

| Route (préfixe `/api/pages/:token/records/{personal|shared}`) | Rôle |
|---|---|
| `GET` | Liste des collections et de leur taille |
| `GET /:collection?q=&where.champ=&order=&dir=&limit=&offset=` | Recherche texte, filtres d'égalité sur les champs, tri, pagination (500 au plus par page) |
| `GET /:collection/:id` | Lire un enregistrement |
| `POST /:collection` | Créer (un identifiant existant n'est jamais écrasé) |
| `PUT /:collection/:id` | Modifier à la révision lue |
| `DELETE /:collection/:id?revision=` | Supprimer à la révision lue |
| `POST /_batch` | 1 à 50 changements appliqués tous ou aucun, dans une transaction SQLite |
| `GET /_export` | Sauvegarde JSON (`sklubot-records-1`) |
| `POST /_import` | Restauration : ajoute seulement ce qui manque (jamais de remplacement), tout ou rien |

- **Stockage** : table additive `artifact_records`, créée de façon idempotente au démarrage, comme les autres tables Artifacts. Elle utilise les mêmes cascades que `artifact_values` : suppression d'une page, d'un compte ou d'un accès d'invité.
- **Limites** : 64 Kio par enregistrement, 50 000 enregistrements par application, portée et personne, 64 Mio par compte. La valeur unique garde ses propres 8 Mio.
- **Contrôles hérités des valeurs** : aucun champ nommé `password`, `token`, `apiKey`… ; aucun texte qui ressemble à un secret ; limite de débit des écritures ; version de l'aperçu vérifiée.
- **Retour arrière** : sans effet sur les données existantes. Une ancienne version du serveur ignore simplement la nouvelle table.

## Sauvegarder et restaurer depuis l'interface

Dans le panneau **Partage et données** d'une création (propriétaire seulement), deux boutons :

- **Sauvegarder les données** télécharge un fichier JSON (`sklubot-app-backup-1`). Il contient la valeur simple et les enregistrements des deux espaces, « Mes données » et « Données partagées ». Le fichier est créé à partir des routes existantes (`/data/…` et `/records/…/_export`).
- **Restaurer des données** demande un fichier, vérifie qu'il s'agit bien d'une sauvegarde Sklubot de 4 Mo au plus, puis affiche une confirmation dans le panneau. La restauration **ne remplace rien** : un enregistrement déjà présent est gardé tel quel (route `_import`), et une valeur n'est remise que si l'application n'en a plus. Un message indique le nombre d'entrées ajoutées et gardées.

Code : `web/src/lib/appBackup.ts`, `web/src/components/AppDataBackup.tsx`.

## Tests exécutés

| Test | Résultat |
|---|---|
| `server/test/artifact-records.test.ts` : création, lecture, modification et suppression avec révisions | ✅ |
| Même test : recherche, filtres, tri, pagination sur 1 200 enregistrements, liste des collections | ✅ |
| Même test : lot tout ou rien | ✅ |
| Même test : quotas, refus des secrets, noms invalides | ✅ |
| Même test : export et import | ✅ |
| Même test : isolation entre comptes ; lecteur en lecture seule sur `shared`, éditeur en écriture ; enregistrements personnels d'un invité supprimés à la révocation | ✅ |
| `server/test/isolation.test.ts` et `isolation-hosted.test.ts` (42) : les nouvelles routes sont couvertes (inconnu 403/404, sans session 401, e-mail non confirmé 403) | ✅ |
| Tests serveur Artifacts, créations et pages (151) et tests web Atelier et Artifacts (33) | ✅ |
| `web/scripts/artifact-bridge.test.mjs` : demandes bornées, adresses construites sans injection | ✅ |
| Chromium sur un vrai serveur, données fictives : l'application crée 2 devis après approbation, les liste et les retrouve après redémarrage du serveur (prix 318,50 €) | ✅ |
| `server/test/artifact-data-backup.test.ts` : sauvegarde des deux espaces, perte puis restauration, rien d'écrasé, deuxième restauration sans effet, fichier invalide refusé, autre compte refusé (404). Vérifié en forçant l'écrasement : le test échoue | ✅ |
| Chromium sur un vrai serveur (1280 et 390 px), données fictives : clic sur « Sauvegarder les données », fichier téléchargé, un devis supprimé et un autre modifié, « Restaurer des données » : le devis supprimé revient, le devis modifié garde sa nouvelle valeur ; un fichier qui n'est pas une sauvegarde est refusé | ✅ |

## Limites

- **Recherche texte** : sans accents ni casse, mais seulement sur les lettres ASCII (fonction `lower()` de SQLite).
- **Approbation à chaque demande** : une approbation par demande reste la règle de sécurité actuelle. Une autorisation « faire confiance à cette application » serait une décision à prendre à part.
