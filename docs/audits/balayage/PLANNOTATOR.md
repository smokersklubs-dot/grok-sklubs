# Balayage ligne par ligne : AUDIT-PLANNOTATOR (backnotprop/plannotator)

Date : 30/11/2026. Lecture seule : aucun code, test ou document existant n'a été modifié. Les tests n'ont pas été relancés. Le code de Plannotator n'a pas été ouvert : tout vient de `AUDIT-PLANNOTATOR.md` et du code de Sklubot.

**Résumé.** J'ai relu les **39 lignes** des tableaux marquées PARTIEL (20) ou MANQUANT (19). Résultat : **25 FAIT, 12 PARTIEL, 2 MANQUE, 0 ÉCARTÉ**. Les 11 points de « À faire » et les 4 écarts sont couverts par ces lignes (le point 9 « comparer deux versions d'une page » et le point 10 « voir ce qui sera supprimé » sont faits). Les 2 lignes « NON VÉRIFIÉ » de l'audit restent non vérifiées (voir Doutes).

En clair : presque tout le cœur de Plannotator est maintenant dans Sklubot. Le bot peut proposer un **plan par étapes** à approuver, approuver avec une note ou modifier, et la version suivante montre les étapes ajoutées et retirées. Tu peux **sélectionner une phrase** d'une réponse et cliquer « Explique », « Plus simple », « Trop long » ou écrire ta remarque ; **cliquer sur un bloc d'une page** pour la commenter ; **annoter une image** avec un stylo et des repères. Les cartes de question ont le « pourquoi », la réponse conseillée, le drapeau « irréversible », les choix multiples, les images et 2 à 4 questions d'un coup. Il reste surtout des finitions : répondre en texte libre directement dans la carte, commenter une ligne précise d'un fichier, et relire une page à plusieurs.

## 1. Ce qui manque encore

