# Première qualification avec Claude Code

## État et cible

L'utilisateur indique que Claude Code fonctionne sur son PC et dans SKLUBOT. Cette procédure utilise le CLI déjà connecté sur ce PC, le moteur de production de SKLUBOT et une base temporaire dédiée. Elle ne modifie pas les données de l'application installée.

Le raccordement local est testé avec des réponses CLI simulées. **Aucune mission n'a encore été exécutée depuis le PC.** Le 8 décembre 2026, la mission `file-create` a réussi 3 fois sur 3 avec le véritable Claude Code dans le conteneur d'une session cloud ([résultats](LOCAL-QUALIFICATION.md#première-exécution-réelle-de-claude-code--8-décembre-2026-im-b101)). Une disponibilité confirmée par l'utilisateur et un test d'intégration réussi ne remplacent pas le rapport d'exécution réelle.

## 1. Préparer une copie de travail

Dans un terminal normal, depuis une copie du dépôt `smokersklubs-dot/grok-sklubs` :

```sh
git fetch origin pull/54/head
git worktree add --detach ../sklubot-qualification-claude FETCH_HEAD
cd ../sklubot-qualification-claude
npm ci
claude --version
```

Le nom du dossier doit être libre ; s'il existe déjà, choisir un autre nom sans supprimer son contenu. Cette copie distincte préserve les changements éventuels du répertoire habituel. La PR reste en brouillon ; cette opération ne fusionne aucune branche et ne déploie rien.

Prérequis : Node.js 22.13 ou supérieur, CLI `claude` accessible dans ce même terminal et **Claude Code 2.1.248 ou supérieur** pour `--restricted`. Les versions anciennes doivent être mises à jour par la méthode habituelle du poste. La [référence officielle du CLI](https://code.claude.com/docs/en/cli-reference) documente cette version minimale et les restrictions.

Ne pas lancer ce test en supprimant une protection d'imbrication depuis une session Claude Code. Une session Claude peut préparer la copie de travail et expliquer la commande ; l'invocation de qualification se lance dans le terminal normal du poste.

## 2. Préparer la mission sans appeler le modèle

```sh
npm run eval:local -- plan --model claude-code:sonnet --missions file-create --max-calls 4 --max-tool-calls 6 --timeout-ms 120000 --run-timeout-ms 180000 --out evaluations/claude-file-first.json
```

`sonnet` est un alias du CLI. Il doit être disponible pour la connexion du poste. Un identifiant de version complet peut le remplacer pour fixer la version ; ne pas substituer silencieusement un autre modèle après une erreur. La préparation n'ouvre ni modèle, ni base applicative, ni navigateur.

## 3. Exécuter la première mission

```sh
npm run eval:local -- run --live --model claude-code:sonnet --missions file-create --max-calls 4 --max-tool-calls 6 --timeout-ms 120000 --run-timeout-ms 180000 --out evaluations/claude-file-first.json
```

Le modèle doit demander les actions nécessaires à la création du fichier de test. Le laboratoire exécute uniquement ses outils autorisés et contrôle le fichier obtenu. Le plafond est de quatre appels au moteur, six actions d'outils et trois minutes pour la mission complète. Les éventuelles reprises internes du CLI ne sont pas interprétées comme des appels distincts du laboratoire.

Le rapport `evaluations/claude-file-first.json` conserve les résultats, actions, reçus, durées et compteurs natifs disponibles. Une erreur conserve aussi un rapport et produit un code de sortie non nul. Un chemin de rapport déjà utilisé est refusé ; choisir un nouveau nom pour chaque nouvel essai. Le coût effectif reste inconnu tant qu'aucune donnée de facturation vérifiable n'est disponible.

Une réussite exige les contrôles de mission réussis, une réponse terminale Claude valide, un processus terminé avec succès et des preuves d'actions. Le simple champ `mode: live` ne suffit pas. Importer le rapport dans **Réglages → Consommation → centre d'évaluation** ; l'import reste local au navigateur.

Avant de changer de commit dans cette copie, vérifier également le rapport hors ligne :

```sh
npm run eval:verify -- --report evaluations/claude-file-first.json --source "$(git rev-parse HEAD)" --model claude-code:sonnet
```

Cette commande n'appelle pas Claude. Elle compare les preuves, leurs empreintes et les fichiers source du commit attendu. Son code de sortie vaut `0` pour une réussite déclarée cohérente, `1` pour un échec cohérent et `2` pour un rapport invalide, invérifiable ou hors périmètre. Elle ne constitue pas une attestation du fournisseur. Conserver le JSON original, même en cas d'échec, et le déposer dans GitHub avec son commit d'exécution identifiable. Voir les [contrôles et limites de vérification](REPORT-VERIFICATION.md).

## 4. Après le premier succès, lancer le parcours du devis

Après `npm ci` à l’étape 1, Playwright est installé à la version verrouillée du projet. Installer son Chromium si le poste n’en possède pas déjà un utilisable :

```sh
npx --no-install playwright install chromium
```

L'installation de Chromium ne consomme aucun appel de modèle. Si le système demande des dépendances système supplémentaires, utiliser la procédure normale du poste. `EVALUATION_CHROMIUM_PATH` permet de désigner un binaire existant.

Puis lancer le parcours :

```sh
npm run eval:quote -- run --live --model claude-code:sonnet --max-calls 16 --max-tool-calls 24 --timeout-ms 180000 --run-timeout-ms 360000 --out evaluations/claude-quote-first.json
```

Le travailleur et le vérificateur ont deux configurations distinctes dans la base temporaire, avec le même modèle sélectionné et des plafonds partagés. Le parcours contrôle Chromium, l'enregistrement mémoire, un contexte de conversation neuf, le rappel, puis la vérification indépendante du devis. Les captures et la preuve SQLite sont enregistrées à côté du JSON, avec leurs empreintes.

## Rapporter un blocage

Conserver le JSON et le code d'erreur. Un CLI absent, une connexion expirée, une version incompatible ou un refus de politique doivent rester des échecs explicites. Ne pas copier de fichier d'authentification, afficher de clé ou de jeton, désactiver les restrictions du poste, ni transformer une sortie simulée en preuve réelle.

Voir aussi la [portée exacte du laboratoire](LOCAL-QUALIFICATION.md) et la [commande d'administration de SKLUBOT](REAL-AGENT-EVALUATION.md) si la connexion fonctionnelle réside uniquement dans l'ordinateur du bot sur un serveur, au lieu du CLI du PC.
