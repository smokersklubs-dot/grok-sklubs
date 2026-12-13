# Audit des erreurs et de l'interface — 7 décembre 2026

## Objet et périmètre

L'utilisateur a demandé de rechercher les erreurs, les bugs d'affichage et les boutons défaillants de SKLUBOT, pendant le raccordement du laboratoire à son installation Claude Code. Cette livraison corrige les défauts confirmés dans les conversations, les réglages, les actions serveur et les contrôles partagés.

Le travail reste dans la [PR #54](https://github.com/smokersklubs-dot/grok-sklubs/pull/54), en brouillon. Les modifications ne constituent ni une fusion dans `main`, ni un déploiement. Les résultats des nouvelles exécutions CI et leurs liens sont tenus à jour dans la description de cette PR ; le statut d'un ancien commit ne valide pas automatiquement une version plus récente.

Les tests utilisent les composants de l'application et des réponses API ou modèle explicitement simulées. Les tests de routes utilisent la véritable base de qualification temporaire. Aucun compte de production n'est modifié et aucune connexion fournisseur réelle n'est consommée par ces tests.

## 1. Actions serveur

### Clé collée lors de la modification d'un message

**Reproduction :** éditer un message en y collant une fausse clé reconnue par le détecteur. L'envoi normal filtrait déjà ce contenu, mais la route de modification l'enregistrait sans passer par le même filtre. Le secret pouvait rester en clair dans le message et l'historique stockés.

**Correction :** la route applique désormais `pastedsecrets` avant l'écriture et propose la carte du coffre dans le fil concerné. Le masquage de dernier recours protégeait déjà les appels aux fournisseurs : cet audit n'établit pas une fuite vers un fournisseur.

**Preuve :** le test de régression a échoué avant correction puis réussi après. Il contrôle le texte retourné, les lignes, l'historique, les requêtes adressées au fournisseur simulé et la présence de la carte dans le bon fil.

Sources : [route de modification](../../server/src/messageactionroutes.ts), [régression des messages](../../server/test/turn-cards.test.ts), [tests du masquage](../../server/test/secret-masking.test.ts).

### Entrée JSON invalide

Trois actions renvoyaient une erreur HTTP 500 pour un corps JSON `null` : modifier un message, ouvrir une conversation parallèle et régler la conservation de l'historique. Elles utilisent maintenant le lecteur de corps commun, qui refuse la requête avec HTTP 400. La régression vérifie également l'absence de modification partielle de la conversation.

Sources : [actions de conversation](../../server/src/convshareroutes.ts), [confort de discussion](../../server/src/chatcomfortroutes.ts), [régression des requêtes invalides](../../server/test/comfort-wave7.test.ts).

## 2. Compte, e-mail et récupération

| Défaut confirmé | Comportement corrigé |
| --- | --- |
| Changement d'e-mail impossible avec la double authentification : le serveur exigeait un code que le formulaire ne pouvait pas envoyer. | Le formulaire affiche le champ requis et transmet le code. Le GET fournit le statut 2FA ; les contrôles du POST restent appliqués. |
| Une erreur de chargement faisait disparaître la rubrique e-mail. | Un message et un bouton de reprise restent visibles. |
| Un rafraîchissement raté après une sauvegarde réussie effaçait le résultat connu. | Le formulaire conserve les informations disponibles et permet de recharger. |
| Une panne réseau de récupération était présentée comme une absence de SMTP ou un lien expiré. | L'erreur de connexion est distinguée de l'état réel du service ou du lien, avec reprise. |
| Les erreurs de chargement SMTP étaient toutes assimilées à un refus d'accès. | Seul HTTP 403 masque la rubrique ; les autres erreurs restent récupérables. Le port est validé et les champs sont verrouillés pendant la sauvegarde. |
| React StrictMode pouvait déclencher deux consommations du même lien de confirmation d'e-mail. | Une seule requête est partagée pour le jeton ; une réponse périmée ne remplace pas l'état courant. |
| La préparation de la double authentification pouvait créer deux secrets sous React StrictMode. | Le composant partage une seule demande de préparation et ignore les réponses après son démontage. |
| Activer ou désactiver la double authentification laissait le formulaire e-mail avec l'ancien statut. | Le champ de code et son caractère obligatoire sont immédiatement actualisés, sans perdre la saisie. |
| Le rejeu des effets sous React StrictMode révoquait le lien de téléchargement des codes de secours. | Chaque montage de l'effet crée son propre lien et nettoie ce lien ; le test contrôle le téléchargement et le contenu du fichier. |
| Le long bouton de reprise des réglages SMTP ne pouvait pas revenir à la ligne sur un écran étroit. | Il s'adapte à la largeur disponible et à son texte ; la régression SMTP/récupération couvre 360 et 390 px sans masquer les débordements. |

Sources : [interface du compte](../../web/src/components/AccountRecovery.tsx), [double authentification](../../web/src/components/TwoFactor.tsx), [réglages](../../web/src/components/AppSettings.tsx), [route e-mail](../../server/src/accountmail.ts), [test serveur du compte](../../server/test/account-mail.test.ts).

## 3. Connexions et réglages des modèles

| Défaut confirmé | Comportement corrigé |
| --- | --- |
| Fermer la fenêtre OpenRouter pouvait laisser le bouton en attente. | La fermeture libère le contrôle. Une réponse de préparation tardive ne redirige plus la page principale après l'annulation. |
| Passer de Modifier le fournisseur A à Modifier le fournisseur B conservait les champs de A. | Le formulaire possède une instance correspondant au fournisseur sélectionné. |
| Une erreur du contrôle de modèle faisait disparaître son résultat. | L'échec reste visible avec une nouvelle tentative possible. |
| Une sauvegarde de réglages refusée laissait plusieurs valeurs affichées comme modifiées. | L'ensemble des réglages précédents est rétabli. Les contrôles sont verrouillés pendant la requête ; un modèle de secours indisponible ne peut pas être ajouté. |

Sources : [OpenRouter](../../web/src/components/OpenRouterConnect.tsx), [fournisseurs](../../web/src/components/SecretsFilesProviders.tsx), [diagnostic](../../web/src/components/ModelHealth.tsx), [fiabilité](../../web/src/components/Reliability.tsx).

## 4. Conversations, envoi et brouillons

| Défaut confirmé | Comportement corrigé |
| --- | --- |
| Une réponse réseau effaçait le nouveau brouillon tapé pendant l'envoi précédent dans une conversation côte à côte. | Seul le texte effectivement envoyé est effacé, si le champ contient toujours ce texte. |
| Entrée ou des activations rapprochées pouvaient lancer plusieurs envois concurrents. | Un verrou immédiat complète l'état visuel du bouton. |
| La création d'une conversation parallèle pouvait écraser les panneaux ouverts entre la demande et sa réponse. | La liste courante des panneaux est utilisée au moment de la réponse. |
| L'état d'envoi ou une erreur du bot A pouvait apparaître sur le bot B. | Le compositeur est lié au bot et à la génération de sa conversation. |
| Une réponse tardive après réinitialisation pouvait effacer le brouillon ou les pièces jointes du nouveau fil. | Le compte et les générations du bot et du fil sont vérifiés avant d'appliquer la réponse. |
| Une action de réinitialisation était proposée à une personne qui n'était pas propriétaire d'un bot partagé. | L'action est proposée au propriétaire ; les contrôles serveur restent en place. |

Sources : [saisie](../../web/src/components/Composer.tsx), [vue principale](../../web/src/components/ChatView.tsx), [discussion latérale](../../web/src/components/SideChat.tsx), [discussion parallèle](../../web/src/components/ParallelChat.tsx).

## 5. État de mémoire des messages

Le bouton « Ne pas retenir » repartait de l'état faux à chaque montage. Après un rechargement, un message déjà exclu de la mémoire apparaissait inclus ; le premier clic pouvait renvoyer une exclusion au lieu de la retirer.

La lecture des exclusions est maintenant partagée par compte, bot et génération. Le contrôle utilise l'état réellement renvoyé par le serveur, bloque les doubles modifications et permet une reprise après erreur. Une réponse d'une ancienne génération ne modifie pas la conversation courante. Une lecture inconnue ne déclenche pas une bascule supposée.

Sources : [menu de message](../../web/src/components/MessageMore.tsx), [état partagé des exclusions](../../web/src/lib/messageMemory.ts).

## 6. Boutons communs et navigation au clavier

La bascule de la barre latérale agit désormais sur le tiroir en mode mobile. L'ouverture transfère le focus, le clavier reste dans le tiroir ouvert, Échap le ferme et le focus revient à l'élément précédent.

Deux défauts de retour d'action sont corrigés dans les contrôles communs : une copie refusée par le navigateur affiche une explication même sans gestionnaire particulier, et une confirmation dont la promesse échoue affiche une erreur puis rend le bouton utilisable. L'échec n'est plus une promesse rejetée sans traitement.

Les fenêtres choisissent un contrôle visible et disponible pour leur focus initial. Elles ignorent les champs masqués, les contrôles désactivés et les zones inertes. Une fenêtre temporairement dépourvue de contrôle actif conserve le focus avec Tab et Maj+Tab, au lieu de laisser le clavier atteindre l'interface derrière elle. Le focus est restauré à la fermeture.

Sources : [navigation](../../web/src/components/Sidebar.tsx), [état de navigation](../../web/src/store.ts), [contrôles partagés](../../web/src/components/ui.tsx).

Le tableau de consommation par modèle et par clé expose aussi une région nommée, accessible au clavier. Sur petit écran, ses colonnes conservent leur largeur lisible ; les flèches permettent d'atteindre les dernières colonnes et Tab permet de quitter le tableau.

## 7. Preuves et campagne de vérification

### Régressions fonctionnelles

- [Réglages et récupération](../../web/scripts/settings-recovery.test.mjs) : erreurs réseau, reprise, 2FA, popup fermé, lien à usage unique, fournisseur sélectionné et sauvegarde refusée. Captures originales des formulaires à 390 et 1440 px, en clair et sombre.
- [Conversations et navigation](../../web/scripts/chat-navigation-reliability.test.mjs) : brouillons conservés, soumissions concurrentes, réponses tardives, tiroir mobile et état mémoire. Captures de discussion parallèle à 1440 px et de conversation mobile à 390 px, en clair et sombre. Les discussions côte à côte sont volontairement masquées par le produit sous 1100 px.
- [Contrôles communs](../../web/scripts/ui-controls.test.mjs) : copie refusée, confirmation échouée puis réussie, champs cachés, clavier et retour de focus.

Les captures de ces tests montrent des composants réels avec des données de test. Elles ne constituent pas une preuve d'exécution de l'application de production avec un modèle réel.

Les [quinze captures originales du job réussi](runs/2026-12-07/ui/README.md) sont conservées avec leur provenance et leurs empreintes. Au commit `9cd431f`, ce job a réussi ses 25 tests, sans échec, annulation ni test ignoré. Les captures ont été examinées visuellement ; les états montrés à 390 et 1440 px restent lisibles. Le résultat du correctif et de la régression supplémentaires à 360 px est suivi dans la CI de leur propre commit et dans la PR ; cette archive ne remplace pas leur validation.

### Affichage et accessibilité

Le [contrôle responsive](../../web/scripts/check-responsive.mjs) couvre les largeurs 360, 390, 768 et 1440 px, les débordements horizontaux, les extrémités de listes et les erreurs JavaScript. Les sections manquantes de la galerie ont été ajoutées : bandeaux, états vides, incidents, groupes de modèles, masquage et centre d'évaluation. Le [contrôle d'accessibilité](../../web/scripts/check-a11y.mjs) utilise la même liste de scénarios à 390 px.