| Repère dans l'audit | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| Plan · archive des décisions | Revoir la liste des plans approuvés ou refusés | Les cartes de plan restent dans la discussion ; journal d'activité filtrable par décision (`web/src/i18n/fr.ts` « journal.allDecisions ») | Pas de liste « plans et décisions pris », tous bots confondus | peu | S |
| Annotation · fichier Markdown / texte / tableau | Commenter un passage d'un fichier livré | « Remarque sur ce fichier » dans « Fichiers modifiés » (`web/src/components/FileRemark.tsx`, test `web/scripts/remarks.test.mjs`) | La remarque vise le fichier entier : pas de sélection d'un passage dans l'aperçu d'un fichier | peu | S |
| Annotation · une adresse web | Annoter une page que le bot a lue | Le bot lit la page (`page_read`, `web_fetch`) | Le patron ne peut rien annoter sur la page lue (la couche de commentaire ne marche que sur les pages publiées par le bot) | non | M |
| Annotation · diagrammes | Voir un diagramme dessiné directement dans le chat | Diagrammes dans les pages du bot et en image (compétence `diagrammes`, `mermaid-cli` dans l'image) | Aucun rendu Mermaid dans les messages du chat (grep « mermaid » dans `web/src` : rien) | peu | S |
| Annotation · pièces jointes dans un commentaire | Joindre un fichier à une remarque sur un passage | Pièces jointes et mentions dans le compositeur | La boîte « Remarque… » sous une sélection ne prend que du texte | non | S |
| Annotation · fil sur une remarque | Discuter d'une remarque précise | Fils de discussion sur un message | Pas de fil attaché à un passage | non | S |
| Annotation · table des matières, impression | Sommaire et impression d'un long texte | PDF d'une page (`browser_pdf`), exports de page (`web/src/components/PageExtras.tsx`) | Pas de sommaire ni d'impression pour une longue réponse du chat | peu | S |
| Questions · réponse libre | Taper sa réponse dans la carte | « Choisis une option ou réponds simplement avec tes mots » ; champ libre seulement pour les plans (`web/src/components/TurnCards.tsx` l.136) | Pas de champ texte dans une carte de question ordinaire : il faut écrire dans la barre du bas | oui | S |
| Questions · contexte obligatoire | Jamais une question « nue » | Champ `why` affiché sous la question (`server/src/agent/richquestion.ts`, test `server/test/turn-cards.test.ts`) | Le champ est facultatif : rien n'empêche une question sans explication | peu | S |
| Code · commentaire sur une ligne | Commenter une ligne d'un fichier modifié par le bot | Remarque par fichier (`FileRemark.tsx`) ; diff par fichier (`SecretsFilesProviders.tsx`) | Pas de clic sur une ligne du diff pour y attacher une remarque | non | M |
| IA · « attendre la fin » ou « interrompre » | Choisir quand le bot lit un message envoyé pendant qu'il travaille | « Noté — {bot} le lit juste après l'étape en cours » (`web/src/i18n/fr.ts` `composer.noted`) ; bouton Stop | Pas de choix explicite « après ce travail » / « tout de suite » au moment d'envoyer | peu | S |
| Partage · export Obsidian, Notion | Envoyer une page ou un document vers son appli de notes | Export des notes en Markdown (`server/src/notesarchive.ts`), compétence `notes-obsidian`, connecteurs d'applis | Pas d'export direct d'une page ou d'une réponse vers Notion / Obsidian | peu | S |
| Code · revue guidée par chapitres | Le bot range un gros changement en chapitres, le plus important d'abord | Relecture par un autre bot, par lots, findings ancrés aux lignes (`server/src/peerreview.ts`) | Pas de présentation du changement en chapitres pour le patron | non | M |
| Partage · relecture d'un collègue | Relire une page à plusieurs avant publication et fusionner les remarques | Commentaire sur une page par le propriétaire (`web/src/components/PageComment.tsx`) | Un collègue ou un client ne peut pas laisser de remarques sur la page ; rien à fusionner | oui | M |

## 2. Écarté exprès

Aucune ligne PARTIEL / MANQUANT n'est écartée. (Les 17 lignes « NON REPRIS » de l'audit, hors de ce balayage, restent comme l'audit les a classées.)

## 3. Fait

- Plan relu avant d'agir → outil `plan_propose` et mode plan qui bloque tout changement avant l'accord (`server/src/agent/richquestion.ts`, `server/src/agent/planmode.ts`)
- Refuser en disant quoi changer → bouton « Le modifier » avec une note (`web/src/components/TurnCards.tsx` l.138)
- Approuver avec des notes → « Approuver avec une note » (`TurnCards.tsx` l.140, `PLAN_OPTIONS`)
- Diff entre deux versions du plan → étapes ajoutées / retirées (`planCard`, `plan.added` / `plan.removed`)
- Surligner et commenter un passage d'une réponse → `web/src/components/PassageComment.tsx`, `web/src/lib/passage.ts`
- Annoter la dernière réponse → même barre, sur toute réponse du bot
- Annoter une page HTML rendue → `web/src/components/PageComment.tsx`, couche `server/src/clientshared/pagecomment.ts`, tests `server/test/page-comment.test.ts`, `web/scripts/remarks.test.mjs`
- Annoter une image (stylo, repères numérotés) → `web/src/components/ImageAnnotate.tsx`
- Étiquettes rapides → « Explique ce passage », « Plus simple », « Trop long », « Un exemple » (`PassageComment.tsx`)
- Brouillons gardés → `web/src/lib/draftkeep.ts` (brouillon du compositeur par bot et conversation)
- Retour structuré (citation exacte + demande) → `web/src/lib/passage.ts`, `web/src/lib/remarks.ts`
- Choix multiples, réponse conseillée, « irréversible », images, 2 à 4 questions par carte → `server/src/agent/richquestion.ts` (`QUESTION_PROPS`), test `server/test/turn-cards.test.ts`
- Relecture IA ligne par ligne → `server/src/peerreview.ts` (lots, findings ancrés, passe de vérification)
- Consignes de revue à soi → règles du projet pour le relecteur (`server/src/reviewplus.ts` `projectRulesBlock`)
- « Demander à l'IA » sur un passage → « Explique ce passage » (`PassageComment.tsx`)
- Vue unique « ce qui t'attend », tous bots → `server/src/today.ts` `needsOf`, vue Aujourd'hui
- Graphique d'activité → `web/src/components/UsageChart.tsx`
- Liens de partage qui expirent → `server/src/publiclinks.ts` (24 h au plus, signature), tests `server/test/security-lot1.test.ts`
- Page des raccourcis clavier → `web/src/components/SettingsNavigation.tsx` (« Raccourcis clavier »)
- Aperçu de ce qui sera supprimé avant d'effacer un bot → `server/src/bottrash.ts` (« Ce qui sera supprimé »), corbeille
- Texte gardé si l'envoi échoue → le brouillon n'est vidé qu'après succès (`web/src/components/Composer.tsx` l.228), clé d'envoi unique au nouvel essai
- (§ À faire 9) Comparer deux versions d'une page → `PageDiffButton` (`web/src/components/PageExtras.tsx`, `web/src/components/PageVersions.tsx` l.74)

## 4. Doutes

- Les 2 lignes « NON VÉRIFIÉ » de l'audit (cibles tactiles de la barre d'outils, bannière « session remplacée ») : je n'ai rien trouvé pour la bannière (grep « autre onglet », « another tab ») ; elles n'étaient pas PARTIEL / MANQUANT, je ne les compte pas.
- Je n'ai pas regardé l'interface en vrai (pas de captures) : les boutons sont lus dans le code.
- `plan_propose` n'est imposé que quand le mode plan est allumé dans la conversation ; sinon c'est une consigne au bot (description de l'outil).
