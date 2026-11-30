# Balayage ligne par ligne : AUDIT-RAKAZO (elie222/rakazo)

Date : 29/11/2026. Lecture seule : aucun code, test ou document existant n'a été modifié. Les tests n'ont pas été relancés. Le code de la source n'a pas été ouvert : tout vient de `AUDIT-RAKAZO.md` et du code de Sklubot. Aucun fichier de Sklubot ne dit reprendre du code de cette source (salle blanche respectée).

**Résumé.** J'ai relu une par une les **46 lignes** du tableau marquées PARTIEL (32) ou MANQUANT (14). Résultat : **19 FAIT, 25 PARTIEL, 2 MANQUE, 0 ÉCARTÉ**. J'ai aussi relu **12 lignes en plus** (2 « DIFFÉRENT », 9 « non vérifié », et le manque caché dans la ligne 7) : 1 faite, 4 en partie, 7 que je n'ai pas pu trancher (voir Doutes). Les 5 écarts du § 3 et les 18 points du § 4 sont couverts par ces lignes ; 4 lignes « NON REPRIS » restent écartées exprès.

En clair : les grosses demandes de l'audit sont faites (brouillon modifiable dans la carte, coffre plus fin avec import CSV, question qui ne disparaît plus, sélecteur de modèle dans la saisie, clé sans crédit refusée, arrêt en douceur, mémoire d'équipe, tableau de tâches, clés d'accès, bot en réunion). Beaucoup de « PARTIEL » ci-dessous sont de petites finitions, ou des points que je n'ai pas pu prouver dans le code.

## 1. Ce qui manque encore

