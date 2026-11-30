# Balayage ligne par ligne : AUDIT-NOD (n8n-io/nod)

Date : 29/11/2026. Lecture seule : aucun code, test ou document existant n'a été modifié. Les tests n'ont pas été relancés. Le code de nod n'a pas été ouvert : tout vient de `AUDIT-NOD.md` et du code de Sklubot.

**Résumé.** J'ai relu une par une les **52 lignes** du tableau marquées PARTIEL (30) ou MANQUANT (22), en cherchant le code d'aujourd'hui. Résultat : **29 FAIT, 19 PARTIEL, 4 MANQUE, 0 ÉCARTÉ**. J'ai aussi relu **10 lignes en plus** (les 2 « DIFFÉRENT » et les 8 « non vérifié ») : 1 faite, 8 en partie, 1 manquante. Les 5 écarts du § 3 et les 17 points du § 4 « À faire » sont tous couverts par ces lignes. 2 lignes « NON REPRIS » et la liste « vu mais non compté » restent écartées exprès.

En clair : le gros écart de sécurité de l'audit (le Relais qui tapait à l'aveugle et acceptait le terminal) est fermé. Le bot lit maintenant les boutons d'une appli par l'accessibilité, les terminaux, réglages et gestionnaires de mots de passe sont refusés d'office, la fenêtre est relue avant chaque frappe, et un champ mot de passe n'est jamais rempli. Ce qui reste de nod est surtout du confort sur ton ordinateur (ne pas te gêner pendant que tu tapes, rendre le presse-papier) et quelques finitions du chat.

## 1. Ce qui manque encore

