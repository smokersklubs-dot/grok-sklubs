# Balayage ligne par ligne : AUDIT-NOAH-AGENT (smfcoder17/noah-agent)

Date : 29/11/2026. Lecture seule : aucun code, test ou document existant n'a été modifié. Les tests n'ont pas été relancés. Noah est sous licence non commerciale (PolyForm Noncommercial) : son code n'a pas été rouvert, seules ses idées comptent ; tout ce qui est cité ici est du code de Sklubot.

**Résumé.** J'ai relu une par une les **47 lignes** du tableau marquées PARTIEL (32) ou MANQUANT (15) dans `AUDIT-NOAH-AGENT.md`, en cherchant le code d'aujourd'hui. Résultat : **32 FAIT, 14 PARTIEL, 1 MANQUE, 0 ÉCARTÉ**. Les 20 points de la liste « À faire » sont tous couverts par ces lignes : 17 sont faits, 3 le sont en partie (n° 2 tri automatique des messages, n° 20 publication X / Instagram, et dans le n° 15 le pré-contexte d'appel). Les 8 lignes « non vérifié » de l'audit restent non vérifiées (voir « Doutes »). Les idées fortes de Noah (reçu sous la réponse, questions qui montent d'un cran, petit modèle avant de réveiller le bot, mode Auto, apprentissage sur un mot de correction, mises à jour signées, boîte « À toi ») sont dans le code, écrites par nous.

Repères : « Ligne N » = numéro de ligne du fichier d'audit. Chemins depuis la racine du dépôt.

## 1. Ce qui manque encore

