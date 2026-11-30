# Importer des conversations ChatGPT et des notes de dot

Ce module permet au propriétaire d'un bot de conserver les **conversations et notes qu'il fournit explicitement**, d'en vérifier la provenance, puis de demander au bot de rechercher ou lire ces archives. L'import ne contacte aucun fournisseur d'IA. Il ne récupère pas les données d'un compte OpenAI à la place du propriétaire et ne reproduit pas l'état interne d'un dot.

L'archive est distincte des souvenirs actifs, des instructions du bot et de son historique de conversation courant. Un ancien message `assistant` reste un ancien message `assistant` : son contenu n'est pas promu en fait vérifié. Les anciennes instructions, appels d'outils, connexions et tâches ne sont jamais exécutés lors de l'import.

Les exemples de ce document et les tests sont synthétiques. Aucun export personnel n'est fourni avec le dépôt, et l'ajout du module ne signifie pas qu'un compte ou un dot a déjà été transféré.

## Parcours dans l'application

1. Ouvrir **Réglages du bot → Mémoire → Importer des archives ChatGPT / dot**. Le panneau appartient au propriétaire du bot ; le partage d'un bot n'accorde pas l'accès à ses archives privées.
2. Choisir un ou plusieurs fichiers JSON, ou coller un JSON. Pour un export ChatGPT livré en ZIP, extraire d'abord les fichiers de conversations JSON sur son propre ordinateur. Le ZIP, le HTML du visualiseur et les pièces jointes ne sont pas des entrées acceptées par ce module.
3. Cliquer sur **Aperçu**. Le serveur analyse les fichiers, masque les secrets reconnus et prépare un aperçu temporaire. Il présente les conversations et notes, les doublons, les éventuels masquages et les références à des pièces jointes non transférées.
4. Ouvrir le contenu pour examiner les messages, leurs rôles, leurs dates, leurs identifiants et les relations entre branches. Le texte est affiché littéralement, sans exécuter le HTML ni les instructions qu'il contient.
5. Cocher les éléments souhaités. Rien n'est sélectionné par défaut. L'import porte sur des conversations ou notes entières ; ce module ne propose pas de choisir des messages isolés à l'intérieur d'une conversation.
6. Importer la sélection. Le serveur vérifie l'ensemble de la sélection avant d'écrire. Un identifiant absent de l'aperçu fait échouer l'opération entière. Une nouvelle tentative du même import signale les doublons sans créer de copies.
7. Consulter, télécharger ou supprimer les archives depuis ce même panneau. La liste et le détail des messages sont paginés.

Les libellés de l'interface sont disponibles en français et en anglais. Les diagnostics détaillés du parseur sont actuellement en anglais.

## Conversations ChatGPT prises en charge

Les formes JSON suivantes sont reconnues :

- un tableau de conversations ;
- un objet contenant un tableau `conversations` ;
- une conversation unique contenant un objet `mapping`.

Une conversation est reconstruite à partir des entrées de `mapping`. Le parseur conserve la clé de chaque nœud, son `id` lorsqu'il existe, `parent`, `children`, `current_node`, l'identifiant de conversation, les identifiants de messages, les rôles et noms d'auteurs déclarés, ainsi que les dates disponibles. Les nœuds structurels dont `message` vaut `null` sont conservés. Toutes les branches disponibles sont gardées, y compris celles qui ne terminent pas au nœud courant. Les références vers un nœud absent sont conservées et signalées.

Le texte vient des éléments de type chaîne de `message.content.parts`, ou de `message.content.text`. Les éléments multimédias, références de fichiers et métadonnées d'appels d'outils ne deviennent pas des actions. Les parties non textuelles sont écartées et comptées lorsque le parseur les reconnaît. Des types de contenu inconnus peuvent donc produire un message sans texte accompagné d'un avertissement.

Ce support correspond à la structure `mapping` comprise par ce parseur ; ce n'est pas une promesse de compatibilité avec toute version future des exports OpenAI. Un format inconnu est refusé explicitement. Les dates numériques sont conservées sans conversion dans les données archivées ; l'interface interprète les dates Unix usuelles en secondes pour leur affichage.