| Repère dans l'audit | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| Ligne 1 (DIFFÉRENT) | Piloter les applis par leurs boutons, et ne prendre en image qu'une seule fenêtre | Lecture des boutons et champs d'une appli, action « par référence » sur Mac et Windows, mode arrière-plan (`companion/src/main/capabilities/accessibility.js`, `server/src/agent/myui.ts`, tests `companion/test/unit/accessibility.test.js`) | **Fait 29/11/2026 (lot plateforme, voir docs/COUVERTURE.md)** — avant : `my_screen` photographie toujours tout l'écran (`screen.capture`), pas une seule fenêtre. Les scripts Mac / Windows n'ont jamais tourné sur un vrai Mac ou PC (dit dans A-FAIRE L164) | oui | M |
| Ligne 3 | Applis toujours refusées sur ton ordinateur | Terminaux, lanceurs de scripts, réglages système, gestionnaires de mots de passe et portefeuilles, Sklubot lui-même ; raccourcis dangereux refusés (`companion/src/main/guard.js`, `server/src/relayguard.ts`, tests `guard.test.js`, `relay-guard.test.ts`) | Les gestionnaires de fichiers (Finder, Explorateur) ne sont pas dans la liste refusée. Les menus système ne sont pas bloqués en tant que tels (seuls les raccourcis le sont) | oui | S |
| Ligne 4 | Navigateurs et éditeurs de code en lecture seule sur ton ordinateur | Les navigateurs sont reconnus (`BROWSERS` dans `relayguard.ts`), mais seulement pour vérifier le site avant de taper un identifiant du coffre | **Fait 29/11/2026 (lot plateforme, voir docs/COUVERTURE.md)** — avant : Rien n'empêche le bot de cliquer et taper dans ton navigateur ou ton éditeur de code. Le code `read_only` du protocole ne sert qu'aux dossiers partagés | oui | S |
| Ligne 6 | Ouvrir une appli = accord valable pour cette demande seulement | Accord de prise de contrôle par ordinateur (une fois / toujours / tous mes bots), `server/src/agent/mycomputer.ts` `controlGate` ; « pour cette conversation » (`agent/conversationgrants.ts`) | L'accord vaut pour tout l'ordinateur, pas par appli. Pas de règle « peut utiliser le tableur sans demander ». Pas de portée « cette demande seulement » | peu | S |
| Ligne 7 | Le vérificateur voit l'appli, la fenêtre, le bouton et le contenu de la fenêtre | Carte à usage unique quand le bouton visé engage quelque chose (envoyer, payer, supprimer), d'après les mots lus sur l'ordinateur (`myui.ts` `committingPress`) ; après contenu extérieur, toute action sur ton ordinateur demande (`grounding.ts` `floorReason`) | Le relecteur automatique (`agent/authorize.ts` `review`) ne reçoit que le nom de l'outil et ses arguments : ni appli, ni fenêtre, ni contenu de la fenêtre | peu | M |
| Ligne 10 | Une étape refusée ou incertaine bloque le même bouton pour toute la demande | Les actions sur ton ordinateur sont dans le registre « incertain » (`authorize.ts` `EXTERNAL_BUILTINS`, `agent/executions.ts`) ; un refus n'est « jamais réessayé » (consigne dans `mycomputer.ts`) ; Stop termine la session et lâche touches et souris (`relay-core.js` `releaseInput`) | Le blocage du même bouton est une consigne au bot, pas une règle du code (`agent/sameaction.ts` exclut exprès clics et frappes). Pas d'échéance par étape | peu | S |
| Ligne 11 | Travail en arrière-plan sans te gêner | Bandeau toujours visible « Sklubot contrôle ton ordinateur (bot) » avec Stop (`companion/src/renderer/banner.js`), pointeur du bot (`bot-pointer.js`), actions en arrière-plan par l'accessibilité | **Fait 29/11/2026 (lot plateforme, voir docs/COUVERTURE.md)** — avant : Le bandeau ne dit pas dans quelle appli. Pas d'attente « tu ne tapes plus » avant de passer devant, pas de cadre lumineux, le focus et le presse-papier ne sont pas rendus | oui | M |
| Ligne 14 (DIFFÉRENT) | Même chose sur Windows et Linux | Refus identiques sur les trois systèmes | La lecture par accessibilité n'existe pas dans le Relais sous Linux (`main.js:236`) ; sous Linux le Relais ne sait pas si un champ mot de passe a le focus (il refuse d'après le titre de la fenêtre) | peu | M |
| Ligne 16 (non vérifié) | Fichier vérifié avant et après lecture | Chemins réels résolus pour qu'un lien ne sorte pas du dossier, fichiers cachés et secrets jamais lus (`companion/src/main/capabilities/files.js`, test `files.test.js`) | Pas de comparaison identité / taille / date avant et après la lecture ; pas d'ouverture « sans suivre les liens » au sens strict | non | S |
| Ligne 17 | Erreur de disque pendant une lecture = résultat incertain | Rien trouvé (grep `EIO`, `uncertain` dans `files.js`) | Tout : une erreur de lecture est une erreur ordinaire, un nouvel essai est possible | non | S |
| Ligne 18 | « Montre-moi la capture sur mon bureau » | Lecture d'un fichier texte de 256 Ko au plus (`my_file_read`) | **Fait 29/11/2026 (lot plateforme, voir docs/COUVERTURE.md)** — avant : Les images et autres fichiers binaires sont refusés : le bot ne peut pas aller chercher une capture ou un PDF sur ton ordinateur pour te le montrer | oui | S |
| Ligne 19 (non vérifié) | Garder la marque d'ordre des octets, `~` = dossier personnel | `~` sert seulement à l'affichage des chemins | Rien pour la marque d'ordre des octets | non | S |
| Ligne 22 | Répondre à un message ou à une sélection | Bouton « Répondre » qui cite le passage sélectionné, clic sur une citation pour y retourner (`web/src/components/ReplyAction.tsx`, `web/src/lib/messagecopy.ts`) | Pas de bouton « revenir où j'étais » après le saut | peu | S |
| Ligne 24 | Coller un lien sur un texte sélectionné, barre de mise en forme | Coller une image la joint ; le texte collé reste du texte (`web/src/components/Composer.tsx:407`) | Pas de lien créé en collant une adresse sur une sélection, pas de barre de mise en forme | peu | S |
| Ligne 25 (non vérifié) | Entrée = retour à la ligne sur clavier tactile | Appli mobile : zone à plusieurs lignes avec bouton d'envoi (`mobile/src/components/Composer.tsx:178`) | Sur le site ouvert dans un navigateur de téléphone, Entrée envoie toujours (`Composer.tsx:435`) | oui | S |
| Ligne 28 | Diagrammes avec étapes cliquables | Cartes de fichier et de page avec aperçu ; diagrammes fixes fabriqués par le bot (mermaid-cli dans son image) | Pas de diagramme interactif dans le chat | peu | M |
| Ligne 29 | Carte « Signaler un bug » quand le bot échoue | « Signaler cette réponse » avec copie masquée (`server/src/reports.ts`, `ReportMessage.tsx`) ; carte d'échec avec remèdes (`agent/failures.ts`) ; résumé du Docteur à coller sans chemin ni secret | La carte d'échec ne propose pas de signaler ; pas de rapport de diagnostic joint. A-FAIRE L31 annonce « Signaler un problème » comme fait : seul « signaler une réponse » existe | oui | S |
| Ligne 33 | Un message libre aiguillé vers la bonne tâche | Répondre sur la carte d'une tâche l'envoie à cette tâche (`agent/bgtasks.ts` `replyToTask`, route dans `routes.ts:2609`) | Le bot principal n'a pas d'outil pour transmettre un message libre à une tâche en cours (seulement `task_start`, `task_list`, `task_stop`) | peu | S |
| Ligne 34 | Chaque message d'une tâche cite ta demande | Rien trouvé | Tout | peu | S |
| Ligne 35 | « Réessaie » qui vérifie si l'action a déjà eu lieu | Carte « C'est passé ? » et registre des actions incertaines (`agent/executions.ts`) ; bouton Régénérer (`agent/editmessage.ts`) ; une même action réussie n'est pas refaite dans le même tour (`agent/sameaction.ts`) | Pas de « réessaie » tapé qui reprend la dernière tâche avec sa demande d'origine | peu | S |
| Ligne 36 (non vérifié) | Les demandes que tu retires ne reviennent pas | Un message modifié arrive au bot avec « ceci remplace » ; un message supprimé sort de la discussion (`chatcomfortroutes.ts:114`) | L'historique du bot est en ajout seul : l'ancienne version reste dans ce qu'il relit. Voir Doutes | peu | S |
| Ligne 43 | « A besoin de toi » ouvre la question | L'éditeur de routines affiche « attend : raison » pour une exécution en cours (`RoutineEditor.tsx:81`) ; notification | Ce texte n'est pas cliquable : il n'ouvre pas la carte en attente | oui | S |
| Ligne 49 (non vérifié) | Fuseaux refusés, emoji gardés entiers | Fuseau inconnu refusé (`server/src/cron.ts` `isValidTimezone`) | Le raccourcissement des titres coupe au caractère (`store.ts:19` `clip`) : un emoji peut être coupé en deux | non | S |
| Ligne 53 | Le travail automatique arrête d'utiliser un modèle en panne | Clé refusée = « à reconnecter » tout de suite (`server/src/modelhealth.ts`), disjoncteur par fournisseur avec nouvel essai plus tard (`agent/failures.ts`, test `failures.test.ts`) | Le planificateur ne consulte pas la santé du modèle : une routine récurrente est lancée puis échoue, elle n'est pas « sautée » d'avance | oui | S |
| Ligne 55 | Sélecteur de modèles avec recherche | Recherche, prix et groupe « Recommandés » pour OpenRouter (`AiAccounts.tsx`) ; modèle au-dessus de la saisie avec favoris (`ComposerMeta.tsx`) | Pas de regroupement par connexion ni de recherche par compte | peu | S |
| Ligne 57 | La question d'accord décrit la requête exacte | La carte montre méthode, connecteur, chemin et corps (`describeArgs`, `apiconnectors.ts:176`) ; le relecteur voit « connecteur : outil » pour MCP | Pas de phrase avec l'adresse complète ; compte figé pendant la revue non trouvé | non | S |
| Ligne 59 | Confirmer une action répétée, garder tes mots quand tu refuses | Citation de tes mots obligatoire (`agent/grounding.ts`) ; refus tracé dans le journal | Les mots de ton refus ne sont pas gardés comme consigne pour la suite | peu | S |
| Ligne 60 (non vérifié) | Ouvrir un fichier ou se connecter n'est jamais une simple lecture | Se connecter (coffre) demande toujours et est réservé (`authorize.ts`) | Lire un fichier de ton ordinateur (`my_file_read`) compte comme une lecture simple, sans tes mots ni carte, tant que le dossier est partagé | peu | S |
| Ligne 63 | Format ouvert de connecteur avec preuves | Document `docs/CONNECTEURS-CONTRIBUTION.md`, catalogue (`server/src/catalog.ts`) | Pas de validateur automatique, pas de page publique par connecteur | non | M |
| Ligne 67 (non vérifié) | Longs appels MCP gardés ouverts | Arrêt d'un seul appel par son signal (`server/src/connectors.ts:469`) | L'attente n'est pas prolongée quand le serveur signale un progrès ; pas d'adresse régionale proposée | non | S |
| Ligne 68 | Telegram complet | Boutons Oui / Non, photos, vocaux et fichiers reçus, fichiers envoyés, refus au-delà de 20 Mo avec raison, découpe propre, « écrit… » (`server/src/telegramplus.ts`, test `nod-telegram.test.ts`) | Contacts et positions non reçus ; gras et titres arrivent encore avec `**` et `#` (déjà noté dans le balayage Hermes) | oui | S |
| Ligne 70 | Mises à jour du Relais | Vérification des nouvelles versions et lien de téléchargement (`companion/src/main/app-window.js:390`) | Pas d'installation automatique (voulu tant que les fichiers ne sont pas signés), pas de boutons de récupération | oui | S |