La première campagne de toute la galerie a signalé quatre configurations du tableau de consommation, à 360 et 390 px. Le tableau défilait déjà dans `.table-wrap` ; aucun débordement de page n'était signalé. Le garde confondait les cellules internes défilables avec un contenu hors écran. La [règle corrigée](../../web/scripts/responsive-rule.mjs) vérifie que le cadre reste dans l'écran, que son défilement atteint les dernières cellules et qu'aucun ancêtre ne les coupe, avant d'autoriser ce cas. La [régression Chromium](../../web/scripts/usage-keys-responsive.test.mjs) vérifie les flèches, la sortie par Tab, les deux langues/thèmes et le rejet des vrais débordements cachés. L'accessibilité et le responsive s'exécutent désormais tous les deux, même si l'un échoue ; chaque échec continue de faire échouer le job.

La liste contient 161 scénarios répartis dans 51 sections. Au commit `0e0a444`, le [job navigateur complet](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47867799649/job/146799713804) a réussi les 644 contrôles de largeur et les 161 contrôles d'accessibilité à 390 px. Le job de qualification a également réussi ses 27 tests, dont les régressions de défilement au clavier. Ces contrôles ne constituent pas une certification générale d'accessibilité.

L'[artefact responsive de cette exécution](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47867799649/artifacts/16082053292) contient 28 captures. L'échantillon examiné des groupes sur mobile et de l'évaluation sur mobile et ordinateur ne présente pas de chevauchement ni de débordement visible. Les captures du centre d'évaluation montrent son état sans rapport ; celles de la section « masquage » cadrent surtout la liste des fournisseurs et ne démontrent pas le rendu des règles hors cadre. Le globe affiché à la place du favicon `example.com` vient d'une ressource de galerie non simulée ; ces tests ne valident pas le service réel de favicon.