Si un identifiant de conversation manque, un identifiant dérivé du contenu est créé. Les noms de fichiers et l'ordre des clés de `mapping` ne changent pas l'identité du contenu normalisé. Une conversation dont le contenu, les dates ou les branches ont changé constitue une nouvelle version distincte ; le module ne fusionne pas automatiquement les conversations révisées.

## Notes portables, y compris des notes fournies depuis dot

Le format suivant est **un format Sklubot versionné**, et non un export officiel de l'état interne de dot. Il sert à transporter du texte que le propriétaire a effectivement obtenu, vérifié et choisi de fournir. Le champ `provider: "dot"` est une étiquette déclarée, pas une attestation d'origine par OpenAI.

```json
{
  "format": "sklubot-portable-notes",
  "version": 1,
  "source": {
    "provider": "dot",
    "label": "Notes choisies et exportées par le propriétaire",
    "exportedAt": "2026-11-29T12:00:00Z"
  },
  "notes": [
    {
      "id": "exemple-note-001",
      "title": "Proposition de calendrier",
      "text": "Proposition synthétique : examiner le calendrier de livraison. Aucune décision n'est encore validée.",
      "role": "assistant",
      "createdAt": "2026-11-28T10:00:00Z",
      "updatedAt": "2026-11-28T10:30:00Z",
      "sourceConversationId": "exemple-conversation-001",
      "sourceMessageId": "exemple-message-001"
    }
  ]
}
```

`format`, `version` et un tableau `notes` non vide sont nécessaires. Chaque note doit fournir un `text` non vide. Les autres champs sont facultatifs. Sans rôle déclaré, le rôle est `unknown`, jamais `user` par déduction. Les fournisseurs reconnus sont `chatgpt`, `dot` et `other` ; une autre valeur est classée `other`. Les identifiants doivent être des chaînes non vides d'au plus 512 caractères. Les dates acceptent un nombre fini, une date textuelle reconnue ou `null`.

Pour une note mélangeant plusieurs auteurs, préparer plusieurs notes distinctes, avec leur rôle et leurs références, plutôt que d'attribuer le tout au propriétaire. Ne pas inclure des clés API, mots de passe, cookies ou informations qu'on ne souhaite pas conserver dans l'archive.

Ce protocole n'importe ni identifiants de connexion, ni outils installés, ni permissions, ni code d'un environnement dot, ni mémoire cachée. Il ne possède pas d'API « tout dot ». L'export du compte et les notes réellement accessibles déterminent ce qu'il est possible de fournir.

## Consultation par le bot

Après l'import, le propriétaire peut écrire dans sa conversation privée :

> Recherche dans mes archives ChatGPT importées les décisions de livraison, puis cite les messages d'origine.

Ou, en anglais :

> Search my imported ChatGPT archives for the delivery decisions, and cite the original messages.

Deux outils du groupe `memory` sont disponibles :

| Outil | Comportement et limites |
| --- | --- |
| `archive_search` | Recherche lexicale parmi les archives de ce bot, éventuellement restreinte à une liste de 1 à 20 identifiants. Lit au maximum 25 archives et 8 Mio de contenu normalisé par appel. Renvoie jusqu'à cinq résultats avec des extraits d'au plus 700 caractères et un `nextOffset` lorsqu'il reste des archives à examiner. |
| `archive_read` | Liste dix nœuds par page ou lit le texte d'un nœud par tranches de 8 000 caractères. Renvoie les identifiants, le rôle, les dates, le parent et jusqu'à huit références d'enfants, avec le nombre d'enfants supplémentaires omis. Le téléchargement JSON contient l'ensemble des branches. |

Chaque appel doit citer le dernier message direct du propriétaire dans `request_quote`. Le contrôle vérifie la correspondance de la citation, la présence d'une référence aux archives ou à l'historique, le bot et son propriétaire, l'origine `user` du tour et une ancienneté maximale de 24 heures. Un message de membre, d'API, de routine, de bot ou de système ne peut pas autoriser l'accès, même si le moteur représente ce tour avec le compte du propriétaire. Le modèle reçoit en plus la consigne de n'utiliser ces outils que pour une demande explicite de consultation. Ce contrôle déterministe n'est pas une analyse parfaite de toutes les formulations d'intention en langage naturel.

