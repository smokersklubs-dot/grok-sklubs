# I03 — Réception des preuves et reprise des interfaces

## Résultat de cette continuation

Le 8 décembre 2026, la branche de la [PR nº 54](https://github.com/smokersklubs-dot/grok-sklubs/pull/54) a été mise à jour au commit [63575ce07f8e13acdcb8da230af94e961471172c](https://github.com/smokersklubs-dot/grok-sklubs/commit/63575ce07f8e13acdcb8da230af94e961471172c). Ce commit conserve les parents `74dee6c` et `fd694ca`, ce dernier contenant les corrections de la PR nº 86. GitHub a automatiquement reconnu la PR nº 86 comme intégrée dans la branche de qualification.

La PR nº 54 reste en brouillon. `main` reste à `e49d74514e83bb617a3b1632ec12a2d3f8057df5`. Cette continuation n'a lancé aucun modèle, fusionné aucun changement dans `main`, ni déployé l'application.

**La première mission réussie par un modèle réellement connecté reste à établir.** Le rapport Claude annoncé par l'utilisateur n'a pas encore été reçu. Les tests positifs ci-dessous utilisent des spécimens synthétiques ; ils ne sont pas publiés comme des exécutions réelles.

## 1. Défaut d'import corrigé

Le parseur du tableau de bord pouvait accepter un succès accompagné de preuves incompatibles : erreur ou code d'échec présent, rapport final absent, aucun appel reçu, ou absence de terminaison native réussie. Des tests reproduisent le défaut puis vérifient son refus. Une suppression du champ `nativeCalls` ne permet plus d'échapper au contrôle du runtime local.

Les échecs avant démarrage du processus restent importables sans trace native. Une réponse native reçue mais rejetée par le parseur d'actions reste également un échec valide. Les anciens formats génériques ne sont pas confondus avec le runtime local. Le tableau de bord conserve son avertissement sur la provenance déclarative des fichiers importés.

Le test Chromium vérifie aussi qu'un import contradictoire est refusé et ne remplace pas le véritable rapport d'échec déjà affiché.

## 2. Vérificateur hors ligne du premier fichier

La nouvelle commande `eval:verify` rapproche le verdict d'une mission `file-create` avec les demandes du modèle, les reçus d'outils, le fichier constaté et les événements natifs. Elle recalcule le résumé et les empreintes, puis compare les sept fichiers source enregistrés avec les objets d'un commit Git choisi indépendamment du JSON.

Le programme n'appelle aucun modèle, ne charge pas le moteur applicatif, n'ouvre aucune base SKLUBOT, ne consulte pas les identifiants du CLI et ne télécharge pas d'objet Git. La lecture est bornée à 2 Mio ; les fichiers spéciaux sont refusés sans attendre un producteur sur un FIFO.

La revue indépendante a également trouvé des événements natifs d'outillage qui pouvaient être omis du refus si leur marqueur `refused` était absent. Le correctif les identifie maintenant par leur type et leur contenu. Les refus honnêtement enregistrés restent des échecs cohérents, et les événements bénins normalisés restent acceptés.

| Code de sortie | Interprétation |
| --- | --- |
| `0` | Réussite déclarée cohérente, empreintes et source concordantes. |
| `1` | Échec déclaré cohérent ; mission non validée. |
| `2` | Rapport contradictoire, invérifiable, synthétique ou hors périmètre. |

**`providerAttestation` reste toujours `false`.** Des empreintes peuvent être recalculées par l'auteur d'un fichier ; elles ne signent pas son origine fournisseur. Le vérificateur ne mesure pas l'intelligence et ne certifie pas, à lui seul, qu'un modèle distant a produit les traces. Les parcours devis et les autres campagnes ne sont pas pris en charge par cette première commande.

Le [mode d'emploi](https://github.com/smokersklubs-dot/grok-sklubs/blob/63575ce07f8e13acdcb8da230af94e961471172c/docs/intelligence/REPORT-VERIFICATION.md) et le [guide Claude actualisé](https://github.com/smokersklubs-dot/grok-sklubs/blob/63575ce07f8e13acdcb8da230af94e961471172c/docs/intelligence/CLAUDE-FIRST-RUN.md) décrivent les commandes et les limites.

## 3. Trois reprises d'interface intégrées

| Écran | Comportement corrigé |
| --- | --- |
| Consommation par clé | Erreur visible, bouton de reprise, dernières données conservées et réponse de lecture périmée ignorée. |
| Plafonds du compte | Récupération après erreur sans rouvrir les réglages ; contrôles et dernières valeurs conservés pendant une actualisation échouée. |
| Heures d'ordinateur | Brouillon conservé pendant les actualisations ; verrou d'enregistrement et validation du plafond maintenus. |

Les cinq tests ciblés passent dans Chromium : trois nouveaux scénarios de reprise et les deux contrôles existants. Le tableau est notamment vérifié à 360 et 390 px, en français clair et anglais sombre, avec accès clavier à la dernière colonne et sortie sans piège de focus. Les API sont simulées dans ces scénarios ; les composants et le navigateur sont réels.

## 4. Validation locale de la combinaison publiée

| Contrôle | Résultat conservé |
| --- | --- |
| [Laboratoire hors ligne](runs/2026-12-08/report-reception/i03-report-intelligence-tests.log) | **91 réussis**, aucun échec, annulation ou test ignoré. |
| [Parseur et tableau de bord Chromium](runs/2026-12-08/report-reception/i03-report-web-tests.log) | **26 réussis** : 25 contrôles du parseur et 1 scénario du tableau de bord. |
| [Reprise des interfaces](runs/2026-12-08/report-reception/i03-usage-recovery-combined.log) | **5 réussis**, aucun échec, annulation ou test ignoré. |
| Types et compilation web/serveur | Réussis. |
| Documentation | **191 documents** vérifiés, liens et références valides. |
| Traductions | **20 tests réussis**. |
| Taille des fichiers et bundle de production | Réussis. |

Ces validations portent sur l'arbre `0b502f3db2299f98382ebddff5ec83deb9ed30ef`, publié par `63575ce`. Les [journaux et leur manifeste](runs/2026-12-08/report-reception/manifest.json) conservent leurs empreintes SHA-256. Les données positives du vérificateur sont des spécimens en mémoire, avec des modèles explicitement nommés `synthetic` ; aucun JSON simulé n'est conservé comme rapport réel.

## 5. CI de la nouvelle tête

Les trois campagnes sur `63575ce` sont **terminées avec succès** : [CI de la PR](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47946176299), [CI push](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47946169455), [recette Android de la PR](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47946176417). Le [relevé terminal](runs/2026-12-08/report-reception/i03-ci-63575ce-summary.json) conserve les jobs, résultats, sources, six artefacts et leurs empreintes.

| Contrôle CI | Résultat vérifié dans les journaux |
| --- | --- |
| Qualification Chromium, mémoire et UI | **32 réussis** : 10 parcours scriptés, 1 tableau de bord, 21 contrôles UI. |
| Laboratoire hors ligne | **91 réussis**. |
| Tests web complets | **320 réussis**. |
| Serveur ordinaire | **2 335 réussis** ; les 323 fichiers ordinaires sont inclus. |
| Studio | **4 réussis**, exécutés séparément ; le délai de 120 secondes est conservé. |
| Contrôles de release | **7 réussis**. |
| Mobile | **26 suites Jest, 136 tests et 15 contrôles Node réussis**. |
| Accessibilité | **168 pages à 390 px**, aucun problème détecté par ce contrôle. |
| Responsive | **672 configurations réussies**, 168 pages × 360, 390, 768 et 1 440 px. |
| Android | **4 parcours Maestro et 8 contrôles réussis**, avec le modèle de démonstration. |

Les suites serveur, web et laboratoire ci-dessus ont **zéro échec, annulation ou test ignoré**. Les totaux de suites peuvent se recouper et ne doivent pas être additionnés comme des missions indépendantes. Les contrôles Docker pixels/audio, les types, les compilations, les langues, la documentation et les limites de taille ont aussi réussi.

Le [dernier contrôle de la PR et de ses check-runs](runs/2026-12-08/report-reception/i03-ci-63575ce-checks.json), effectué le 8 décembre à **1 h 04, heure de Paris**, confirme **10 contrôles terminés : 9 réussis et 1 publication de release ignorée**, sans attente, échec ni annulation. GitHub indique `mergeable: true` et `mergeable_state: clean`. La PR nº 54 reste en brouillon et non fusionnée ; `main` est inchangé.

Les [extraits serveur](runs/2026-12-08/report-reception/i03-ci-63575ce-server-pr-selected.log), les [totaux navigateur](runs/2026-12-08/report-reception/i03-ci-63575ce-web-browser-selected.log) et les [contrôles Android](runs/2026-12-08/report-reception/i03-ci-63575ce-android-selected.log) sont des sélections identifiées des journaux, avec leurs sources GitHub. Les journaux de qualification et mobile sont archivés intégralement. Les liens vers captures et APK restent soumis à la durée de conservation des artefacts GitHub ; le relevé, les empreintes et ces journaux sont conservés dans le dépôt.

Ces résultats vérifient les scénarios et les dimensions testés. Les réponses de modèles sont scriptées en qualification et le modèle Android est une démonstration. Cette CI ne remplace donc pas une mission réussie par Claude, Codex ou un autre modèle connecté.

## 6. Rapport natif conservé : échec inchangé

Le [JSON Codex original](runs/2026-12-07/i03/codex-file-first.json) conserve exactement les mêmes octets : SHA-256 `39e8b7a84680c76161790907106623e3b52e6be22bcf1f3fc59dde7f12618b37`. Il reste rattaché à la source `a3fd0f1cba69411f7534fbce0a786b098eea038d`.

Le [résultat du nouveau vérificateur](runs/2026-12-08/report-reception/i03-native-report-verification.json), obtenu depuis la version publiée, est **`consistent-failure`**, avec **7 fichiers source concordants sur 7** et les deux niveaux d'empreintes vérifiés. Il conserve **1 tentative, 0 appel réussi, 0 action d'outil**, aucun fichier produit et une consommation inconnue. La cause native reste `permission_denied`.

Cette vérification est une lecture hors ligne de la tentative antérieure. Elle n'est ni une nouvelle tentative ni un premier succès. La prochaine preuve utile reste le rapport original Claude annoncé sur GitHub, suivi du parcours devis après un premier succès établi. La voix et les comparaisons de modèles restent à qualifier.

L’[audit des dépendances du ticket nº 87](https://github.com/smokersklubs-dot/grok-sklubs/issues/87) reste ouvert. Cette livraison ne modifie aucune version de dépendance et ne clôture pas cet audit ; ses alertes demandent leur qualification et leur correction dédiées. Les validations de cette livraison ne démontrent pas l’absence de tout autre bug.