## 2. Écarté exprès

| Élément | Raison |
|---|---|
| Ligne 32 : carte de vols | Audit : « s'appuie sur une page grand public d'un tiers sans API officielle ». Proche de A-FAIRE § 4 « Services payants ou tiers ». Pas de ligne exacte dans § 4 |
| Ligne 69 : WhatsApp (QR, Cloud API) | Audit : « QR = API non officielle ; Cloud API = compte professionnel Meta ». `server/src/telegram.ts:31` le redit (le numéro peut être banni). Pas de ligne exacte dans § 4 |
| Traces exportées vers un outil d'analyse, sondages | A-FAIRE § 4 : « Statistiques d'usage activées par défaut… Sklubot n'envoie rien ; à garder » |
| Flatpak, Bedrock HTTP/1.1, banc d'essai interne, modèles recommandés de la semaine | Sans objet pour Sklubot (dit par l'audit) |
| Accès aux fichiers « éteint au départ » (ligne 15) | Choix voulu, écrit dans `server/src/fileaccess.ts` : partager un dossier est déjà un accord ; l'interrupteur existe et se rallume depuis la discussion |

## 3. Fait

- 2 Connecteur d'abord, appli ensuite → `server/src/agent/nodguidance.ts` (`CONNECTOR_FIRST`), test `nod-routines.test.ts`
- 5 Liste « garder à l'écart » (applis et dossiers, 50 au plus) → `relayguard.ts`, `web/src/components/RelayGuardPanel.tsx`
- 8 Fenêtre relue avant chaque clic ou frappe → `relay-core.js` `guardCheck`, `capabilities/foreground.js`
- 9 Jamais dans un champ mot de passe → `guard.js` `passwordRisk`, `relay-core.js` `axAct`
- 12 Raccourci global d'arrêt → `companion/src/main/main.js:139`
- 13 Ordinateur gardé éveillé → `companion/src/main/keep-awake.js`, test `keep-awake.test.js`
- 15 Accès aux fichiers coupé / rallumé depuis la discussion → `server/src/fileaccess.ts`, test `wave5b-files.test.ts`
- 20 Ligne d'activité (résumé immédiat, « en attente du modèle », « nouvel essai n/N ») → `web/src/lib/requestSummary.ts`, `modelhealth.ts:115`, `agent/loop.ts:981`
- 21 Étapes dépliables → `web/src/components/Transcript.tsx` (`StepGroup`)
- 23 Copier sur blocs de code et tableaux → `web/src/lib/messagecopy.ts`
- 26 Langue qui suit ton dernier message → `agent/nodguidance.ts` (`languageLine`), tests `languages.test.ts`, `nod-routines.test.ts`
- 31 Outils essentiels gardés, les autres à la demande → `server/src/llm/toolsearch.ts`
- 37 Questions périmées fermées → `server/src/agent/lateanswer.ts`
- 39, 62 Équilibre pendant un long travail, agir sur un choix déjà donné → `nodguidance.ts` (`CADENCE`)
- 40, 41, 44, 45, 46, 47 Piste des retards, activité en direct, « lancer maintenant » refusé après modification, correction partielle, aperçu, consigne approuvée → `server/src/routineplus.ts`, `routineplusroutes.ts`, `RoutineEditor.tsx`, test `nod-routines.test.ts`
- 48 (non vérifié) Consigne approuvée coupée à toute modification → `routineplus.ts` (`lapseApproval`)
- 50 Modèle par routine, par travail de fond, par tâche, appliqué par la boucle → `agent/workmodel.ts`, `agent/loop.ts:518`
- 52, 54 Santé du modèle avant l'envoi, raison et bouton de réparation → `server/src/modelhealth.ts`, `ModelHealth.tsx`
- 56 Relecteur en réflexion basse, modèle réglable, délai 30 s annulable → `agent/authorize.ts:230-262`
- 61 Citations sans tenir compte des accents ni des guillemets → `agent/grounding.ts:32`
- 64, 66 Adresse MCP privée tapée par toi (auto-hébergé seulement), repli HTTP+SSE → `server/src/mcptransport.ts`, test `nod-mcp.test.ts`
- 65 Renommer un connecteur → `server/src/connectors.ts:321`, `connectorplusroutes.ts`