La campagne locale ciblée a réussi ses 238 tests, sans échec, annulation ni test ignoré. Les 106 vérifications de contraste en clair et sombre, les contrôles de types, la compilation web et les gardes de taille, de langues et de documentation ont également réussi. Ces résultats locaux ne remplacent pas l'exécution des nouvelles régressions dans Chromium en CI.

Le job `qualification` exécute les nouvelles régressions dans Chromium et conserve les captures dans `qualification-evidence`. Le job `web-browser` conserve également un échantillon de captures dans `ui-audit-responsive`. Les autres contrôles existants restent exécutés : types, compilation, langues, contrastes, tailles des fichiers, liens de documentation, tests web, serveur, mobile et prérequis Docker.

### Défauts des tests CI corrigés

Le garde d'isolation des bases ne reconnaissait pas l'affectation de `DATA_DIR` par `Object.assign`. L'affectation est maintenant explicite avant les imports ; le garde n'a pas été affaibli.

Le scénario de compaction utilisait un seuil fixe devenu incompatible avec la taille du prompt système et des descriptions d'outils. La limite du faux fournisseur est maintenant calibrée une seule fois puis reste identique pour la reprise. Le test exige effectivement une première requête trop longue, une compaction, une seule nouvelle tentative sous la même limite et le même modèle. Le code de production de compaction n'a pas été modifié.

