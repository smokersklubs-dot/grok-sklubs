# Balayage ligne par ligne : AUDIT-TIMON + cahier `10-timon.md`

Date : 29/11/2026. Lecture seule : aucun code, test ou document existant n'a été modifié. Les tests n'ont pas été relancés. Timon est sous licence AGPL : je n'ai lu que l'audit, le cahier `docs/cleanroom/10-timon.md` et le code de Sklubot. Aucun code de Timon n'a été cherché ni ouvert.

**Résumé.** J'ai relu une par une :

- les **95 lignes** du tableau de `AUDIT-TIMON.md` marquées PARTIEL (66) ou MANQUANT (29) : **70 FAIT, 24 PARTIEL, 1 MANQUE, 0 ÉCARTÉ** ;
- les **115 exigences** du cahier `10-timon.md` marquées PARTIEL (82) ou MANQUANT (33) : **77 FAIT, 35 PARTIEL, 2 MANQUE, 1 ÉCARTÉ**.

Total : **210 points vérifiés → 147 FAIT, 59 PARTIEL, 3 MANQUE, 1 ÉCARTÉ.** Beaucoup de points du cahier disent la même chose qu'une ligne de l'audit : une fois les doublons réunis, il reste **42 sujets** dans le tableau ci-dessous.

J'ai aussi relu la liste « À faire » (30 points) et les 12 « Écarts » de l'audit : tous sont faits, sauf les restes notés dans le tableau (raccourci Ctrl+Entrée, lien « modifier à la source », dessin de l'organigramme).

En clair : les trois grandes familles que l'audit voulait reprendre sont dans le code — conduite du tour (note glissée, file visible, ↑, Répondre, jauge, Compacter), fiabilité sans personne (délais, relances, disjoncteurs gardés en base, quota revérifié), transparence (« Ce que reçoit ce bot », journal réseau, script montré sur la carte). Le tableau de travail complet (T1 à T12) existe aussi. Ce qui reste est surtout du confort, plus un groupe de garde-fous techniques du cahier (T91 à T129) que l'audit lui-même marquait « non vérifié ».

## 1. Ce qui manque encore

Repères : « n° 31 » = ligne du tableau de l'audit ; « T28 » = exigence du cahier.

| Repère | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| n° 33, T28 (fin) | Corriger toi-même un fichier du bot dans l'appli | Voir et télécharger les fichiers (`server/src/routes.ts:1659-1770`), aperçus (`officepreview.ts`, `OfficeView.tsx`) | **Fait 29/11/2026 (lot plateforme, voir docs/COUVERTURE.md)** — avant : Tout : pas d'éditeur, pas de bouton Enregistrer. **MANQUE** | oui | M |
| n° 31, T128 | Ranger les fichiers du bot (créer, renommer, déplacer, supprimer) | Liste, téléchargement, aperçu ; dossier d'équipe en lecture (`routes.ts:1678-1684`) | Aucune route pour renommer, déplacer, créer ou supprimer un fichier du bot depuis l'appli ; pas de « Copier le chemin » | oui | M |
| n° 30, T28 | Galerie ← → dans un dossier | Aperçu Word, Excel, PowerPoint, CSV entier (`officepreview.ts`, test `comfort-wave7.test.ts`) | **Fait 29/11/2026 (lot plateforme, voir docs/COUVERTURE.md)** — avant : Pas de passage au fichier suivant / précédent dans l'aperçu | peu | S |
| n° 120, T42 | Jauge « il te reste X % de ton abonnement » | Limite d'abonnement affichée une fois atteinte (`sublimitview.ts`, `SubLimit.tsx`), quota revérifié toutes les 2 min (`agent/quotaprobe.ts`), crédit restant OpenRouter avec « inconnu » distinct de zéro (`providercredit.ts`) | Aucune lecture du quota restant d'un abonnement Claude ou ChatGPT avant qu'il soit épuisé ; pas de jauge par compte | oui | M |
| T122 | Brouillon gardé | Brouillon par bot dans la page (`web/src/store.ts`, `Composer.tsx`) | Perdu si la page est rechargée ; un seul brouillon par bot (pas par conversation) ; fichiers déposés en attente non gardés | oui | S |
| n° 1, T17 | Choisir au clavier « maintenant » ou « après » | Entrée = note lue à l'étape suivante, avec accusé « Noté » (`agent/steering.ts`, `fr.ts` `composer.noted`) ; « /apres » tapé = après le tour (`agent/sidequestion.ts`) ; file visible avec « Envoyer maintenant / Retirer » (`QueuedNotes.tsx`) | Pas de raccourci Ctrl+Entrée (`Composer.tsx:435` ne connaît qu'Entrée), pas de réglage d'inversion, pas de rappel des deux gestes dans la zone de saisie | peu | S |
| n° 21, T32, T123 | Dire ce qui se passe quand on change de modèle | Modèle par conversation avec message « Cette conversation utilise maintenant… » (`ComposerMeta.tsx`, `convs.ts`) ; bascule de secours écrite dans le chat (`loop.ts:454, 993`) | Rien ne dit ce que le nouveau modèle a reçu (tout, un résumé, la fin). Un modèle demandé qui ne peut pas tourner est ignoré sans avis (`agent/workmodel.ts:18`) | peu | S |
| n° 57, T49 | « Ce que reçoit ce bot » : corriger à la source | Écran avec les morceaux dans l'ordre, ouvrables, avec leur taille (`agent/promptview.ts`, `MemoryInsight.tsx`, test `memory-l137.test.ts`) | Pas de lien « modifier ici » qui mène au réglage d'où vient chaque morceau | oui | S |
| n° 55, T48 | Organigramme dessiné | Règle « qui peut demander à qui » : libre ou hiérarchie par section avec chef (`agent/askrules.ts`, `TeamAskPolicy.tsx`, test `wave6-loop.test.ts`) ; glisser un bot dans une section (`Sidebar.tsx:106-151`) | Pas de dessin de l'équipe ; pas de « glisser un bot sur un autre pour qu'il en dépende » | peu | M |
| n° 53, T51 | Exporter / importer un bot complet | Fichier d'un bot : identité, apparence, consignes, style, notes, compétences (`botfile.ts`) ; corbeille qui garde aussi les routines (`bottrash.ts`) | Le fichier d'export ne porte pas les routines ; l'import crée toujours un nouveau bot (pas de choix « mettre à jour / ignorer ») | peu | S |
| n° 28 | Une discussion à côté d'une autre page | Discussions côte à côte dans la vue Chat, grille 2×2 (`SideChat.tsx`, `App.tsx:145`) | Pas de chat à côté du tableau de travail ou des fichiers (seulement en vue Chat) | peu | S |
| n° 19 | `/skill` replié dans la bulle | `/skill nom` marche (`ComposerSlash.tsx`) | Pas de ligne repliée « Compétence /nom » dans le message | non | S |
| n° 70 | Revoir un secret 30 s après mot de passe | Œil pour voir ce qu'on tape (`VaultSection.tsx:108`) | Une valeur enregistrée n'est jamais réaffichée. C'est un choix de prudence, pas un oubli | peu | S |
| n° 76 | Une routine n'a que les applis qu'on lui donne | Applis choisies par bot ; plancher des routines (`routinefloor.ts`) | Une routine garde toutes les applis de son bot : pas de liste par routine | peu | S |
| n° 84, T66 (fin) | Fait vu plusieurs fois → proposé comme règle d'équipe | Bilan de la semaine qui propose des règles à partir des échecs répétés (`agent/worklessons.ts`) ; mémoire d'équipe (`teammemory.ts`) | Pas de proposition « ce fait revient chez plusieurs bots, en faire une règle d'équipe ? » | peu | M |
| n° 89, n° 90, T69 | Idées de nuit et note des projets | Récapitulatif de tous les bots avec les projets laissés de côté depuis 14 jours (`globalrecap.ts`, outil `global_recap`) ; idées et carnet (`ideas.ts`, `workboard.ts`) | Pas de passe de nuit qui propose des pistes à valider ; pas de note « potentiel / avancement » qui signale le projet presque fini | oui | M |
| n° 91, T85 | Effacer la mémoire après N jours | Durée de garde de l'historique réglable (`HistoryRetention.tsx`, `chatcomfortroutes.ts:98`) ; corbeille de notes 30 jours | Pas de durée de garde réglable pour les notes de mémoire | peu | S |
| n° 96 | Poids d'une compétence affiché | Taille montrée pour les compétences importées trop longues et pour les versions (`SkillsLibrary.tsx:84-90`, `SkillHealth.tsx`) | Pas de poids affiché pour chaque compétence, pas de conseil « écris une description qui déclenche » | non | S |
| n° 97 | Outils pré-autorisés par compétence | Créer, lire, modifier, portées, verrou (`skillhealth.ts`) | Aucune pré-autorisation d'outils par compétence (rien trouvé) | non | S |
| n° 101, T9 | Plan de tâches à valider sur un écran | Carte de plan : tâches à garder, bot ou rôle, priorité, dépendances, « Mettre sur le tableau » (`boardplan.ts`, `BoardPlan.tsx`) | Pas de choix « cette conversation / une nouvelle » ni d'un modèle par groupe de tâches (dit aussi dans `A-FAIRE.md` L163) | peu | S |
| n° 105 | Cause système à part sur la tâche | Une note sur la tâche bloquée (`workboard.ts:526`) ; pastille de cause sur le bot (`stopcause.ts`) | Un seul champ : « bloquée par le travail » et « arrêtée par le quota » ne sont pas séparés sur la carte de tâche | peu | S |
| n° 116 | Le bot teste un déclencheur | Routines créées par le bot ; « Envoyer un exemple » côté propriétaire (`hooktrust.ts`) | Pas d'outil du bot pour tester à blanc (les automatisations sans IA sont réservées au propriétaire, exprès : `automations.ts`) | non | S |
| n° 141 | Widgets déplaçables | Thèmes (`botthemes.ts`, `customtheme.ts`), dispositions de discussions enregistrées (`chatlayouts.ts`) | Pas de widgets ni d'îlots déplaçables (l'audit dit « faible valeur ») | non | L |
| n° 144, T114 | Droits par personne et par écran | Espaces d'équipe avec propriétaire / administrateur / membre (`workspaces.ts`, test `wave6-workspaces.test.ts`) | Pas de groupes ni de droits réglés page par page | peu | L |
| n° 148 | Piloter un bot par programme | API : envoyer, lire, attendre la réponse, donner une tâche (`botapi.ts:362-371`) | Pas de « redresser le tour » ni « arrêter » par l'API ; pas de commande en ligne | non | S |
| T5 | Issue d'une idée et petite note publique | Idées avec urgence et avancement, événement « idée réglée » (`workboard.ts:398`) | Pas d'issue (corrigé, refusé, doublon…) ni de note pour la personne qui a signalé. **MANQUE** | peu | S |
| T93 | Dossier de travail disparu | — | Rien trouvé qui refuse le lancement en nommant le dossier manquant. **MANQUE** (peu probable chez Sklubot : chaque bot a son ordinateur) | non | S |
| T91 | Plafond global de travaux en même temps | 3 tâches par bot (`agent/lanes.ts:28`), plafond d'ordinateurs allumés (`linux.ts`), heures d'ordinateur (`computerhours.ts`) | Pas de plafond global ni de seuil « machine chargée à 90 % : rien de nouveau » | non | M |
| T92 | Ménager la machine le jour, plus large la nuit | Mémoire et processeurs fixes par ordinateur de bot | Pas de profil jour / nuit, pas d'alerte « mémoire presque pleine » | non | M |
| T94 | Trace lisible quand le moteur meurt | Fin de la sortie d'erreur et code de sortie dans l'avis (`agent/engine.ts:895, 1000`), classement (`agent/engine-failure.ts`) | Pas de nettoyage des chemins personnels ; « introuvable » et « non exécutable » pas distingués | peu | S |
| T95 | Écarter un moteur qui ne produit rien | Disjoncteur par fournisseur 10 min (`agent/failures.ts:39`) | Pas de détection « fini en moins de 2 s sans rien produire, 3 fois de suite » | non | S |
| T96 | Réveil d'un bot refusé | Nouvel essai 20 s → 2 min (`failures.ts:39`) | Message pour un bot supprimé : non vérifié | non | S |
| T100 | Fichiers de données fermés aux autres | Le Docteur signale des droits trop larges (`doctor.ts`) ; sauvegardes en accès restreint | Les droits ne sont pas resserrés à chaque démarrage ; une clé lisible par d'autres n'est pas refusée | non | S |
| T102, T103 | Flux en direct borné, état « en préparation » | Flux avec battement ; « Préchauffage du moteur » (`enginewarmup.ts`, `EngineWarmup.tsx`) | Plafond de clients et rejeu borné non trouvés ; pas d'état « tour en préparation » par message | non | S |
| T104 | Chronologie détaillée d'un travail | Détail complet d'une étape (`stepdetail.ts`), journal « pourquoi ? » (`JournalWhy.tsx`), incidents | Pas de chronologie paginée et filtrable par travail | non | M |
| T105 | Réponse garantie entre bots | Délégation avec retour (`agent/team.ts`), disjoncteur en base (`agent/budgetstore.ts`) | « Une seule réponse, même après redémarrage » non vérifié | non | S |
| T110 | Secret demandé avec durée | Carte de secret, valeur jamais vue, liée à un hôte (`egress.ts`) | Pas de choix « une fois / pour ce travail / durable », pas de date de fin affichée | peu | S |
| T111 | Secret coupé en deux morceaux | Valeurs du coffre masquées, la plus longue d'abord, dès 4 caractères (`store.ts:854-864`) | Garde pour une valeur coupée entre deux fragments du flux : non trouvée | non | S |
| T115, T119 | Sessions glissantes, contrôle du nom d'hôte | Sessions hachées 30 jours, clés d'accès, double facteur, alerte nouvel appareil (`auth.ts`, `passkeys.ts`, `newdevice.ts`), contrôle d'origine (`routes.ts:488`) | Pas de prolongation glissante ; pas de contrôle du nom d'hôte (service derrière un proxy) | non | S |
| T127 | Supprimer un projet qui a des bots | Supprimer une section libère ses bots (`sectionroutes.ts:35-42`) | Pas de choix « supprimer les bots avec / les déplacer » | peu | S |
| T129 | Noms dans toutes les écritures | Nom nettoyé en une ligne (`displayname.ts`) | Pas de limite en octets, pas de fusion des formes Unicode équivalentes | non | S |
| T136, T137 | Messageries entrantes sûres, tickets → idées | Position de lecture Telegram gardée (`telegram.ts:106`), réessais (`channelretry.ts`), issues GitHub (`githubissues.ts`) | Pas de file durable « enregistré avant l'accusé » ; un ticket ne devient pas une idée du carnet | non | M |

