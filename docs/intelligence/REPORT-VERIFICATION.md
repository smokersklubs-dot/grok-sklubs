# Vérifier le premier rapport local

## Ce que cette commande établit

`eval:verify` examine le JSON original d'une première mission `file-create` exécutée par le laboratoire local avec Codex ou Claude Code. Elle rapproche le verdict, les demandes du modèle, les reçus des outils, le fichier constaté et les événements du processus natif. Elle vérifie aussi les empreintes du rapport et les sept fichiers source enregistrés par le laboratoire.

**Cette vérification ne lance aucune mission et ne fournit pas de signature du fournisseur.** Une personne qui modifie un JSON peut en recalculer les empreintes. Le résultat décrit donc la cohérence des preuves reçues et leur correspondance avec un commit choisi indépendamment ; il ne certifie pas, à lui seul, qu'un modèle distant a réellement produit ces traces. Il ne mesure pas un niveau d'intelligence.

Le vérificateur lit uniquement le rapport et les objets d'un dépôt Git local. Il ne charge pas le moteur applicatif, n'ouvre pas de base SKLUBOT, ne consulte pas les identifiants du CLI et ne télécharge pas les objets Git manquants. Il ne réécrit pas le rapport.

## Commande

Après la première exécution du [guide Claude Code](CLAUDE-FIRST-RUN.md), depuis la même copie de travail propre et avant de changer de commit :

```sh
npm run eval:verify -- --report evaluations/claude-file-first.json --source "$(git rev-parse HEAD)" --model claude-code:sonnet
```

Si le rapport provient d'une autre copie, choisir le commit complet à partir de la branche ou du commit ayant servi à l'exécution, puis remplacer la valeur de `--source`. **Ne pas recopier automatiquement le commit annoncé par le JSON.** Le commit à comparer est celui du producteur du rapport ; le vérificateur peut être lancé depuis une version plus récente du projet.

Options :

| Option | Sens |
| --- | --- |
| `--report` | Chemin du JSON original, fichier local ordinaire limité à 2 Mio. |
| `--source` | Commit Git complet attendu, 40 ou 64 caractères hexadécimaux minuscules. Obligatoire ; les noms de branches et `HEAD` ne sont pas acceptés directement. |
| `--model` | Référence configurée attendue, par exemple `claude-code:sonnet` ou `codex:gpt-6.2-sol`. Facultative. Un alias ne prouve pas une version exacte du modèle distant. |
| `--repo` | Dépôt local contenant les objets du commit attendu. Par défaut, le dépôt où se trouve le vérificateur. |
| `--file-sha256` | Empreinte SHA-256 attendue des octets du fichier, obtenue indépendamment du JSON. Facultative. |

Une source annoncée comme modifiée, un objet Git absent ou une empreinte différente ne sont pas transformés en validation. Il faut conserver ce diagnostic et examiner la copie d'origine. Le vérificateur n'effectue ni `fetch`, ni changement de branche.

## Résultats et codes de sortie

| Code | Verdict | Interprétation |
| --- | --- | --- |
| `0` | `consistent-success` | Le rapport déclare une exécution réelle réussie ; ses preuves internes, empreintes et fichiers source sont cohérents. L'authenticité fournisseur reste non attestée. |
| `1` | `consistent-failure` | L'échec déclaré est cohérent avec les preuves. Le rapport est exploitable pour diagnostiquer le blocage, sans valider la mission. |
| `2` | `inconsistent`, `unverifiable`, `unsupported` ou `synthetic` | Contradiction, provenance invérifiable, protocole non couvert ou données de simulation. Aucun succès réel n'est établi. |

Le JSON de sortie porte `kind: "sklubot-report-verification"` et `providerAttestation: false`. Il conserve l'empreinte du fichier reçu, le commit attendu, les contrôles détaillés et les compteurs connus. Ce résultat est distinct du rapport de mission à importer dans le tableau de bord.

Pour enregistrer uniquement le résultat JSON, utiliser directement le programme et un **nouveau fichier de destination**, différent du rapport original :

```sh
node --import tsx scripts/intelligence/verify-report.mjs --report evaluations/claude-file-first.json --source "$(git rev-parse HEAD)" --model claude-code:sonnet > evaluations/claude-file-first.verification.json
```

La redirection est effectuée par le terminal ; choisir un nom libre pour éviter d'écraser un résultat antérieur. Un code `1` attendu pour un rapport d'échec n'est pas une panne du vérificateur.

## Contrôles effectués

- Structure bornée du JSON, dates, séquences, résumé recalculé et absence de contradiction entre réussite et erreur.
- Empreinte externe du rapport et empreinte canonique de la mission, selon le format du producteur.
- Commit attendu et empreintes des sept chemins source connus, lus dans les objets Git de ce commit. Aucun chemin contenu dans le rapport n'est exécuté ou suivi.
- Une seule mission `file-create`, une répétition, fixture attendue et plafonds enregistrés compatibles.
- Demandes JSON reçues du modèle rapprochées des reçus d'écriture/lecture, ordre temporel et contenu constaté `INV-042`.
- Événement terminal natif, code de sortie, réponse finale et correspondance des compteurs de tokens disponibles.

Les erreurs d'outil récupérées et les échecs avant démarrage du CLI restent possibles. Des tokens inconnus restent inconnus. Le coût monétaire n'est pas déduit d'un abonnement, d'une durée ou d'un tarif supposé : ce transport ne fournit pas de coût vérifié.

## Limites de portée

La commande couvre exclusivement le protocole local de première création de fichier. Elle refuse les parcours `quote-journey`, les autres missions et les campagnes multiples : leurs preuves ont une structure différente et demandent leur propre contrôle. Les simulations servent aux tests du vérificateur ; elles produisent `synthetic`, jamais une qualification réelle.

L'import du tableau de bord effectue des contrôles de structure et de cohérence. Il ne lit pas les objets Git du poste et ne calcule pas cette vérification complète. Son avertissement sur la provenance déclarative reste donc nécessaire.

Pour remettre le résultat dans GitHub, conserver le JSON original avec le commit d'exécution identifiable. Ajouter éventuellement le résultat de vérification séparément. Un refus de permission reste un échec documenté ; il ne faut ni effacer ses traces ni relancer le modèle pour obtenir artificiellement un statut favorable.