La [campagne `1087e05`](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47898570531/job/146908576889) a révélé une fragilité du contrôle de reprise des animations après désactivation du mouvement réduit : 287 tests web ont réussi et un a échoué, avant l'exécution des tests serveur. Il exigeait plus de dix callbacks d'animation dans une seconde fixe et pouvait ignorer l'échec de l'attente du nouvel état. Le sous-test a duré 9,784 s, moins que le signal audio de 12 s : son expiration n'explique pas cet échec. Le journal ne permet pas de conclure à un défaut du produit, et la relecture des abonnements n'en a pas identifié.

Le [contrôle des personnages](../../web/scripts/character-live.test.mjs) attend maintenant strictement la préférence appliquée et observe plus de dix callbacks de la boucle de parole dans un délai borné de cinq secondes. Un compteur dédié évite de compter les animations de l'éditeur ; le polling numérique ne crée pas lui-même de callbacks d'animation. Un dépassement affiche les compteurs et les états observés, puis fait échouer le test. Les assertions de zéro callback, zéro animation et zéro timer pendant le mouvement réduit restent présentes. Le code de production n'est pas modifié pour ce point ; la nouvelle exécution Chromium doit confirmer le correctif du test.

Le lancement du rendu vidéo pouvait utiliser un script `chromium` qui réexécutait son propre nom, après avoir été placé en tête du `PATH`. Une reproduction ciblée a confirmé la boucle et l'absence de lancement du vrai exécutable. La fixture résout désormais le navigateur en chemin absolu avant de créer ce script et cite ce chemin correctement. Les assertions sur les deux MP4, leurs dimensions, leur cadence, leur durée, leur son et la couverture sont conservées.