## 4. Doutes

- **Licence, à trancher par toi.** Six fichiers portent l'en-tête « Portions adapted from n8n-io/nod, Apache 2.0 » (`agent/nodguidance.ts`, `routineplus.ts`, `mcptransport.ts`, `telegramplus.ts`, `telegram.ts`, `web/src/lib/messagecopy.ts`, ce dernier dit « kept almost as is »), avec la mention dans `THIRD_PARTY_NOTICES.md`. Or ta décision du 22/11 (A-FAIRE § 5) dit : « Sources de salle blanche (rakazo, nod) : toujours par fiche, jamais copiées ». Les deux ne vont pas ensemble. Le commit cité (`0f9de28a`) n'est pas non plus celui de l'audit (`1b42e68`).
- Ligne 36 : je n'ai pas pu prouver qu'une demande retirée ne revient jamais dans une reprise après redémarrage.
- Ligne 1 et 14 : les scripts d'accessibilité Mac et Windows ne peuvent pas être essayés ici ; seule leur partie « lecture du résultat » a des tests.
- Ligne 57 : « compte figé pendant la revue » non trouvé, sans certitude qu'il manque.
- Ligne 59 : je n'ai pas trouvé de champ « pourquoi je refuse » sur la carte ; cherché par mots clés seulement.
- Aucun test n'a été relancé ; « FAIT » veut dire que le code et son test existent, pas que je les ai vus passer.
