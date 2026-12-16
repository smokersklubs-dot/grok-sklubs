# ART-13 — Synchronisation en direct des données partagées (partie temps réel)

Ce lot couvre **uniquement la partie temps réel** d'ART-13. Quand les données **partagées** d'une mini-application
changent, toutes les personnes qui ont cette application ouverte sont prévenues tout de suite. Cela concerne le
propriétaire et les invités qui y ont encore accès. L'application peut alors relire les données.
Rien n'est écrasé en silence : les révisions protègent toujours chaque écriture.

Ce lot s'appuie sur ART-10 (branche `claude/art10-records`, PR #277, pas encore fusionnée).

## Ce qui existe

### Pour la mini-application

```js
const stop = window.sklubot.onChange(({ scope, collection }) => {
  // scope : 'shared' ou 'personal' ; collection : présente pour un enregistrement (ART-10)
  // Proposer ou lancer une relecture : load(scope) ou records(collection, scope).list()
});
stop(); // ne plus être prévenu
```

- L'avis dit **seulement ce qui a changé** (portée, collection). Il ne contient **jamais les données**.
- La relecture passe par `load()` ou `records().list()`. Comme avant, elle est présentée à la personne pour approbation.
  Ce lot n'ajoute aucune lecture automatique.
- La personne qui a fait le changement est aussi prévenue, sur cet onglet et sur ses autres onglets ou appareils.
  L'application peut ignorer cet avis si elle vient elle-même d'écrire.

### Qui est prévenu

| Changement | Personnes prévenues |
|---|---|
| Valeur partagée (`PUT /api/pages/:token/data/shared`) | Le propriétaire et les invités qui ont accès **au moment du changement** |
| Enregistrement partagé : création, modification, suppression, lot (`_batch`), import (`_import`) | Idem, avec un avis par collection touchée (au-delà de 20 collections : un seul avis général) |
| Valeur ou enregistrement **personnel** | La même personne seulement (ses autres onglets et appareils) |
| Écriture refusée (révision périmée, quota, droits) ou import qui n'ajoute rien | Personne |

Un invité dont l'accès a été retiré n'est plus prévenu. La liste est relue dans `artifact_grants` à chaque changement.
Une personne sans accès n'est jamais prévenue.

### Comment cela passe (aucun nouveau moteur)

1. **Serveur** : `server/src/artifacts/live-sync.ts`. Après la **validation** de la transaction SQLite, jamais pendant,
   les routes d'écriture de `server/src/artifactdata.ts` envoient l'événement
   `{ type: "artifactData", token, scope, collection?, revision? }`. L'envoi passe par le **bus d'événements existant**
   (`bus.ts`, `emit`), livré par le flux existant `GET /api/events`. Il n'y a pas de websocket, pas de nouvelle route,
   ni de nouvelle dépendance. Le type est ajouté à `ServerEvent` (`server/src/shared.ts`).
2. **Web** : `web/src/events.ts` remet l'événement à `web/src/lib/artifactLive.ts`, qui le vérifie (portée, nom de
   collection) et le transmet aux aperçus ouverts.
3. **Aperçu** : `web/src/components/ArtifactFrame.tsx` vérifie que l'avis concerne **cette** application et le compte
   connecté. Il envoie ensuite à l'application, par le `MessagePort` existant, le message minimal
   `{ type: "change", scope, collection? }`. Ce message va **vers** l'application. `parseCall` ne traite toujours que
   les demandes **venant** de l'application, et un tel message n'est jamais accepté comme une demande.
4. **SDK** : `server/src/artifacts/sdk.ts` ajoute `window.sklubot.onChange(callback)`. Un message qui porte un `id`
   (une réponse) n'est jamais pris pour un avis. Une portée inconnue est ignorée et un nom de collection invalide est
   écarté. L'objet remis à l'application est figé et ne contient que `scope` et `collection`.
   Les consignes données au modèle (`artifactGuidance`) mentionnent `onChange`.

## Tests exécutés (hors ligne, données fictives)

| Test | Résultat |
|---|---|
| `server/test/artifact-live-sync.test.ts` (nouveau, vraies routes, vrai SQLite, vrai bus) : un changement partagé (valeur, création, modification, lot, import, suppression) prévient le propriétaire et l'invité actuel. Ni un inconnu ni un invité retiré ne sont prévenus. L'avis ne contient pas les données et n'a que les champs `type, token, scope, collection, revision`. Une écriture refusée ou un import vide ne préviennent personne. Un changement personnel ne prévient que la même personne. Après le retrait de l'accès d'un invité, celui-ci n'est plus prévenu. | ✅ 1/1 |
| `server/test/artifact-live-sync-browser.test.ts` (nouveau, Chromium) : vrai `ArtifactFrame`, iframe isolée par CSP sandbox, vrai `MessageChannel`, vrai SDK. L'avis d'une autre application n'est pas transmis. L'application reçoit `{scope, collection}` sans les données. La relecture qu'elle déclenche n'envoie aucune requête avant l'approbation, puis lit `GET /api/pages/test/data/shared?version=3`. | ✅ 1/1 |
| `web/scripts/artifact-bridge.test.mjs` (2 nouveaux tests) : filtrage de l'événement, avis sans données, avis jamais accepté comme demande. `onChange` du vrai SDK est exécuté dans un contexte isolé avec un vrai `MessageChannel` : désinscription, objets figés, messages invalides ignorés. | ✅ 7/7 |
| `server/test/isolation.test.ts`, `languages.test.ts`, `test-data-guard.test.ts` et tous les tests serveur Artifacts (`ls server/test \| grep -i artifact`) | ✅ 105/105 |
| `npm run typecheck`, `npm run check:i18n`, `npm run check:size` | ✅ |

Aucune route n'a été ajoutée. `isolation.test.ts` n'a donc pas été modifié. Aucun nouveau texte d'erreur n'est à traduire.

## Limites (à lire)

- **Ce qui n'a pas été testé** : rien n'a été validé sur un vrai serveur déployé, sur plusieurs appareils réels ni sur
  téléphone. Le test navigateur simule le flux d'événements côté parent. Le test serveur, lui, utilise le vrai bus.
- **Pas d'édition simultanée fusionnée** : il n'y a pas de fusion automatique ni de curseurs partagés. Deux personnes
  qui modifient le même enregistrement : la seconde reçoit un conflit (409) et doit relire. C'est voulu : rien n'est
  écrasé en silence.
- **Avis perdu pendant une coupure** : un avis envoyé pendant une coupure réseau n'est pas rejoué. À la reconnexion,
  l'application web resynchronise son propre état, mais la mini-application ouverte n'est pas prévenue. Elle peut
  relire quand on le lui demande.
- **Approbation à chaque relecture** : la règle de sécurité actuelle est conservée. Une relecture automatique sans
  approbation serait une décision séparée.
- **NON FAIT dans ce lot** :
  - le **mode hors ligne** (écritures en attente, file locale, reprise) ;
  - l'**IA native et le MCP sur mobile** (mini-applications avec modèle ou connecteurs dans l'application mobile) ;
  - l'application mobile ne traite pas encore cet événement : elle l'ignore sans erreur.