### Prérequis des tests vidéo et tactiles

Une campagne serveur complète a réussi 2 287 tests et en a ignoré quatre ; sa suite web a réussi 284 tests et en a ignoré deux. Ces exclusions venaient de NumPy/module Python `websocket` absents ou d'outils préparés trop tard pour les tests web. Le workflow prépare désormais FFmpeg et l'image des ordinateurs avant les tests web. Un environnement Python dédié, basé sur les paquets système, est partagé par les appels `python3` et le rendu Studio ; ses imports sont vérifiés avec le même mode isolé `-I` que les tests. Les assertions sont conservées.

Au commit `0e0a444`, les six anciens tests ignorés ont tous été exécutés : cinq ont réussi, et l'export vidéo a échoué au démarrage de Chromium. La suite web a réussi 288 tests sur 288 ; le serveur a réussi 2 290 tests sur 2 291, sans aucun test ignoré. Cette exécution a permis de découvrir le défaut du lanceur décrit ci-dessus. La validation de la correction et les résultats de la dernière tête sont suivis dans la CI et la PR ; cette exécution intermédiaire n'est pas déclarée entièrement réussie.

### Qualification des exports vidéo

Au commit `c5c6178`, le démarrage du navigateur était corrigé, mais les deux exports échouaient au chargement du MP4. Le [diagnostic exact](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47885486563/job/146861326867) a identifié le prérequis manquant : le Chromium 158.0.8127.0 du runner ne prenait pas en charge H.264/AAC. Les quatre chargements vidéo, avec et sans audio, par chemin normal ou lien de descripteur, échouaient avec `DEMUXER_ERROR_NO_SUPPORTED_STREAMS`. Les noms, types, tailles et premiers octets étaient corrects ; les deux PNG témoins passaient. Les liens de descripteurs n'étaient donc pas la cause du blocage constaté.

La fixture accepte désormais un navigateur explicite via `STUDIO_E2E_BROWSER`, et la CI sélectionne Google Chrome. Un choix défini mais vide, absent, non exécutable ou échouant à `--version` provoque une erreur, sans repli ni test ignoré. Le renderer, les médias, les codecs de sortie, les délais de rendu et les assertions restent conservés.

La [qualification ciblée complète](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47889490801/job/146875524630), au commit de diagnostic `b1b0eed`, a réussi ses quatre tests sans aucun test ignoré, avec Google Chrome 158.0.8127.88. Elle a produit et contrôlé les deux fichiers :

| Export | Dimensions | Cadence | Durée | Taille | Volume intégré | Crête réelle |
| --- | --- | --- | --- | --- | --- | --- |
| YouTube | 1 920 × 1 080 | 30 images/s | 7,87 s | 9,96 Mo | −14,01 LUFS | −1,55 dBTP |
| TikTok | 1 080 × 1 920 | 30 images/s | 7,87 s | 9,82 Mo | −14,01 LUFS | −1,55 dBTP |

Le test vérifie aussi la bibliothèque du bot et la couverture JPEG. Ces exports utilisent des médias synthétiques et un Whisper simulé ; ils ne constituent pas une mission effectuée par un modèle réel.

