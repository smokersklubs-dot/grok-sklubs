# Balayage ligne par ligne : AUDIT-AGENT-ZERO (agent0ai/agent-zero)

Date : 29/11/2026. Lecture seule : aucun code, test ou document existant n'a été modifié. Les tests n'ont pas été relancés. Le code d'Agent Zero n'a pas été rouvert : seulement l'audit et le code de Sklubot.

**Résumé.** J'ai relu une par une les **49 lignes** du tableau marquées PARTIEL (32) ou MANQUANT (17) dans `AUDIT-AGENT-ZERO.md`, en cherchant le code d'aujourd'hui. Résultat : **29 FAIT, 18 PARTIEL, 1 MANQUE, 1 ÉCARTÉ**. J'ai aussi relu **9 points en plus** (lignes « DIFFÉRENT », notes des lignes « FAIT », écarts, liste « À faire ») : 5 faits, 2 en partie, 2 non vérifiés. Les 8 grandes idées de l'audit (routine dans son fil, premier message gardé, base de documents, brancher une conversation, attendre dans le tour, message transmis à l'assistant, juge léger, mode « Montrer ») sont toutes dans le code. Ce qui reste est du confort ou concerne surtout un public technique.

Repères : « Ligne N » = numéro de ligne du fichier d'audit. Chemins depuis la racine du dépôt.

## 1. Ce qui manque encore

