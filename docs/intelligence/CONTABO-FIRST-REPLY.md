# Première réponse Contabo depuis SKLUBOT

## Résultat de cette livraison

Un adaptateur serveur dédié et une page privée permettent à l'opérateur autorisé d'envoyer le cas de démonstration `17 + 25` à la passerelle du pilote Contabo. La réponse doit être complète, provenir du même identifiant de modèle que celui annoncé par l'API et contenir exactement le résultat attendu. Le résultat ne valide pas l'origine des poids : un serveur de test peut aussi répondre à ce protocole.

La route ne passe pas par les conversations, la mémoire, les fichiers, le registre des modèles ou la boucle des agents. Aucun prompt libre ni outil ne peut être envoyé. Le pilote reste désactivé tant que l'opérateur n'a pas configuré son instance de test.

**État : code et tests locaux ; première réponse réelle sur Contabo encore attendue.** Les mesures d'un serveur HTTP simulé ne sont jamais une preuve d'inférence, de déploiement ou de mission de code réussie.

## Pourquoi un adaptateur distinct

Le provider OpenAI-compatible de SKLUBOT utilise le streaming SSE, des contenus structurés et des options qui ne sont pas acceptées par la passerelle pilote de `smokersklubs-dot/contabo`. Ce pilote exige des messages texte simples et `stream: false`. Le nouvel adaptateur utilise précisément ce contrat ; il ne modifie pas les providers existants et n'ajoute aucun modèle de secours.

La PR nº 54 porte une qualification distincte des missions agent et des connexions Claude/Codex. Cette livraison n'en modifie pas les fichiers et ne doit pas compter comme une mission I03 réussie. Le travail de programmation avec tests vient après la réponse réelle du moteur et sa qualification.

## 1. Terminer la qualification du moteur sur le VPS

Utiliser l'accès SSH déjà configuré dans Claude Code. Suivre [START-HERE du dépôt Contabo](https://github.com/smokersklubs-dot/contabo/blob/main/START-HERE.md) et ses contrôles avant/après installation. Obtenir d'abord une génération réelle, mesurer la charge et conserver les résultats expurgés. Ne pas modifier CRM, Hermes, Coolify, leurs données ou leur réseau.

La passerelle doit rester privée. Un résultat du poste de développement ne décrit pas le VPS.

## 2. Préparer une copie de test de SKLUBOT

Depuis une copie autorisée du dépôt :

```sh
git fetch origin codex/contabo-first-reply
git worktree add --detach ../sklubot-contabo-test origin/codex/contabo-first-reply
cd ../sklubot-contabo-test
npm ci
node --import tsx --test server/test/contabo-pilot.test.ts server/test/contabo-pilot-routes.test.ts
```

Le nouveau dossier doit être libre. Préserver les travaux existants. Cette opération ne fusionne ni la branche ni la PR nº 54 et ne déploie pas l'application.

Utiliser une instance privée de test avec un **nouveau `DATA_DIR`**, un compte de test et ses propres secrets, selon la procédure normale de démarrage de l'application. Ne jamais utiliser une base de production, copier ses conversations ou réemployer ses connecteurs. `NO_SCHEDULER=1` désactive les missions planifiées ; ne configurer aucun fournisseur payant dans cette instance. Le nouveau module lui-même ne crée aucune base, tâche, conversation ou mémoire.

## 3. Configurer uniquement le backend de test

Variables supplémentaires, conservées dans la configuration privée du processus serveur :

```dotenv
CONTABO_PILOT_ENABLED=1
CONTABO_PILOT_OPERATOR_ID=IDENTIFIANT_DU_COMPTE_DE_TEST
CONTABO_PILOT_PORT=18080
CONTABO_PILOT_TOKEN=JETON_PRIVE_DE_LA_PASSERELLE
CONTABO_PILOT_TIMEOUT_MS=120000
```

Les valeurs majuscules descriptives sont des emplacements à remplacer localement, pas des identifiants fournis. Le compte connecté expose son identifiant dans `GET /api/me` ; ne recopier que cet identifiant dans la configuration serveur. Le jeton est le `GATEWAY_TOKEN` du pilote Contabo, transmis par la configuration locale autorisée, jamais par un champ du navigateur, une URL, Git ou un message.

Seul l'identifiant de compte configuré peut utiliser la page ou les routes. Les contrôles existants de session, compte actif, origine, suspension et validation d'adresse e-mail s'appliquent avant le module.

Le client contacte **uniquement `127.0.0.1`**, au port configuré. Si SKLUBOT de test tourne dans un conteneur, son loopback n'est pas celui du VPS hôte. Placer le backend de test dans l'environnement réseau autorisé approprié, ou utiliser le tunnel SSH local prévu pour le pilote. Ne pas élargir le bind de la passerelle, activer `ALLOW_PRIVATE_FETCH` globalement ou changer le réseau de production pour contourner ce point. Sans liaison correcte, le test doit rester hors ligne.

## 4. Envoyer la demande depuis SKLUBOT

Se connecter au compte de test, puis ouvrir **`/api/qualification/contabo` sur cette instance privée**. Cliquer sur **Envoyer la demande de test**. La page affiche la réponse validée et un résultat technique expurgé, ou une erreur explicite. Aucun script, historique ou fichier du navigateur n'est transmis.

Les routes sont :