Un [contrôle indépendant dans l'image Docker SKLUBOT](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47889490801/job/146875524741), reconstruite depuis le même checkout, a également réussi : H.264 en 1 280 × 720, AAC, durée 2,022 s, cinq positions de pixels et cinq fenêtres audio conformes. Il utilise le Chromium Debian de l'image, distinct du navigateur hôte. Ce contrôle est désormais exécuté par la CI principale. Le script borne ses commandes médias et supprime uniquement son propre conteneur, identifié par un fichier CID privé, y compris si le client Docker expire.

La [campagne complète au commit `4ac32f0`](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47892793587/job/146887940642) a confirmé le contrôle Docker et les 288 tests web. Le serveur a réussi 2 292 tests, sans échec d'assertion ni test ignoré, mais un scénario a été annulé : Node a interrompu le fichier Studio après 120 001 ms, avant les mesures des MP4. Le navigateur, le montage et le nettoyage avaient réussi ; ce journal n'établit pas à lui seul la cause de la lenteur.

La CI exécute désormais ce fichier après tous les autres fichiers serveur, avec le même exécuteur `tsx`, les mêmes prérequis, assertions et limite de 120 secondes. Cette séparation permet de vérifier l'hypothèse de contention avec les autres tests. Chaque fichier de l'inventaire reste exécuté une fois ; les deux groupes sont lancés même si le premier échoue, et un résultat non nul de l'un des groupes fait échouer l'étape. Le résultat de cette intégration est suivi dans la PR.

### Application Android

Le [parcours sur émulateur au commit `c5c6178`](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47873495430/job/146847175857) a réussi après une relance ciblée : la première tentative avait reçu une archive NDK invalide et n'avait pas atteint les scénarios. La deuxième a construit et vérifié l'APK, puis réussi quatre parcours Maestro et huit contrôles récapitulatifs, sans crash ni blocage détecté dans le journal système. Le modèle utilisé par cette recette est celui de démonstration ; aucune publication Android n'a été effectuée.

L'échantillon de six captures examiné ne montre pas de chevauchement ni de bouton principal coupé. Il concerne l'émulateur, le thème clair et l'interface française. L'application est configurée en portrait ; la capture nommée « paysage » reste en 1 080 × 2 400 et ne démontre pas une mise en page paysage. La dernière rangée de langues de la connexion est partiellement hors cadre, avec un défilement visible : cette image seule ne permet pas de conclure à son inaccessibilité.

### Limites du poste local

La campagne serveur complète n'a pas pu être validée sur ce poste : Chromium et Docker manquent, certaines sockets et l'inspection des interfaces réseau sont refusées, et GPG ne peut pas démarrer son agent. Les campagnes interrompues ne sont pas déclarées réussies. Les suites ciblées et les contrôles de types sont exécutables localement ; la suite complète doit être confirmée dans la CI équipée.

## 8. Qualification Claude et limites restantes

Le lanceur isolé accepte désormais Claude Code en plus de Codex, avec un prompt temporaire, des outils natifs désactivés, des événements nettoyés et des compteurs de tokens validés. Le coût effectivement facturé reste inconnu. Le [premier lancement sur le PC](../intelligence/CLAUDE-FIRST-RUN.md) nécessite Claude Code 2.1.248 ou supérieur et sa connexion fonctionnelle.

La première mission réussie avec le véritable Claude du PC reste à exécuter. La tentative de connexion au navigateur local a expiré ; le navigateur distant ne peut pas atteindre le serveur local de développement. Les régressions d'interface passent donc par l'environnement de CI.

Cet audit ne prouve pas l'absence absolue de défaut. Les comptes externes réels, la voix et ses interruptions, les appareils physiques, la facturation effective et le comportement sous charge de production nécessitent des vérifications dans leurs environnements. Les composants et états couverts, les erreurs corrigées et les preuves disponibles sont explicités ci-dessus pour permettre une recette reproductible.