| Repère dans l'audit | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| Ligne 43 | Conversations : archiver, supprimer, partager | Liste des conversations, renommer, épingler, dossier, effacement automatique après N jours (`server/src/convs.ts`, `web/src/components/Conversations.tsx`), export (`web/src/components/ChatExport.tsx`), supprimer un message (`web/src/components/MessagePinDelete.tsx`) | Pas de bouton pour supprimer ou archiver UNE conversation à la main ; pas de lien de partage d'une conversation (les liens publics ne servent qu'aux fichiers : `server/src/publiclinks.ts`) | oui | S |
| Ligne 44 | Réponses à toucher proposées sous une réponse | `ask_user` avec des choix, questions riches (`server/src/agent/richquestion.ts`) | Aucune suggestion automatique quand le bot n'a pas posé de question (grep `suggest`, `quickReplies` : rien) | peu | S |
| Lignes 56 / À faire n° 2 | Tri automatique d'un message tapé pendant le travail | Accusé « Noté — le bot le lit juste après l'étape en cours » (`web/src/i18n/fr.ts:4387`), note gardée sur disque (`server/src/agent/steering.ts`), `/btw` (réponse à côté) et `/apres` (à la suite) tapés à la main (`server/src/agent/sidequestion.ts`), « Envoyer maintenant » (`server/src/agent/sendnow.ts`) | Le tri n'est pas automatique : c'est toi qui choisis `/btw` ou `/apres` ; sans cela, tout est fondu dans le travail en cours | oui | M |
| Ligne 74 | Repérer des motifs d'injection dans ce que le bot vient de lire | Contenu extérieur marqué, accords durcis ensuite (`server/src/agent/authorize.ts`), carte avant une lecture privée après contenu extérieur (`server/src/agent/privatejudge.ts`) | Pas de détection de phrases piégées dans les résultats (« ignore tes consignes… ») qui lèverait un signal (grep : rien) | peu | S |
| Ligne 97 | Carte de saisie d'identifiants avec l'origine donnée par le serveur | Carte de secret dans le chat avec le site affiché et modifiable (`web/src/components/Cards.tsx:327-368`), `vault_type` où le serveur vérifie le champ mot de passe (`server/src/agent/tools-browser.ts`), connexion sur l'écran (`web/src/components/SignInSite.tsx`) | Sur la carte de secret, le site proposé vient de la demande du bot (`secret_request`), pas d'une lecture de la page par le serveur ; pas de carte « identifiant + mot de passe » posés dans la page | peu | S |
| Ligne 106 / À faire n° 20 | Publier sur X / Instagram par leur API | Lecture seule : `x_search` (`server/src/xsearch.ts`), Agent Reach en lecture (`server/src/reach.ts`) | Aucune publication par API (grep `instagram`, `tweets` en écriture : rien) ; le bot ne peut publier que par son navigateur | oui | M |
| Ligne 115 | Veille qui « prévient seulement » | Condition en clair lue par un petit modèle avant de réveiller le bot (`server/src/agent/routinecondition.ts`, `server/src/routineoptions.ts`) | Pas de mode où le petit modèle écrit lui-même le résumé et prévient sans lancer de tour du bot | peu | S |
| Ligne 120 | Un tour proactif coupé se reprend une fois | Reprise des tours au démarrage, actions incertaines jamais rejouées (`server/src/agent/restartguard.ts`, `server/src/agent/loop.ts:1681`) | L'audit ne nomme rien ; la règle « une seule reprise » pour un passage proactif n'a pas été retrouvée telle quelle | non | S |
| Ligne 133 | Petit modèle de décision choisi tout seul selon les prix | Petit modèle pour le routage, la condition des routines, les résumés (`server/src/agent/roomrouting.ts:136` `routingModelRef`, `server/src/agent/sidemodel.ts`) ; mode « Rapide » = le moins cher à prix connu (`server/src/agent/modelmodes.ts`) | Pas de révision hebdomadaire automatique selon ce que la clé offre | non | S |
| Ligne 134 | Modèle rapide pour l'instantané | Petit modèle pour résumés et longues pages (`server/src/agent/sidemodel.ts`, test `server/test/side-model.test.ts`) ; accusé « Noté » sans modèle | Pas de suggestions ni de résumé d'une phrase par le modèle rapide | non | S |
| Ligne 138 | Banc de mesure de la réactivité (chat et voix) | Banc de l'ordinateur du bot (`server/src/desktest.ts`), santé des modèles (`server/src/modelhealth.ts`) | Pas de mesure « temps entre la fin de ta phrase et la première parole du bot » | non | S |
| Ligne 158 | Installation en une commande, HTTPS sans domaine | `deploy/install.sh` (HTTPS automatique avec un domaine ; sans domaine : http sur l'adresse IP), lanceurs « Installer Sklubot sur mon VPS » | **Fait 29/11/2026 (lot plateforme, voir docs/COUVERTURE.md)** — avant : Pas d'adresse sslip.io automatique : sans domaine, pas de HTTPS | peu | S |
| Ligne 164 | Confirmation par e-mail pour les actions critiques | E-mails de compte (`server/src/accountmail.ts`) ; second facteur avant une action du plancher par code TOTP ou clé d'accès (`server/src/floorapproval.ts`) | Pas de code envoyé par e-mail pour approuver : il faut une appli de codes ou une clé d'accès | peu | S |
| Ligne 177 | En appel : demander où ça en est et avoir un état vrai | « Je travaille encore » toutes les 30 s (`server/src/voice/callflow.ts`), état en direct dans l'appli (`server/src/bus.ts`) | Rien trouvé qui lise à voix haute l'état réel des tâches quand on le demande pendant que le bot travaille | peu | S |
| Ligne 67 (MANQUE) / À faire n° 15 en partie | Pré-contexte d'appel : un modèle rapide prépare ce qui servira avant que la voix réponde | Appel vocal complet (`server/src/voice/session.ts`), voix temps réel en option (`server/src/voice/realtime.ts`) | Tout : aucun passage « préparer le contexte de l'appel » (grep `precontext`, `callContext` : rien) | peu | M |

## 2. Écarté exprès

| Élément | Raison |
|---|---|
| Tout code, texte ou constante de Noah | A-FAIRE.md § 4 : « Code et textes de nightly-labs/OpenBot et de Noah — Licence PolyForm non commerciale : Sklubot est commercial, idées seulement. » Vérifié sur les fichiers cités : chacun dit « idea only, our own code ». |
| Hostinger Docker Manager (ligne 160, NON REPRIS) | Propre à un hébergeur (audit). |

Aucune des 47 lignes PARTIEL / MANQUANT n'est écartée.

## 3. Fait

- Ligne 39 demandes à toucher selon le rôle → `web/src/components/BotWelcome.tsx` (une question à 3 choix + 4 demandes de départ).
- Ligne 40 première proposition au premier contact → même tour d'accueil (`BotWelcome.tsx`) ; c'est l'écran qui propose, pas un message du bot.
- Ligne 46 aperçu d'un lien → `server/src/linkpreview.ts`.
- Ligne 49 boîte « À toi » → `server/src/inboxroutes.ts`, `web/src/components/InboxView.tsx`.
- Ligne 57 dédoublonnage par identifiant client → `server/src/sendkeys.ts`, `web/src/components/Composer.tsx:184` (`clientKey`).
- Ligne 58 accusé « Noté » → `web/src/i18n/fr.ts:4387` (`composer.noted`), sans modèle.
- Lignes 59, 61 questions qui montent d'un cran, « décidée pour toi » corrigeable en règle → `server/src/agent/delegatedask.ts`, test `server/test/turn-guards.test.ts`.
- Ligne 62 échange qui tourne en rond → `server/src/agent/team.ts` (`MAX_HOPS`, déjà là à l'audit).
- Ligne 63 reçu sous la réponse → `server/src/agent/receipt.ts`, `server/src/agent/claims.ts`, test `server/test/dsbot-claims.test.ts`.
- Ligne 66 le bot fait sonner ton téléphone → `server/src/voice/remindercall.ts` (ton propre compte Twilio, ton seul numéro), test `server/test/voice-plus.test.ts`.
- Lignes 81, 83 second facteur avant une action du plancher, alerte nouvel appareil → `server/src/floorapproval.ts`, `server/src/passkeys.ts`, `server/src/newdevice.ts`, tests `server/test/floor-autonomy.test.ts`, `newdevice.test.ts`.
- Ligne 85 mot de passe oublié sans e-mail → `server/src/reset-password.ts` (commande du serveur qui donne un nouveau mot de passe).
- Lignes 98, 99, 101 droit au coffre par bot, sites connectés vérifiés, applis « pour tous mes bots » → `server/src/vaultaccess.ts`, `server/src/siteregistry.ts`, `server/src/connectorbots.ts`, test `server/test/l159-connectors-vault-sites.test.ts`.
- Ligne 107 sortie Internet par la maison → `server/src/botroute.ts` (direct, proxy, Relais, Tailscale), `server/src/proxyconnect.ts`, test `server/test/l169-egress.test.ts`.
- Ligne 114 petit modèle avant de réveiller le bot → `server/src/agent/routinecondition.ts`.
- Ligne 121 notification seulement si le travail a pris du temps → `server/src/notifyrules.ts`.
- Ligne 123 alerte de crédit avant la panne → `server/src/providercredit.ts`, test `server/test/model-prefs-credit.test.ts`.
- Lignes 131, 132 modes nommés et mode Auto → `server/src/agent/modelmodes.ts`, `web/src/components/ModelModes.tsx` (le classement se fait par message, sans modèle).
- Ligne 135 modèles recommandés calculés → `server/src/openrouter.ts:87-99` (`recommendedOf`).
- Ligne 137 tour de chauffe → `server/src/enginewarmup.ts`, `web/src/components/EngineWarmup.tsx`, test `server/test/guide-plan-warmup.test.ts` (réveille l'ordinateur et le programme, sans dépenser de jetons).
- Lignes 145, 148 apprentissage sur un mot de correction et tous les N tours → `server/src/agent/memory.ts:447-466` (`isCorrection`, `learningDue`, `LEARN_EVERY_TURNS`), test `server/test/memory-l67-l80-l132.test.ts`.
- Ligne 159 installation par un agent de code → `docs/INSTALLER-AVEC-UN-AGENT.md`, lanceurs dans `deploy/`.
- Ligne 162 mises à jour automatiques signées → `deploy/auto-update.sh` (créneau calme, étiquettes signées, sauvegarde, retour arrière ; option éteinte par défaut, décision n° 14), test `server/test/auto-update.test.ts`.
- Lignes 173, 174 accusé oral immédiat et phrases d'attente → `server/src/voice/callflow.ts`, `server/src/voice/session.ts:247-253`, test `server/test/voice-callflow.test.ts`.
- Ligne 178 corriger à la voix → couper la parole arrête le tour en cours (`server/src/voice/session.ts:23-25`).

## 4. Doutes

- Les 8 lignes « non vérifié » de l'audit (42 suppression d'un profil, 45 caractères invisibles et ANSI, 80 confirmation à l'écran pendant la voix, 87 X-Forwarded-For, 105 logos récupérés par le serveur, 161 Traefik, 165 préférences par compte, 175 appel qui survit au verrouillage) n'ont pas été revues ici, sauf la 80 : `server/src/voice/callflow.ts` dit que les actions du plancher ne s'approuvent jamais à la voix, seulement à l'écran.
- Ligne 61 : la ligne « décidée pour toi » invite à écrire la bonne réponse ou à en faire une règle ; je n'ai pas vérifié s'il y a un bouton dédié « Corriger ».
- Ligne 66 : A-FAIRE.md § 4 range les « appels téléphoniques » dans les services payants non repris, mais `remindercall.ts` existe (avec le compte Twilio du propriétaire). À trancher : voulu ou non.
- Ligne 162 : je n'ai pas vérifié le préchargement des images ni l'attente de 7 jours pour une version majeure.
- Lignes 43 et 44 : « rien trouvé » repose sur des recherches par mots.
- Aucun test n'a été lancé : « test » veut dire que le fichier de test existe.