Deux points restent « PARTIEL » sans rien à faire : **T125** (clavier, lecteur d'écran, petit écran : impossible à prouver par lecture de code, voir Doutes) et **T140** (consentement par moteur de dictée : sans objet, un seul moteur côté serveur).

## 2. Écarté exprès

| Élément | Raison (A-FAIRE.md § 4) |
|---|---|
| T109 « Je lance la commande moi-même » (coller la commande dans le terminal du projet) | « Terminal texte offert à l'utilisateur, widget de conteneurs, graphe git, fusion et copies de travail git (Timon T15) — Public développeur ; Sklubot montre l'écran du bot. » Sans terminal pour l'utilisateur, ce bouton n'a pas d'endroit où coller. |
| Tout code, texte, libellé ou nom de Timon | « AGPL et marques : seulement le cahier `10-timon.md`, en nos mots. » Respecté : les fichiers concernés portent la mention « clean room / ideas only ». |
| Comptes d'abonnement mis en commun (partie de n° 119 / T41) | Décision n° 5 du propriétaire (A-FAIRE § 5) encore ouverte ; le code écrit « jamais d'abonnement partagé » (`providerkeys.ts`). Les clés nommées par fournisseur, elles, sont faites. |

Les lignes NON REPRIS de l'audit (n° 42, 43, 44, 49, 79, 145, 146, 149) n'étaient pas dans le périmètre : elles restent exclues pour les raisons du § 4 de `A-FAIRE.md`.

## 3. Fait

### Lignes de l'audit (70)

- n° 2 ↑ pour rappeler ses messages → `web/src/lib/recall.ts`, `Composer.tsx:429`
- n° 3 Répondre à un message → `ReplyAction.tsx`, `lib/messagecopy.ts` (test `turn-cards.test.ts`)
- n° 5 Copier en Markdown → `MessageMore.tsx`
- n° 7 Pastille de cause d'arrêt → `server/src/stopcause.ts`, `SidebarStatus.tsx` (test `stop-cause.test.ts`)
- n° 9 Session du moteur perdue : avis + reprise des 30 derniers messages → `agent/session-rebuild.ts`
- n° 12 « Tout arrêter » qui rend compte et vide la file → `agent/stopcommand.ts`, `turncontrolroutes.ts:59` (test `turn-control.test.ts`). Les routines ne sont pas coupées par ce bouton : c'est la Pause qui le fait.
- n° 14 Grandes images réduites → `visionpayload.ts`, `agent/turnbudget.ts`
- n° 16 Carte-formulaire qui répond au bot → `agent/viewcard.ts`, `viewroutes.ts` (test `view-cards.test.ts`)
- n° 20 Favoris et modèle retiré grisé → `web/src/lib/modelfavs.ts`, `ComposerMeta.tsx`
- n° 22, 23 Jauge de contexte, Compacter, « voir le résumé » → `ComposerMeta.tsx`, `MemoryInsight.tsx`, `agent/compactplus.ts` (test `memory-context.test.ts`)
- n° 26 « Nouvel essai n/N » visible → `agent/loop.ts:981`, `agent/reliability.ts`
- n° 27 Discussions côte à côte, grille 2×2, dispositions → `SideChat.tsx`, `lib/chatlayouts.ts` (pas de 3×3)
- n° 29 Barre « qui travaille » → `SidebarStatus.tsx`
- n° 35 Console et réseau lisibles par le bot → `browser-devtools.ts` (test `browser-text.test.ts`)
- n° 36 « Montre-moi » avec secrets masqués, parcours rejouables → `teach.ts`, `teachmask.ts`, `agent/flowrecord.ts` (tests `security-lot1.test.ts`, `teach-app-mask.test.ts`)
- n° 37 Annoter une page / montrer sur l'écran → `PageComment.tsx`, `ShowOnScreen.tsx`, `ImageAnnotate.tsx` (test `page-comment.test.ts`) ; pas d'historique des annotations
- n° 46, 61, 63 Identité en documents, rôles partagés « Modifié / Rétablir », consignes globales → `botcare.ts`, `botcareroutes.ts` (test `botcare.test.ts`)
- n° 47 Photo d'avatar → `botphoto.ts`, `BotPhoto.tsx`
- n° 48 Personnage qui change selon l'état, animations réduites respectées → `Character.tsx`
- n° 51, 133 Corbeille des bots avec Restaurer → `bottrash.ts`, `BotLifecycle.tsx` (test `comfort-wave7.test.ts`)
- n° 56 Qui peut demander à qui → `agent/askrules.ts`
- n° 58 Ordre stable du prompt (cache) → `llm/cachelayout.ts` (test `lot2-cache-tools.test.ts`)
- n° 59 Note supprimée ⇒ conversation neuve proposée → `agent/memorykeep.ts:57` (test `teammemory-keep.test.ts`)
- n° 62 Le bot lit la doc de Sklubot → `agent/caretools.ts` (`docs_read`)
- n° 65 Script montré sur la carte, refus s'il change → `relayguard.ts` (test `relay-guard.test.ts`)
- n° 66 « Toujours » limité à la commande ou au fichier exact, liste retirables → `agent/scopedkeys.ts`, `ConversationGrants.tsx`
- n° 68 Compte à rebours, carte gardée → `agent/approval-wait.ts`, `Cards.tsx:95`, `InboxView.tsx`
- n° 69 Plusieurs questions, plan à cocher → `agent/richquestion.ts`, `boardplan.ts`
- n° 74 Journal réseau, alerte nouvel hôte → `netjournal.ts`, `BotEgress.tsx` (test `security-lot1.test.ts`)
- n° 75 Adresse MCP revérifiée → `connectorhealth.ts`
- n° 80 Appareil relié : accord demandé à chaque fois, alerte nouvel appareil → `fr.ts` `relay.intro`, `newdevice.ts`
- n° 81 Portées de mémoire (profil, projet, bot, site) → `agent/memoryplaces.ts`, `teammemory.ts`
- n° 83 Rangement quotidien annulable en un clic → `agent/memorytidy.ts`
- n° 87 Notes lisibles hors de l'appli (zip Markdown) → `notesarchive.ts`
- n° 88 Récapitulatif global pour le bot principal → `globalrecap.ts`, `agent/tools-recap.ts`
- n° 92 Fichiers annexes d'une compétence → `skillfiles.ts` (test `skill-files.test.ts`)
- n° 94, 95 Portées, exclusions, compteur de lectures → `skillhealth.ts` (test `skill-health.test.ts`)
- n° 98 Reprendre les compétences de Claude Code → `localimport.ts`
- n° 100, 102, 103, 104 Tâches durables, dépendances, pièces jointes, idées qui se ferment seules, retours groupés, tâche bloquée avec raison → `workboard.ts`, `WorkBoard.tsx` (test `workboard.test.ts`) ; compteur de relances en base → `migrations/022-bot-failures.ts`
- n° 107 Travail lourd à la remise à zéro du quota → `routinepacing.ts`
- n° 109 à 113 Webhooks : condition en mots, signature HMAC, rafales regroupées, « Envoyer un exemple », journal des refus, réponses claires → `hooktrust.ts`, `hookroutes.ts`, `agent/routinecondition.ts` (test `webhook-trust.test.ts`)
- n° 114, 115 Événements internes, webhooks sortants, routines sans IA → `internalevents.ts`, `outwebhooks.ts`, `automations.ts` (test `flows-automations.test.ts`)
- n° 119 Plusieurs clés nommées par fournisseur, choix par bot → `providerkeys.ts` (test `wave6-open.test.ts`)
- n° 123 Quota revérifié toutes les 2 min → `agent/quotaprobe.ts`
- n° 124, 125 Secours vérifié avant usage, bascule écrite dans le chat → `agent/backupmodels.ts`, `loop.ts:454, 993`
- n° 127, 128 Relance des tours, délai sur un modèle muet → `agent/failures.ts:253-274`, `llm/timeouts.ts` (test `core-timeouts.test.ts`)
- n° 129 Disjoncteur entre bots en base, aussi hors salons → `agent/budgetstore.ts` (test `turn-guards.test.ts`)
- n° 130 Démarrage sur disque en panne → `diskboot.ts`
- n° 131 Réponse tardive livrée seulement si utile → `agent/lateanswer.ts`
- n° 132 Récapitulatif trié pour le bot principal → `workboard.ts` `recapText`
- n° 134 Docteur → `doctor.ts`, `DoctorSection.tsx`
- n° 137, 139 Cloche avec archive, sons → `NotifyBell.tsx`, `notifyrules.ts`, `web/src/lib/sounds.ts`
- n° 142 Langues : 7 à 100 % (Timon en a 11) → `web/src/i18n/`, `server/src/lang/`, `docs/LANGUES.md`
- n° 147 Telegram complet → `telegramplus.ts`, `telegramsend.ts`, `telegramvoice.ts` (test `telegram-l76.test.ts`)

### Exigences du cahier (77)

- T1, T2, T3, T4, T6, T7, T8 → `workboard.ts`, `WorkBoard.tsx`, `docs/TABLEAU.md`
- T10, T11, T12 → `workboardroles.ts`, `BoardRoles.tsx` (test `workboard-roles.test.ts`)
- T18, T19, T20 → `lib/recall.ts`, `ReplyAction.tsx`, `MessageMore.tsx`
- T21, T30 → `stopcause.ts`, `SidebarStatus.tsx` · T24 → `agent/stopcommand.ts`, `agent/stoprecap.ts` · T25 → `agent/turnbudget.ts`
- T27 → `agent/viewcard.ts` · T29 → `SideChat.tsx` · T31 → `ComposerMeta.tsx`, `MemoryInsight.tsx` · T33 → `lib/modelfavs.ts`
- T35, T36, T37 → `llm/timeouts.ts`, `agent/failures.ts`, `routinepacing.ts` · T38 → `agent/budgetstore.ts` · T39 → `diskboot.ts` · T40 → `agent/lateanswer.ts`
- T41 → `providerkeys.ts` · T43, T44 → `agent/quotaprobe.ts`, `agent/backupmodels.ts`, `agent/sublimit.ts` · T45 → `routinepacing.ts` · T46 → `AiAccounts.tsx`, `ModelHealth.tsx`, `modelhealth.ts`
- T47, T53, T56 → `botcare.ts` · T50 → `bottrash.ts` · T54 → `botphoto.ts`, `Character.tsx` · T55 → `agent/caretools.ts`
- T58 → `relayguard.ts` · T59 → `agent/scopedkeys.ts` · T60 → `agent/approval-wait.ts`, `InboxView.tsx` · T63 → `netjournal.ts` · T64 → `connectorhealth.ts`
- T67 → `agent/memorykeep.ts` · T68 → `teammemory.ts`, `agent/memoryplaces.ts` · T70 → `notesarchive.ts`
- T72, T73 → `skillhealth.ts` · T74 → `teach.ts`, `teachmask.ts` · T75 → `PageComment.tsx`, `ShowOnScreen.tsx` · T76 → `browser-devtools.ts`
- T78 → `hooktrust.ts` · T79, T133, T134 → `automations.ts`, `internalevents.ts`, `outwebhooks.ts` (les scripts sont écrits par le propriétaire seul : plus strict que le cahier)
- T82 → `NotifyBell.tsx`, `notifyrules.ts` · T86 → 7 langues · T88, T143 → `doctor.ts`, `DoctorSection.tsx` · T90 → `botapi.ts`, Telegram complet
- T97 → `index.ts:150-162`, `agent/restartguard.ts` (arrêt en douceur 20 s ; pas de « second signal ») · T98 → `datalock.ts` (test `data-lock.test.ts`) · T99 → `migrations/index.ts:86-125` (3 copies gardées)
- T106 → `agent/askrules.ts` (mode hiérarchie par section) · T107 → `agent/delegatedask.ts` · T108 → `agent/richquestion.ts`
- T120 → `convsearch.ts` (période et bot) · T121 → `web/src/store.ts:537` (chargement par pages) · T124 → `agent/session-rebuild.ts` · T126 → `announcements.ts` · T130 → `sectionroutes.ts`, `askrules.ts` · T131 → `computer.ts`, `linux.ts`
- T135 → `routines.ts`, `routinepacing.ts`, `scheduler.ts` · T138 → `agent/memorysave.ts` · T139 → `skillfiles.ts`, `skillscan.ts`, `skillsgithub.ts` · T141 → `RealtimeVoice.tsx`, `voice/` · T142 → `backuparchive.ts`, `autobackup.ts`
- 29/11 chat et interface (idées seulement, code à nous) — T122 brouillon gardé (`web/src/lib/draftkeep.ts`) ; n° 28 / T29 deux conversations du même bot côte à côte, chacune dans sa voie (`web/src/components/ParallelChat.tsx`, `POST /bots/:id/parallel` dans `server/src/convshareroutes.ts`) ; supprimer / archiver / partager une conversation à la main (`server/src/convshare.ts`).

## 4. Doutes

- **Rien n'a été exécuté.** « Fait » veut dire : le fichier existe, son en-tête et le code lu font ce que dit la ligne, et un test porte ce nom. Je n'ai pas relancé les tests.
- **T125 (clavier, lecteur d'écran, petit écran)** : impossible à prouver en lisant le code. Il faudrait un essai à la main ou un audit d'accessibilité.
- **n° 124 (jamais de secours vers un moteur non installé)** : `backupmodels.ts` écarte un secours « pas configuré » ou en panne ; je n'ai pas trouvé de test qui nomme ce cas précis pour un moteur d'abonnement.
- **n° 59 / T67** : l'avis « conversation neuve » part quand une **note** est retirée. Je n'ai pas vérifié qu'il part aussi quand on retire une règle du compte ou une note de la mémoire d'équipe.
- **n° 68 / T60** : la carte sans témoin est « garée » et attend ; le cahier voulait « le bot est prévenu et continue sans ». C'est la décision n° 2 du propriétaire, encore ouverte dans `A-FAIRE.md` § 5.
- **n° 139** : sons présents (`lib/sounds.ts`) ; « son personnalisé » non vérifié.
- **T46, T126, T131, T142** : marqués faits sur l'essentiel ; non vérifiés : dernier fournisseur impossible à désactiver, plafond de 3 annonces à la fois, réouverture des onglets après veille, import refusé sur une installation en marche.
- **T96, T102, T105, T111, T136** : restés « en partie » faute de preuve dans le code, pas parce qu'un défaut a été vu.
- Le compte « 115 exigences PARTIEL / MANQUANT » vient de la version 2 du cahier (145 exigences) ; `A-FAIRE.md` § 6 parle de 70, compte fait sur la version 1 (T1 à T90).
