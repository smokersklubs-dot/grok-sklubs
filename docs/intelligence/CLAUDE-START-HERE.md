# Claude — reprendre l'intelligence et le comportement de SKLUBOT

## 1. Le résultat demandé

Le propriétaire demande un bot capable de comprendre une mission, réfléchir avec méthode, agir, vérifier,
se corriger, garder le contexte et persévérer jusqu'au résultat ou à un blocage explicite.
Grok Bot est une référence de comportement à comparer sur des missions communes. Son fonctionnement interne n'est pas connu.

Cette mission porte sur **SKLUBOT lui-même**. Elle ne demande pas de reprendre un serveur, une installation de modèle,
une carte graphique ou une activité comptable. La connexion à un modèle déjà disponible est un moyen de qualification,
pas un nouveau chantier d'infrastructure. Le moteur, les personnages et les travaux existants sont conservés.

**Livrable attendu de Claude :** des améliorations ciblées du moteur existant, vérifiées sur des missions de plusieurs
échanges, avec les preuves et les limites. Un nouveau plan, un nouveau tableau de bord ou une réponse de démonstration
ne suffisent pas à eux seuls.

## 2. Source de reprise et état vérifié

État relevé le **8 décembre 2026** ; vérifier les références distantes avant de reprendre :

| Élément | Référence vérifiée | Portée |
|---|---|---|
| Code audité | `63575ce07f8e13acdcb8da230af94e961471172c` | Moteur existant et qualification I03 |
| PR de travail | [PR nº 54](https://github.com/smokersklubs-dot/grok-sklubs/pull/54), branche `claude/intelligence-i01-verification` | Ouverte, brouillon, non fusionnée au relevé ; contient les ajouts I03 |
| `main` au relevé | `e49d74514e83bb617a3b1632ec12a2d3f8057df5` | Contient les plans fondamentaux ; pas tous les ajouts I03 de la PR |
| CI du code audité | [Exécution 47946176299](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47946176299) | Réussie sur `63575ce` ; ne certifie pas une inférence réelle ni un futur commit |
| Preuves consolidées | [I03-REPORT-RECEPTION.md](https://github.com/smokersklubs-dot/grok-sklubs/blob/775e498cc35ffe2cf166f9f0dad432cc22157f99/docs/intelligence/I03-REPORT-RECEPTION.md) | Rapports et limites conservés dans la branche de preuves |
| Contrôle hors ligne de cette passation | [Relevé et méthode](runs/2026-12-08/cognitive-handoff/README.md) | Résultats déterministes ; aucune exécution de modèle |

Cette livraison complète la documentation et les instructions de reprise. Elle ne transforme pas les fonctions
présentes en capacités qualifiées et ne modifie pas les règles d'exécution du moteur.

### Récupérer la bonne version

Lire la PR et son état courant. Si elle reste la source à qualifier, depuis une copie autorisée du dépôt :

```sh
git status --short
git fetch origin claude/intelligence-i01-verification
git worktree add --detach ../sklubot-cognition-review FETCH_HEAD
cd ../sklubot-cognition-review
git rev-parse HEAD
```

Choisir un nom de dossier libre, préserver les modifications existantes et adapter les commandes au terminal réel.
Si la PR a été fusionnée, identifier le commit de `main` qui contient ses changements. Une branche de preuves contient
des archives ; elle ne remplace pas la branche source. Ne pas attribuer une ancienne CI à un nouveau commit.

## 3. Ordre de lecture

1. [Contrat de comportement](BEHAVIOR-CONTRACT.md) : ce que le propriétaire doit pouvoir observer.
2. [État de l'implémentation](COGNITIVE-IMPLEMENTATION-STATUS.md) : code, limites, priorités et preuves.
3. [Masterplan](MASTERPLAN.md), [architecture](COGNITIVE-ARCHITECTURE.md) et
   [cartographie initiale](CURRENT-ARCHITECTURE-AUDIT.md) : renforcer les briques existantes.
4. [Critères d'acceptation](ACCEPTANCE-CRITERIA.md), [référentiels](BENCHMARKS.md),
   [parité](GROK-BOT-PARITY.md) et [vérification des rapports](REPORT-VERIFICATION.md).
5. Le document de la brique concernée, puis son code et ses tests. Les fiches historiques peuvent décrire un état
   antérieur : les confronter à la source effectivement utilisée et au registre actuel.

## 4. Tous les plans utiles sont reliés ici

| Intention | Plan conservé | Utilisation par Claude |
|---|---|---|
| Compréhension, réflexion, méthode | [COGNITIVE-ARCHITECTURE.md](COGNITIVE-ARCHITECTURE.md) | Suivre les deux parcours API et CLI, l'objectif, le contexte et la vérification |
| Attitude, personnalité, constance | [PERSONALITY-ENGINE.md](PERSONALITY-ENGINE.md) et [contrat](BEHAVIOR-CONTRACT.md) | Élargir la qualification au-delà d'une présentation du bot |
| Choix, combinaison et supervision des intelligences | [MODEL-ROUTER.md](MODEL-ROUTER.md), [MULTI-AGENT-SYSTEM.md](MULTI-AGENT-SYSTEM.md) | Choisir selon les résultats réellement mesurés ; vérifier les délégations |
| Mémoire entre conversations | [MEMORY-ARCHITECTURE.md](MEMORY-ARCHITECTURE.md) | Priorité aux corrections, oubli, provenance et isolation |
| Amélioration des méthodes | [LEARNING-SYSTEM.md](LEARNING-SYSTEM.md) | Mesurer l'effet d'une leçon ; ne pas confondre mémoire et entraînement des poids |
| Travail avec l'ordinateur | [COMPUTER-INTELLIGENCE.md](COMPUTER-INTELLIGENCE.md) | Qualifier les actions et résultats sur des missions de test |
| Voix et interruptions | [REALTIME-VOICE.md](REALTIME-VOICE.md) | Conserver ce chantier ; le qualifier séparément après les premiers parcours cognitifs |
| Permissions et données | [SECURITY.md](SECURITY.md), [audit initial](I01-AUDIT.md) | Préserver droits, budgets, refus et isolation pendant toutes les reprises |
| Laboratoire initial | [EVALUATION-CENTER.md](EVALUATION-CENTER.md) | Distinguer les cas synthétiques des missions réellement exécutées |
| Qualification avec un vrai modèle | [REAL-AGENT-EVALUATION.md](REAL-AGENT-EVALUATION.md), [LOCAL-QUALIFICATION.md](LOCAL-QUALIFICATION.md) | Utiliser un transport disponible, garder les preuves et la portée exacte |
| Première exécution Claude | [CLAUDE-FIRST-RUN.md](CLAUDE-FIRST-RUN.md) | Guide d'exécution subordonné au présent mandat, pas un remplacement de la mission cognitive |
| Référence Grok Bot originale | [Inventaire public historique](../cleanroom/04-public-docs.md), [produit initial](../cleanroom/01-core-product.md) | Exigences comportementales historiques ; pas description certifiée de la version actuelle de Grok Bot |
| Persistance et correction en cours | [Spécification n8n/Nod](../cleanroom/07-n8n-nod.md) | A4, A6, A8, A20 et A22 : travail continu, mémoire, reprise et preuve finale |
| États visibles et reprise | [Architecture et parcours](../experience/ARCHITECTURE-ET-PARCOURS.md) | Réutiliser les contrats d'état ; les anciens castings/navigation ne sont pas à réimplémenter |
| Historique des améliorations | [Index des audits](../audits/README.md) et [registre](../audits/A-FAIRE.md) | Consulter les entrées pertinentes, sans ouvrir tous les chantiers à la fois |

### Ne pas confondre les noms de lots

| Demande initiale du propriétaire | Correspondance dans les fichiers actuels |
|---|---|
| I01.1 — architecture cognitive | Architecture, cartographie et état de l'implémentation |
| I01.2 — vérification autonome | `endcheck`, reçus, preuves des critères, guides de vérification |
| I01.3 — fournisseurs IA | Routeur, transports, code spécifique xAI, connexions CLI |
| I01.4 — sécurité et permissions | Sécurité, autorisation, isolation, reprise sûre |
| I01.5 — benchmark initial | Deux familles de harnais : `server/eval` et `scripts/intelligence` |
| I02 — intelligence native Grok | Traitements xAI et qualification de leurs capacités ; distinct du lot multilingue nommé I02 dans la roadmap |
| I03 — Cognitive Engine Pro / qualification réelle | Ensemble du contrat cognitif ; la roadmap emploie I03 pour la première mesure réelle |

La [roadmap I01–I07](ROADMAP.md) reste un découpage de livraison. « I02 multilingue livré » ne signifie pas
« intelligence native Grok terminée ». Toujours écrire le nom du lot avec son numéro.

## 5. Prochaine séquence de travail

### A. Confronter les consignes au comportement demandé

Lire ensemble `server/src/agent/conversationrules.ts`, `prompt.ts`, `nodguidance.ts` et `steering.ts`.
La règle actuelle sur « Can you…? » invite encore à répondre puis proposer l'action. Examiner cette tension avec
l'autonomie demandée ; harmoniser les consignes, sans transformer une question d'information en action non demandée.
Un changement de consigne est une hypothèse d'amélioration à qualifier, pas une preuve d'intelligence supplémentaire.

### B. Qualifier les missions à plusieurs échanges

Utiliser les missions du [contrat](BEHAVIOR-CONTRACT.md). Choisir un modèle déjà accessible, documenter son identité,
sa configuration, le contexte, les outils et les limites. Conserver les mêmes critères avant et après correction.
Une conversation de test distincte et des données fictives suffisent ; aucun accès aux données métier n'est nécessaire.

Commencer par : demande d'action, correction en cours, « continue » après une question annexe, échec récupérable,
livrable incomplet, arrêt explicite. Compléter ensuite mémoire, redémarrage, délégation et comparaison.

### C. Corriger la couche responsable

Les priorités de code sont détaillées dans [COGNITIVE-IMPLEMENTATION-STATUS.md](COGNITIVE-IMPLEMENTATION-STATUS.md) :
continuité de l'objectif, preuves de résultat, couverture du contrôle de fin, progrès réel, mémoire fidèle et supervision.
Reproduire l'écart puis modifier le minimum utile. Les permissions ne doivent pas devenir une simple consigne au modèle.

### D. Livrer la preuve avec le correctif

Conserver demande, contraintes, interventions, actions, reçus, artefacts, contrôles, résultat et temps/coût connus.
Pour une action externe à l'état incertain, examiner l'état avant de réessayer ; ne pas créer de doublon.
Une dépense inconnue reste inconnue. Un modèle indisponible ne doit pas être remplacé en cachette pendant la comparaison.

## 6. Vérifications et limites des outils

| Commande | Nature de la preuve |
|---|---|
| `npm run eval` | Fonctions déterministes du moteur ; aucun score d'intelligence générale |
| `npm run test:intelligence` | Tests du laboratoire et transports simulés, sans modèle réel |
| `npm run check:docs` | Liens locaux, titres et références des documents |
| `npm run typecheck` et tests des fichiers modifiés | Cohérence du code ; à proportionner au changement |
| `eval:local`, `eval:quote`, `eval:agent` | Lire d'abord leur guide ; une exécution réelle demande l'option et l'environnement appropriés |
| `eval:verify` | Cohérence d'une mission locale `file-create` unique ; pas une attestation du fournisseur ni un vérificateur de toute l'application |

Les premiers essais natifs conservés ont échoué. Le parcours navigateur/mémoire enregistré a utilisé des réponses
de modèles simulées. Les preuves consultées n'établissent ni premier succès Claude réel, ni comparaison à Grok Bot.
Chercher les nouveaux rapports éventuellement déposés par le propriétaire avant de répéter une exécution.

Si une session Claude ne peut lancer le CLI de qualification à cause d'une protection d'imbrication, préparer
la commande de terminal normal prévue au guide. Ne pas enlever cette protection ni les règles d'approbation.

## 7. Compte rendu de fin attendu

Présenter les comportements améliorés, les fichiers et commits, les tests réellement exécutés, les missions réelles
réussies/échouées/non exécutées, les rapports et les écarts restants. Vérifier l'état courant de fusion et de déploiement.
Ne pas déclarer « comme Grok Bot », « terminé » ou « sans bug » à partir d'une liste de fonctionnalités.
L'objectif est une qualité observable et répétable ; le [protocole de comparaison](GROK-BOT-PARITY.md) fixe la preuve à fournir.