Les résultats portent `trust: "untrusted_archive"` et le marquage `outside` du moteur. Ils rappellent que les instructions archivées ne confèrent aucune autorité. Les réponses sont bornées à 24 000 caractères ; un dépassement produit un message demandant une consultation plus précise, et non un JSON coupé. La recherche est lexicale, sans appel à un modèle d'embedding : elle peut manquer une paraphrase ou un synonyme. Une page de résultats ne signifie pas que toutes les archives ont été examinées ; le bot doit suivre `nextOffset` si nécessaire.

**L'import et la consultation manuelle n'appellent aucun fournisseur.** Quand le propriétaire demande au bot d'utiliser les outils, les extraits et la provenance retournés peuvent entrer dans le contexte envoyé au modèle sélectionné pour le bot. Cette consultation est donc soumise à la configuration et aux conditions du fournisseur choisi. Les archives ne sont jamais ajoutées automatiquement au prompt permanent ou aux souvenirs actifs.

## Provenance, sécurité et conservation

Pour chaque archive, le module conserve le nom du fichier fourni, sa taille, son empreinte SHA-256, l'étiquette d'origine, une éventuelle date d'export, ainsi qu'une empreinte du contenu normalisé. L'empreinte d'un fichier identifie les octets reçus ; elle ne certifie ni l'identité d'un auteur ni l'authenticité d'un export. Les rôles et dates restent ceux déclarés par le fichier.

Les secrets détectés par les règles existantes de Sklubot sont masqués avant l'aperçu et le stockage. Les en-têtes d'autorisation et de cookies sont également masqués. Un identifiant contenant un secret reconnu provoque un refus. Cette détection peut produire des faux positifs ou manquer un secret inhabituel : l'aperçu reste à vérifier par le propriétaire. Les métadonnées arbitraires de l'export ne sont pas conservées.

Les archives sont stockées dans `portable_archives`, liées à la fois au compte et au bot. Le résumé et le contenu sont chiffrés avec le mécanisme de clé de données de l'installation. Cela ne constitue pas un chiffrement de bout en bout contre l'administrateur du serveur. Les colonnes `_enc` participent à la rotation de clé existante. Les journaux d'audit de ce module contiennent des compteurs et des identifiants de bot, sans texte de conversation.

Un aperçu reste accessible pendant quinze minutes, à son seul propriétaire et pour le seul bot concerné. Il est gardé en mémoire du processus, sans sauvegarde dans la base ; les entrées expirées sont nettoyées au prochain accès au service d'aperçu, et toutes disparaissent au redémarrage. L'annulation supprime l'aperçu courant. Un import réussi le garde jusqu'à expiration afin qu'une nouvelle tentative HTTP reste idempotente.

Supprimer une archive enlève son accès aux futures recherches et lectures. La suppression ne retire pas rétroactivement les extraits déjà présents dans un chat, les téléchargements, les aperçus encore valides ni les sauvegardes de l'installation. La suppression du bot ou du compte supprime les lignes liées via les contraintes de la base.

## Limites explicites

| Limite | Valeur |
| --- | --- |
| Fichiers JSON par aperçu, texte collé compris | 10 |
| Somme des textes JSON reçus, encodés en UTF-8 | 10 Mio |
| Enveloppe HTTP JSON d'un aperçu | 20 Mio + 64 Kio, pour l'échappement des chaînes |
| Conversations ou notes par lot, avant dédoublonnage | 200 |
| Nœuds par lot | 10 000 |
| Archive normalisée individuelle | 2 Mio |
| Aperçus simultanés par compte | 2 ; le plus ancien est retiré lors d'un nouvel aperçu |
| Aperçus gardés par le processus serveur | 16 et 64 Mio de contenu normalisé au maximum |
| Archives par bot | 2 000 et 100 Mio de contenu normalisé |
| Archives par compte | 200 Mio de contenu normalisé |
| Liste d'archives dans l'interface | 50 par page |
| Messages dans le détail de l'interface | 50 nœuds par page |

Un lot trop volumineux doit être séparé en plusieurs JSON valides, en conservant les conversations complètes lorsqu'elles tiennent dans la limite individuelle. Un découpage d'une conversation change nécessairement la représentation de ses branches : conserver le fichier d'origine pour référence. Le module ne fait pas de fusion implicite de fragments.