| Route | Effet |
|---|---|
| `GET /api/qualification/contabo` | Affiche la page privée ; aucun appel au modèle |
| `GET /api/qualification/contabo/status` | Vérifie la configuration locale ; aucun appel au modèle |
| `POST /api/qualification/contabo/reply` | Envoie uniquement le cas `arithmetic-v1`, après validation et autorisation |

L'API POST accepte `{"case":"arithmetic-v1"}` en JSON, ou le formulaire de la page contenant seulement ce même champ. Tout prompt, identifiant de bot, URL, modèle, historique ou champ supplémentaire est refusé. Un seul test peut être actif par processus de l'application ; la passerelle maintient aussi sa propre limite. Aucun nouvel essai automatique ni secours par un autre modèle.

Le client effectue deux requêtes : liste authentifiée des modèles, puis génération avec texte simple, `stream: false` et un plafond de 512 tokens. Le budget de temps couvre l'ensemble du test, y compris les corps de réponse. Les redirections ne sont pas suivies et les proxys d'environnement ne sont pas utilisés. La réponse JSON est bornée à 1 Mio par requête. Le corps entrant du cas est limité à 128 octets.

## 5. Lire le résultat sans surinterpréter un succès

Un succès contient `outcome: passed`, `answer: "42"`, la durée mesurée et l'empreinte SHA-256 de l'identifiant de modèle annoncé. Aucun identifiant de modèle brut, jeton, prompt, raisonnement ou texte d'erreur amont n'est conservé dans ce résultat. `modelIdentityVerified`, `deploymentVerified` et `agentMissionVerified` restent `false`.

`evidenceKind: live_loopback_probe` décrit un appel réseau exécuté par le code ; ce libellé ne prouve pas qu'un vrai modèle répond. Les tests locaux utilisent eux aussi un réseau loopback avec un moteur factice. La preuve réelle exige de relier ce résultat au VPS autorisé, à sa version moteur et aux vérifications du dépôt Contabo.

| Situation | Résultat attendu |
|---|---|
| Fonction désactivée | 404 |
| Session manquante ou mauvais opérateur | 401 ou 403, aucun appel au modèle |
| Cas invalide | 400, ou 413 si trop volumineux |
| Configuration manquante / service indisponible | 503 |
| Test ou passerelle occupé | 429, pas de file automatique |
| Délai dépassé | 504 |
| Authentification amont refusée / réponse invalide | 502, erreur expurgée |
| Annulation | Résultat interrompu, aucune réussite annoncée |

Une annulation ferme la connexion du client. Elle ne prouve pas l'arrêt de la génération déjà lancée dans la passerelle ou le modèle ; un essai suivant peut donc encore répondre « occupé ».

Pour Claude : consigner date, commits application/infrastructure, environnement réellement utilisé, codes de sortie, résultat expurgé, durée et blocages dans le registre de livraison Contabo. Ne pas publier de secrets, d'informations de compte ou de contenu métier. Une erreur doit rester un échec documenté.

## Vérification de cette livraison — 8 décembre 2026

- Base application examinée : `e49d74514e83bb617a3b1632ec12a2d3f8057df5`. Intégration dans `routes.ts` limitée à un import et un enregistrement après les contrôles authentifiés existants.
- **75 tests ciblés réussis, aucun échec ni test ignoré**, sous Node.js 24.22.3 : 62 vérifications du client et 13 des routes. Hono et les dépendances TypeScript/tsx sont aux versions du verrou du dépôt.
- Contrôle TypeScript strict ciblé réussi sur les deux modules et leurs deux fichiers de tests. La compilation de l'ensemble de SKLUBOT et sa CI restent des vérifications distinctes.
- Essai supplémentaire du parcours formulaire Hono → client TypeScript → véritable code `gateway/server.py` du dépôt Contabo `1be5d26` → moteur HTTP factice : réussi, exactement deux requêtes attendues, réponse `42`. Cet essai ne charge aucun modèle.
- Relecture indépendante : accès, origine, champs autorisés, réseau, erreurs, délais, annulation et portée des preuves examinés. Les tests de middleware utilisent un parent simulé ; ils ne constituent pas une recette d'authentification de production.
- Aucun accès SSH, aucune requête au VPS, aucun déploiement, aucune mission agent et aucune collecte métier réalisés dans cette vérification.

## Limites et prochaine action

La page est une qualification privée de la connexion. Le modèle n'est pas encore sélectionnable dans les conversations ordinaires et aucun outil, terminal ou apprentissage n'est activé par ce module. Après la première réponse réelle et les contrôles de reprise/performance, poursuivre le raccordement de conversation de test et la première mission de code isolée dont le résultat est vérifié indépendamment.

Les données SKLUBS/MEKOpack restent exclues de la collecte, de la mémoire, de l'apprentissage et du partage. La désactivation s'effectue en retirant `CONTABO_PILOT_ENABLED=1` de l'instance de test et en redémarrant cette seule instance. Aucun poids, volume ou service Contabo n'est supprimé.

Références : [contrat du pilote Contabo](https://github.com/smokersklubs-dot/contabo/blob/main/README.md), [première livraison attendue](https://github.com/smokersklubs-dot/contabo/blob/main/docs/FIRST-RELEASE.md), [documentation officielle Hono](https://hono.dev/docs/api/hono), [client HTTP Node.js](https://nodejs.org/api/http.html).