| Repère dans l'audit | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| Ligne 44 | Épingler en haut de la liste | Conversations épinglées (`server/src/convs.ts`, `web/src/components/Conversations.tsx`), bots épinglés (`server/src/store.ts` `pinned`), tableaux de bord épinglés (`server/src/dashboardpins.ts`) | Pas d'épingle pour une tâche ni pour un projet (section) | peu | S |
| Ligne 64 | Barre d'objectif au-dessus de la zone de saisie | Carte d'objectif dans le chat avec Pause / Reprendre / Arrêter (`web/src/components/GoalsAndJobs.tsx`), pastille « Objectif » quand on tape `/objectif` (`web/src/components/Composer.tsx:251-309`) | Pas de barre qui reste visible au-dessus de la saisie tant qu'un objectif est actif ; pas de bouton « Modifier » l'objectif | peu | S |
| Ligne 72 | Consigne « compare le résultat à ce que tu attendais, change de plan si les preuves disent autre chose » | Bloc « Méthode » (`server/src/agent/conversationrules.ts:18-28`) : succès visible, plan court, « fait » seulement avec un résultat vu | Aucune phrase sur « revoir le plan quand le résultat ne colle pas » (grep `expect`, `diverge`, `revise` : rien) | peu | S |
| Ligne 73 | Notes de progrès qui gardent « ce qui a raté » | Le résumé de compactage garde les erreurs et « ce qu'il ne faut pas réessayer » (`server/src/agent/context.ts:158-159`) ; `progress_update` (`server/src/agent/tools-team.ts`) | `progress_update` ne demande pas de noter les approches ratées ; rien avant le compactage | non | S |
| Ligne 74 | En synthèse : ne pas présenter comme un fait ce qui n'est pas prouvé | « Never invent a fact… », « Numbers come with where you got them » (`server/src/agent/conversationrules.ts:21, 37`) | Pas de phrase propre à la synthèse (« une affirmation sans source reste une hypothèse ») | peu | S |
| Ligne 88 | Lancer du code par SSH sur un serveur choisi | Relais vers l'ordinateur de l'utilisateur (`server/src/agent/mycomputer.ts`), ordinateurs partagés (`server/src/sharedcomputers.ts`) | Aucun SSH vers une machine choisie (grep `ssh` : rien dans les outils) | non | M |
| Ligne 91 | LibreOffice : écrire à deux dans un document bureautique | LibreOffice dans l'ordinateur du bot, conversion et rendu (`server/src/office.ts`), aperçu Word / Excel / PowerPoint (`server/src/officepreview.ts`) | Pas de coédition d'un fichier bureautique ; la coédition existe seulement pour le Markdown (ligne 92) | peu | M |
| Ligne 99 | Galerie des captures d'un tour | `screen_view`, journal, détail d'une étape (`server/src/stepdetail.ts`), trace des clics en direct (`web/src/components/ClickTrail.tsx`, rien n'est gardé) | Pas de galerie « les captures de ce tour » (grep `gallery`, `galerie` : rien de ce genre) | peu | S |
| Ligne 112 | Tableau de bord mémoire : nettoyage en masse | Recherche, modification (`web/src/components/Brain.tsx`, `MemoryEdit.tsx`), rangement quotidien automatique avec annulation (`server/src/agent/memorytidy.ts`) | Pas de sélection de plusieurs notes pour les supprimer d'un coup (aucune case à cocher de sélection dans `Brain.tsx`) | peu | S |
| Ligne 114 | Règle « ne retiens pas les commandes ponctuelles, l'état temporaire, les détails techniques » | L'extraction automatique l'écarte (`server/src/agent/memory.ts:278` « Skip: one-off requests… passing states ») ; `memory_save` dit « lasting fact or preference » (`server/src/agent/tools.ts:667`) | La règle n'est pas écrite dans la description de `memory_save` (seulement « durable ») | non | S |
| Ligne 116 | Poser des questions sur un gros document (local ou distant) | Base de documents cherchée par mots (`docs_search`, `server/src/agent/memoryplaces.ts:167`), résumé d'une longue page par un petit modèle (`server/src/agent/sidemodel.ts`), OCR et PDF | Seuls les documents donnés par le propriétaire sont indexés ; un document trouvé par le bot (ou une adresse) n'est ni découpé ni indexé à la volée | peu | M |
| Ligne 128 | Droits par action d'outil (lire / écrire) | 15 familles d'outils à couper par bot (`server/src/shared.ts:14` `TOOL_GROUPS`), lire / demander / agir par outil d'appli connectée, mode prudent | Pas de réglage « mémoire : lire seulement », « fichiers : lire seulement » pour les outils intégrés | peu | M |
| Ligne 129 | Éditeur de profils (simple / avancé, revue avant d'enregistrer) | Réglages du bot (`web/src/components/BotSettings.tsx`) | L'audit ne nomme rien de précis ; pas de mode simple / avancé ni d'écran de revue trouvés | non | S |
| Ligne 163 | Règles d'outils par projet | Par bot (`disabledTools`), héritées par les assistants (`server/src/agent/helperinherit.ts`) ; préréglage de modèle par projet (`server/src/projectpresets.ts`) | Pas de politique d'outils réglée pour tout un projet | non | S |
| Ligne 166 | Secrets par projet | Coffre du compte, bots autorisés par élément, « demander à chaque fois » (`server/src/vaultaccess.ts`) | Pas de secrets rangés par projet | non | S |
| Ligne 179 | Guide « modèle local » | Toute API compatible OpenAI se branche (`server/src/apimodels.ts`, `server/src/providers.ts`) ; repli quand un modèle ne sait pas utiliser les outils (`server/src/agent/backupmodels.ts:30`) | Aucun guide ni détection d'Ollama / serveur local (grep `ollama` : rien dans le code) | peu | S |
| Ligne 183 | Mettre à jour depuis l'interface | Mise à jour automatique signée, en option, côté serveur (`deploy/auto-update.sh`, test `server/test/auto-update.test.ts`), `deploy/update.sh` | **Fait 29/11/2026 (lot plateforme, voir docs/COUVERTURE.md)** — avant : Aucun bouton ni état « mise à jour » dans l'application (grep `updateAvailable`, `checkUpdate` : rien) ; pas de choix de version | peu | M |
| Ligne 188 | Gestionnaire de fichiers : renommer, extraire une archive | Bibliothèque de fichiers, envoi, téléchargement | **Fait 29/11/2026 (lot plateforme, voir docs/COUVERTURE.md)** — avant : Renommer un fichier et extraire une archive depuis l'interface : rien trouvé (grep `rename`, `unzip`, `extract` dans les écrans de fichiers) | oui | S |
| Ligne 189 | Cloner un dépôt git dans un projet | Connexion GitHub (`server/src/githubapp.ts`, `githubcontents.ts`, `githubissuegit.ts`) ; le bot peut cloner dans son ordinateur avec son terminal | Pas de bouton « cloner ce dépôt dans ce projet » | non | S |
| Écart 13 / À faire n° 1 (ligne 52, DIFFÉRENT) | Couper le bot tout de suite quand tu écris | Message noté et lu à l'étape suivante (`server/src/agent/steering.ts`), « Envoyer maintenant » qui arrête l'étape en cours (`server/src/agent/sendnow.ts`, `web/src/components/QueuedNotes.tsx`), « stop » tapé (`server/src/agent/stopcommand.ts`) | La coupure n'est pas automatique : sans clic sur « Envoyer maintenant », le message attend la fin de l'étape | oui | S |
| Ligne 140 (note d'une ligne FAIT) | Une tâche prévue à plusieurs dates | Routines régulières et ponctuelles (`server/src/routines.ts` `runAt`) | Pas de liste de plusieurs dates pour une même tâche | peu | S |

## 2. Écarté exprès

| Élément | Raison (A-FAIRE.md § 4) |
|---|---|
| Ligne 75 — guide « code » dans le prompt (lire avant de changer, reproduire le bug…) | « Public développeur ; seule une famille « Développeur » optionnelle est gardée (L127). » L'audit dit lui-même que les bots codeurs utilisent Claude Code / Codex, qui ont leur guide. |
| WhatsApp par Baileys (ligne 154, NON REPRIS) | Client non officiel (audit, § Licence). |
| Plugin Hub, validateur de plugins (lignes 165, 186) | « Modules tiers chargés à chaud dans le serveur hébergé : risque entre comptes. » |
| Tunnel d'accès à distance (ligne 169) | Sklubot est déjà un serveur en ligne (audit). |

## 3. Fait

- Ligne 42 renommer + nom automatique → `server/src/convs.ts` (`autoTitle`, `updateConversation`), `web/src/components/Conversations.tsx`. Le nom automatique est fait des premiers mots, sans modèle.
- Ligne 43 brancher depuis un message → `server/src/messageactionroutes.ts` (`/rows/:seq/branch`), `server/src/agent/editmessage.ts` (`branchAt`), `web/src/components/MessageMore.tsx`. C'est un fil qui connaît la conversation jusque-là.
- Ligne 45 glisser-déposer des bots dans les sections → `web/src/components/Sidebar.tsx:106-152` ; dossier par conversation → `convs.ts`.
- Ligne 46 export → `web/src/components/ChatExport.tsx` (Markdown, PDF, débogage).
- Ligne 48 commandes « / » personnelles → `server/src/personalcommands.ts`, `web/src/components/ComposerSlash.tsx`.
- Ligne 49 jauge de contexte → `web/src/components/ComposerMeta.tsx:41`, `server/src/agent/promptview.ts`, test `server/test/memory-context.test.ts`.
- Ligne 50 résumer maintenant → `/compact` (`server/src/turncontrolroutes.ts:39`, `server/src/agent/compactplus.ts`) et bouton dans `web/src/components/BotSettings.tsx:618`.
- Ligne 53 message transmis à l'assistant en cours → `server/src/agent/helperrelay.ts`, tests `server/test/loop-plus.test.ts`, `helper-relay-channels.test.ts`.
- Ligne 55 file visible → `web/src/components/QueuedNotes.tsx` (Retirer, Envoyer maintenant), `server/src/agent/sendnow.ts`.
- Lignes 70, 76, 77 phrases de méthode (succès visible + plan court ; délai dépassé ≠ succès ; dire ce qui n'a pas été vérifié) → `server/src/agent/conversationrules.ts:18-28`.
- Ligne 71 mémoire = faits et préférences durables → `server/src/agent/prompt.ts:185`, `server/src/agent/memory.ts:278`.
- Ligne 78 persévérer autrement → `server/src/agent/prompt.ts` (déjà là à l'audit).
- Ligne 92 document Markdown écrit à deux → `server/src/livedoc.ts`, `web/src/components/LiveDocs.tsx`.
- Ligne 100 mode « Montrer » → `web/src/components/ShowOnScreen.tsx` (un clic pose un repère et envoie l'endroit au bot ; ce n'est pas une référence d'élément).
- Ligne 109 mémoire par le sens → `server/src/agent/semantic.ts` (option, éteinte par défaut, décision n° 6 encore ouverte).
- Lignes 113, 115 mémoire par projet et base de documents → `server/src/agent/memoryplaces.ts` (`project_memory_save`, `docs_search`).
- Ligne 120 compétences par bot → portée par bot ou section (`server/src/skillhealthtypes.ts`).
- Ligne 127 lots en parallèle → `server/src/agent/batches.ts`, test `server/test/pace-batches.test.ts`.
- Ligne 130 A2A → `server/src/remoteagents.ts`, `server/src/agent/remoteagenttools.ts`.
- Ligne 142 routine dans son propre fil → `server/src/agent/routinethread.ts`, `server/src/routineoptions.ts`.
- Ligne 145 attendre dans le tour → `server/src/agent/waitlater.ts` (`wait_until`).
- Ligne 162 juge léger après contenu extérieur → `server/src/agent/privatejudge.ts`, test `server/test/security-lot1.test.ts` (sans modèle, sur les lectures privées : version légère voulue).
- Ligne 167 import depuis Claude Code / Codex / OpenClaw / Hermes → `server/src/localimport.ts`.
- Ligne 176 préréglages par projet et par conversation → `server/src/projectpresets.ts`, `server/src/convs.ts`.
- Ligne 177 plusieurs clés par fournisseur avec bascule → `server/src/providerkeys.ts`, test `server/test/wave6-open.test.ts`.
- Ligne 180 premier message gardé → `server/src/agent/heldfirst.ts`.
- En plus : relève IMAP (À faire n° 19) → `server/src/imapwatch.ts`, `imapclient.ts` ; test Telegram (ligne 152) → `server/test/channels-telegram.test.ts` ; délai d'inactivité sur l'appel modèle (écart 3) → `server/src/llm/timeouts.ts` ; appel d'essai en fin d'accueil (écart 10) → `web/src/components/Onboarding.tsx:211` ; ACP (ligne 134, noté « non repris ») → fait quand même dans `server/src/remoteagents.ts`.
- 29/11 chat et interface — Ligne 112 tableau de bord mémoire : plusieurs notes à la fois (archiver, oublier) avec « Annuler », compteur « N notes, M montrées au bot » (`server/src/memorybulk.ts`, `web/src/components/MemoryBulk.tsx`) ; une ligne dans le chat quand une note nouvelle est apprise (`server/src/agent/memorylearnedline.ts`) ; deux conversations côte à côte (`web/src/components/ParallelChat.tsx`).

## 4. Doutes

- Lignes 90 et 101 (« non vérifié » dans l'audit : bureau en portrait, extensions Chrome) : toujours pas vérifiées, il faudrait regarder l'écran.
- Ligne 99 : `server/src/contactsheet.ts` existe mais je n'ai pas lu s'il sert à montrer les captures d'un tour.
- Lignes 183 et 188 : « rien trouvé » repose sur des recherches par mots ; un bouton nommé autrement a pu m'échapper.
- Ligne 129 : l'audit ne dit pas ce qui manque ; classée PARTIEL faute de preuve.
- Notes des lignes FAIT non revues : journal par serveur MCP (133), vue « différences » des instantanés (94), priorité des notifications (146), profils pour les assistants (126 : `helper_start` ne prend toujours que `goal` et `label`).
- Aucun test n'a été lancé : « test » veut dire que le fichier de test existe.