| Repère dans l'audit | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| Ligne 1 (DIFFÉRENT) | Bot qui rejoint une réunion | Le bot entre comme invité dans le navigateur de son ordinateur, s'annonce dans le chat de la réunion, transcrit minute par minute, part si quelqu'un refuse (`server/src/meetingbot/session.ts`) | Pas de transcription par intervenant, pas de présence programmée depuis l'agenda, le bot ne parle jamais (voulu), rien si la réunion exige un compte | oui | L |
| Ligne 3 | Voix : serveurs séparés et voix de repli | Fournisseurs séparés pour parler et pour transcrire (`server/src/voice/providers.ts`, test `voice-fish-kokoro.test.ts`) | Repli sur une autre voix quand le serveur refuse la voix choisie : non trouvé | peu | S |
| Ligne 4 | Appel : ne pas transcrire la voix du bot | Seuil de détection relevé pendant que le bot parle (`server/src/voice/vad.ts:10`, test `wave6-voice.test.ts`) | Pas de vraie annulation d'écho trouvée ; non essayé sur un téléphone Android | peu | S |
| Ligne 6 | Un connecteur MCP peut poser une question dans la discussion | Rien trouvé (grep `elicit` : aucun client ne répond à ce type de demande) | Tout | peu | M |
| Ligne 7 (partie manquante) | Demander avant un site jamais vu | Après contenu extérieur : carte avant d'ouvrir une adresse inconnue, et avis quand un clic mène sur un autre site (`server/src/agent/clickhosts.ts`) | Pas de réglage « demande-moi avant tout nouveau site » hors de ce cas | peu | S |
| Ligne 12 | Paiement : total ambigu = paiement manuel | Paiement par carte du coffre, un par un, lié au montant, à la devise, au marchand et au site (`server/src/agent/payments.ts`, test `wave5b.test.ts`) | Pas de règle « total ambigu ou page illisible = refus et paiement à la main » ; lecture « $.99 » non trouvée | peu | S |
| Ligne 15 | Choisir une option de liste avec une valeur du coffre, sans la montrer au bot | Choix dans une liste de la page (`element_select`, `server/src/agent/tools-elements.ts:141`) ; saisie d'un secret sans le montrer | Le choix dans une liste ne prend pas une valeur du coffre : le bot devrait la connaître | non | S |
| Ligne 18 | Connexion Google, Apple, clés d'accès | Google (`googlelogin.ts`), double facteur (`totp.ts`), clés d'accès sur le site (`server/src/passkeys.ts`, `web/src/components/Passkeys.tsx`) | Pas de connexion Apple ; clés d'accès absentes de l'appli mobile ; « dernière méthode utilisée » non marquée | peu | M |
| Ligne 21 | Invités extérieurs sur un espace | Lien d'invité (lecture ou écriture, 1 à 30 jours) sur les notes de la mémoire d'équipe ; les notes d'un invité attendent une validation (`server/src/teammemory.ts`) | L'invité ne voit que les notes, pas les bots ni les discussions de l'espace ; invitation par lien, pas par e-mail ; pas de liste « espaces qui ont des invités » | peu | M |
| Ligne 28 | Import d'agent qui liste ce qui reste à configurer | Import Grok (`server/src/grokimport.ts`, test `grok-import.test.ts`), import local et de projet | Liste « reste à faire » écrite dans le chat du nouveau bot : non trouvée | peu | S |
| Ligne 31 | Réglages par modèle (limites, images, réflexion) | Fenêtre de contexte et prix par modèle pour les serveurs compatibles (`server/src/apimodels.ts`), réflexion par conversation (`ComposerReasoning.tsx`), préréglage par projet (`modelplusroutes.ts`) | Pas de page « ce modèle accepte les images / sortie maximale » réglable à la main ; pas de routage par région | non | M |
| Ligne 34 | Rappel si aucun modèle n'est connecté | Accueil et état « aucun modèle configuré » dans la santé du modèle (`modelhealth.ts:42`) | Rappel envoyé au propriétaire dans sa langue : non trouvé | peu | S |
| Ligne 36 | Nouvel essai sur réponse vide ou coupée | Réponse vide relancée puis avis, réponse coupée par la limite traitée (`server/src/agent/loop.ts:1019, 1060`) | Cas « réflexion seule » et « coupure en plein appel d'outil » non trouvés | non | S |
| Ligne 39 | Rappel puis expiration d'un travail bloqué | Un rappel par accord ou travail en attente (`server/src/agent/stuck.ts`) | Pas d'expiration automatique après le rappel | peu | S |
| Ligne 41 | Rythme maximal d'appels pour un modèle local | Rien trouvé | Tout (utile seulement avec un modèle hébergé chez soi) | non | S |
| Ligne 42 | Consommation par bot et par modèle, jetons en cache | Tableaux, CSV, graphique (`server/src/usage.ts`, `usagedaily.ts`, `UsageChart.tsx`) ; le prix du cache est compté | Les jetons « en cache » ne sont pas affichés à part | non | S |
| Ligne 43 | Le bot délégué renvoie résultats et pièces jointes | Délégation et tâches de fond (`agent/team.ts`, `agent/bgtasks.ts`) | Retour des pièces jointes dans la discussion d'origine : non trouvé | peu | S |
| Ligne 45 | Routine lancée par un événement Git | Webhook, e-mail, messages (`server/src/native/triggers.ts`), suivi des exécutions GitHub (`githubactivity.ts`) | Routine déclenchée par un envoi de code ou une demande de fusion : non trouvé | non | S |
| Ligne 47 | Publier dans un groupe depuis une routine | Publication dans un salon entre membres (`agent/tools-room.ts`) | Depuis une routine ou une autre discussion : non prouvé | peu | S |
| Ligne 52 | Bot dans d'autres messageries | Telegram, Slack et Discord comme canaux (`slack.ts`, `discord.ts`, `channelrelay.ts`) | Teams, iMessage / SMS, WhatsApp | peu | L |
| Ligne 55 | E-mail : texte cité retiré | Pièces jointes à la demande (`botmail.ts`) | Retrait du texte cité et répété : non trouvé | non | S |
| Ligne 56 | Lire les fichiers d'un ordinateur arrêté | Le disque d'un ordinateur endormi est lu dans un conteneur jetable pour l'alerte d'espace (`server/src/disk.ts:11`) ; mise en sommeil (`computer.ts:343`) | Lecture d'un fichier par le bot sans réveiller l'ordinateur : non prouvé | non | M |
| Ligne 60 | Mobile : pavé tactile plein écran | Écran du bot et appareils reliés dans l'appli | Pavé tactile avec zoom : non trouvé | peu | S |
| Ligne 61 | Formats joints et long collage | Envois par morceaux, aperçus (`uploads.ts`, `attachmentpreviews.ts`) | **Fait 29/11/2026 (lot plateforme, voir docs/COUVERTURE.md)** — avant : HEIC, 3GP, RAR, 7z non cités dans le code ; « long collage devient un fichier » absent | peu | S |
| Ligne 62 | Citer la sélection au clavier, `/` n'importe où | Bouton « Répondre » qui cite la sélection (`ReplyAction.tsx`) ; liste des commandes en tapant `/` | Pas de raccourci clavier ; `/` seulement en début de message (`ComposerSlash.tsx:31`) | peu | S |
| Ligne 63 | Pages : écriture de droite à gauche | Pages et artefacts (`pageroutes.ts`, test `pages-artifacts.test.ts`) | Rien pour l'arabe ou l'hébreu | non | S |
| Ligne 64 | Masquage de plus de formats de secrets | Formats de clés et mots de passe d'adresse (`server/src/secretformats.ts`, `shared.ts`, test `security-fixes.test.ts`) | Valeurs encodées, cookies et JSON imbriqué : non prouvé | non | S |
| Lignes 65-66 (non vérifié) | Injection par nom d'affichage, textes piégés (ReDoS) | Noms d'affichage ramenés à une ligne de texte simple (`server/src/displayname.ts`) ; A-FAIRE L37 cite le ReDoS de `skillscan.ts` | Noms d'expéditeur Telegram non vérifiés ; pas d'audit ReDoS du Markdown, de la lecture à voix haute ni des pages | non | M |
| Ligne 68 | Auto-hébergement : mises à jour, conservation | Mises à jour programmées (`deploy/auto-update.sh`), conservation de l'historique (`HistoryRetention.tsx`, `convs.ts`), sauvegardes, arrêt en douceur | Plusieurs conteneurs d'API et de travailleurs | non | M |
| Ligne 70 | Accessibilité | Outils d'audit dans l'image du bot pour les pages qu'il fabrique (Lighthouse, axe) | Pas d'audit d'accessibilité récent de l'interface de Sklubot elle-même | peu | M |

