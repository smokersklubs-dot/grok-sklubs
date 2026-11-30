# Balayage ligne par ligne : AUDIT-AI-TEAMMATES (code-with-antonio/ai-teammates)

Date : 30/11/2026. Lecture seule : aucun code, test ou document existant n'a été modifié. Les tests n'ont pas été relancés. Le code d'ai-teammates n'a pas été ouvert (il n'a pas de licence : idées seulement) : tout vient de `AUDIT-AI-TEAMMATES.md` et du code de Sklubot tel qu'il est aujourd'hui.

**Résumé.** J'ai relu une par une les **10 lignes** à revoir : 6 PARTIEL (l. 11, 14, 17, 21, 28, 41), 2 MANQUANT (l. 31, 32), la ligne « non vérifiée » (l. 30) et l'écart n° 4 (« ne jamais rendre une demande à un bot qui l'a déjà eue »), qui n'a pas de ligne à lui. Résultat : **6 FAIT, 4 PARTIEL, 0 MANQUE, 0 ÉCARTÉ** (la partie « service de suivi tiers » de la l. 41 est écartée exprès, sans changer le compte). Les 6 points « À faire » sont couverts par ces lignes.

En clair : les heures d'ordinateur ont leur plafond, les ordinateurs sans bot sont arrêtés, la boucle « je te rends la demande » est stoppée même après un redémarrage, l'écran du bot passe en plein écran sans se reconnecter. Il reste trois petites consignes de prompt (ne pas dire « je retiens » sans enregistrer, ne pas s'attribuer le travail d'un coéquipier, un vrai geste « montre-moi ton écran » qui poste une capture dans le chat) et un registre d'usage sans clé anti-doublon.

## 1. Ce qui manque encore

| Repère dans l'audit | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| l. 11 (+ à faire n° 2) | « Montre-moi ton écran » : le bot poste une image de son écran dans la discussion ; ses captures de travail restent hors du chat | `screen_view` est pour le bot seul (`server/src/agent/tools.ts:141`) ; étapes repliées dans le chat ; l'écran en direct s'ouvre tout seul quand le bot s'en sert (`web/src/lib/autoscreen.ts`) | Aucun outil ni consigne pour publier une capture dans le chat à la demande (grep `screen_show`, `show me your screen` : rien) | oui | S |
| l. 17 (+ à faire n° 3) | Ne jamais dire « je retiens » sans enregistrer vraiment | « Search before you say "I don't know" » (`server/src/agent/conversationrules.ts:45`) ; `memory_search` avant de faire répéter (`agent/prompt.ts:186`) ; relance des promesses de travail (`agent/promises.ts`) | Rien n'interdit ni ne repère « je retiens / je m'en souviendrai » sans `memory_save` dans le même tour | oui | S |
| l. 21 (+ à faire n° 4) | Dans un groupe, ne pas présenter le travail d'un coéquipier comme le sien | Liste des membres donnée à chaque bot (`agent/team.ts:222`) ; « Ce que tu passes à un coéquipier reste à toi : vérifie » (`conversationrules.ts:48`) | La consigne « ne t'attribue pas ce qu'un autre a fait » n'existe pas | peu | S |
| l. 30 | Un nouvel essai ne compte pas deux fois la dépense | Les paiements ont une table anti-doublon (`server/src/credits.ts:169`, `billing_events`) | Le registre `usage` s'écrit par simple ajout (`server/src/usage.ts:180-218`) sans clé d'idempotence | non | S |

## 2. Écarté exprès

| Élément | Raison |
|---|---|
| l. 41, envoi des erreurs à un service de suivi tiers | A-FAIRE § 4 : « Statistiques d'usage activées par défaut… Sklubot n'envoie rien ; à garder ». |
| Code, textes et compétences du dépôt | A-FAIRE § 4 : « Code d'ai-teammates — Aucun fichier de licence = tous droits réservés ». |

## 3. Fait

- l. 14, écran côté ↔ plein écran sans reconnexion, Échap au bureau quand on a la main → `web/src/components/ScreenFrame.tsx:9`, `:52` (plein écran du même cadre), `ComputerViewer.tsx:270-272`
- l. 28 et à faire n° 6, plafond « heures d'ordinateur » séparé → `server/src/computerhours.ts`, `web/src/components/ComputerHours.tsx` (Réglages → Consommation, `COMPUTER_HOURS_MONTH` en hébergé)
- l. 31, ordinateurs inactifs arrêtés (et endormis au plafond) → `server/src/computer.ts` (`sweepIdleMachines`), `computerhours.ts`
- l. 32 et à faire n° 5, ordinateurs sans bot arrêtés (jamais supprimés), au démarrage et toutes les heures → `server/src/computerhours.ts`
- l. 41, une ligne par action (qui, coût, issue), en ajout seul → `server/src/journal.ts`
- Écart n° 4 et à faire n° 1, refus de rendre une demande à un bot qui l'a déjà passée, gardé en base → `server/src/agent/team.ts:37` (règle « bounce »), `agent/budgetstore.ts` ; test `turn-guards.test.ts`

## 4. Doutes

- l. 14 : le passage en plein écran se fait par le plein écran du navigateur sur le même cadre, donc sans reconnexion ; je n'ai pas trouvé de panneau qui se « déplace » du côté vers une grande fenêtre comme dans la source. Compté FAIT pour ce qui compte (pas de coupure).
- l. 2 (« nettoyage d'un conteneur orphelin si la création échoue », non vérifié dans l'audit) : en partie couvert par l'arrêt horaire des ordinateurs sans bot (`computerhours.ts`), mais je n'ai pas vérifié le chemin d'échec de la création elle-même.
- l. 31 : les ordinateurs inactifs sont endormis par `sweepIdleMachines` (`linux.ts`) ; je n'ai pas relu le délai exact.