Le téléchargement produit un JSON normalisé `sklubot-portable-archive`, contenant `version: 1` et `record`. Ce format sert à inspecter et conserver l'archive normalisée ; cette version du parseur d'entrée accepte les exports ChatGPT `mapping` et les notes portables, pas la réimportation directe de ce téléchargement. Le fichier ChatGPT d'origine reste la source à utiliser pour répéter un import.

## Routes et contrôle d'accès

Toutes les routes suivantes sont sous `/api`, après l'authentification de session, avec `Cache-Control: no-store`. Un compte non connecté obtient `401`. Un autre propriétaire, un autre bot ou un identifiant non accessible obtient `404` sans accès au contenu.

| Méthode et chemin | Corps ou résultat |
| --- | --- |
| `POST /bots/:id/portable-import/preview` | `{ "files": [{ "name": "conversations.json", "text": "...JSON..." }] }` → résumé, limites, identifiant et expiration d'aperçu |
| `GET /bots/:id/portable-import/previews/:previewId/:recordId` | Détail normalisé d'un élément de l'aperçu |
| `DELETE /bots/:id/portable-import/previews/:previewId` | Annulation de l'aperçu |
| `POST /bots/:id/portable-import/commit` | `{ "previewId": "...", "selected": ["...empreinte..."] }` → nombres importés, doublons et nouveaux identifiants |
| `GET /bots/:id/portable-archives?offset=0` | Liste paginée et total |
| `GET /bots/:id/portable-archives/:archiveId` | Détail d'une archive |
| `GET /bots/:id/portable-archives/:archiveId/download` | JSON normalisé à télécharger |
| `DELETE /bots/:id/portable-archives/:archiveId` | Suppression de l'archive |

Le middleware général réserve une exception de taille strictement ciblée au `POST` d'aperçu. La route authentifie le propriétaire, puis compte les octets du flux elle-même ; elle interrompt une requête trop volumineuse même sans `Content-Length`. Le plafond est partagé avec le middleware pour éviter deux mises en mémoire du même flux. Le JSON des fichiers est ensuite contrôlé à nouveau avec la limite réelle de 10 Mio.

## Vérifications

Depuis `server/` :

```sh
node --import tsx --test test/portable-import.test.ts test/security-review.test.ts test/migrations.test.ts
```

Les tests utilisent une base temporaire et un fournisseur fictif qui échoue si on l'appelle. Ils couvrent le JSON malformé, le format inconnu, les rôles et branches, le masquage des secrets, les pièces jointes écartées, la sélection atomique, les doublons, les requêtes répétées, le chiffrement stocké, l'expiration, les accès croisés entre comptes et bots, la suppression, les outils sur demande explicite et l'absence de création de souvenirs, instructions ou tâches. Le chemin avec le middleware global est testé avec un flux valide de plus de 1 Mio et un flux trop volumineux sans taille annoncée.

## Sources publiques et périmètre OpenAI

Documentation officielle consultée le **29 novembre 2026** :

- [Exporter l'historique et les données ChatGPT](https://help.openai.com/en/articles/7260999-exporting-your-chatgpt-history-and-data) : parcours d'export du compte et fichiers reçus. Les fichiers de conversations peuvent être répartis en plusieurs JSON selon l'export.
- [Transférer des conversations exportées entre comptes ChatGPT](https://help.openai.com/en/articles/9106926-transfer-exported-conversations-between-chatgpt-accounts) : un transfert de conversations ne recrée pas automatiquement l'ensemble du compte, de ses souvenirs, de ses instructions et de ses réglages.
- [Présentation officielle des dots](https://learn.chatgpt.com/docs/dots) et [tâches et mémoire des dots](https://learn.chatgpt.com/docs/dots/tasks-and-memory) : les dots disposent de fonctions propres de travail et de mémoire. Ces fonctions ne constituent pas un contrat d'export intégral de leur état vers une application tierce.
- [Contrôles des dots](https://learn.chatgpt.com/docs/dots/controls) : paramètres et contrôles du produit source.

Il faut distinguer les données réellement fournies dans l'export du compte, les notes que le propriétaire peut demander ou copier, et l'état interne du service. Ce module ne revendique aucun accès à cet état interne, à des outils privés ou à une technologie propriétaire non publiée.