## 2. Écarté exprès

| Élément | Raison |
|---|---|
| Ligne 24 : mémoire externe | Audit : « choix de confidentialité ». A-FAIRE § 4 : services tiers, « envoie le contenu à un tiers » |
| Ligne 59 : proxy du navigateur (PAC), GPU exposés | Audit : option d'opérateur avancée, le pare-feu fixe suffit. Pas de ligne exacte dans § 4 |
| Ligne 67 : collecteur d'erreurs | A-FAIRE § 4 : « Sklubot n'envoie rien ; à garder » |
| Ligne 69 : montre Apple, versions pour forks | Audit : iOS bloqué par un fournisseur ; A-FAIRE § 4 : « modèle commercial propre à la source » |
| WhatsApp (lignes 50, 52) | API non officielle ou compte professionnel Meta (`server/src/telegram.ts:31`) |
| Nom, logo, palette de la source | A-FAIRE § 4 : marques ; « palette Rakazo » |
| Facturation, crédits, Azure, Kubernetes, modèles « sans filtre » | Hors périmètre (dit par l'audit) |

## 3. Fait

- 2 Oui et non à l'oral = pas d'accord → `server/src/voice/callflow.ts` (`clearYesNo`, `voiceApprovable`)
- 5 Brouillon modifiable dans la carte (objet et texte ; pas les destinataires) → `server/src/agent/draftedit.ts`, test `turn-cards.test.ts`
- 8 Routine ou compétence créée sous accord → `agent/loop.ts:1254`, `skill_propose`
- 10 (DIFFÉRENT) Question qui attend sans expirer → `server/src/agent/approval-wait.ts`
- 13, 14 Coffre : bots autorisés, « demander à chaque fois », historique, import CSV → `server/src/vaultaccess.ts`, `vault-import.ts`
- 20 Membres, rôles, retrait sans effacer le travail → `server/src/workspaces.ts:139`, test `wave6-workspaces.test.ts`
- 22 Mémoire partagée par espace, isolée par défaut → `server/src/teammemory.ts`, `agent/roommemory.ts`
- 25 Le bot change ses propres consignes → `self_update` (`server/src/agent/tools-team.ts:245`)
- 26 Recherche dans l'historique, accents ignorés → `server/src/convsearch.ts`
- 29 Mise de côté après 14 jours → `server/src/botcarework.ts`
- 30 Tableau de tâches → `server/src/workboard.ts`, `WorkBoard.tsx`
- 32 Modèle et réflexion dans la zone de saisie (site) → `ComposerMeta.tsx`, `ComposerReasoning.tsx`
- 33 Clé sans crédit refusée à la connexion → `server/src/providercredit.ts`, `openrouterroutes.ts:58`
- 40 Arrêt en douceur → `agent/restartguard.ts` (`gracefulStop`), `server/src/index.ts:155`
- 46 Routine « à côté » ou « dans » la discussion → `server/src/routineoptions.ts`
- 49, 50, 51 Telegram : lien vers la carte, fichiers, découpe → `telegramsend.ts:47`, `telegramplus.ts`, test `nod-telegram.test.ts`
- 54 E-mail du bot : liste de destinataires visible → `server/src/botmailrecipients.ts`
- § 3.5 Bouton « vérifier ce bot » → `server/src/selfcheck.ts`, `BotSelfCheck.tsx`

## 4. Doutes

Lignes « non vérifié » que je n'ai pas pu trancher en cherchant par mots clés :
- 11 : annuler un tour qui a un accord en attente (aucune fermeture explicite trouvée dans `agent/loop.ts`).
- 16 : message « coffre plein » (rien trouvé).
- 19 : adresses à deux « @ » à l'inscription (`publicsignup.ts:112` prend la dernière partie après « @ » ; pas de restriction par domaine trouvée).
- 35 : bascule de modèle quand le crédit manque en plein flux.
- 44 : sous-agents d'un bot gestionnaire sans outils de gestion.
- 48 : prochaine exécution au changement d'heure (pas de test dédié trouvé).
- 58 : écran d'un autre bot dans le panneau d'un bot.

Autres réserves :
- Lignes 3, 28, 34, 43, 47, 55, 61 : marquées PARTIEL parce que la partie citée n'a pas été trouvée ; elle peut exister sous un autre nom.
- Ligne 32 : vérifié sur le site seulement, pas dans l'appli mobile.
- Ligne 33 : vu pour OpenRouter ; les autres fournisseurs n'ont pas été vérifiés.
- Aucun test n'a été relancé ; « FAIT » veut dire que le code (et souvent son test) existe.
