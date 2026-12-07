# Routeur de modèles

## Existant (lu)

- **Modes par bot** (`agent/modelmodes.ts`) : Équilibré (modèle du bot), Rapide (le moins cher au prix connu), Le plus
  fort (le plus cher), Gratuit (prix 0 ou `:free`), Auto (par message, selon la difficulté). Seuls les modèles déjà
  disponibles pour le compte sont choisis ; un modèle sans prix connu n'est jamais choisi en Rapide / Fort / Gratuit.
- **Pas de changement de modèle au milieu d'un tour** (cache et raisonnement liés au modèle) : le petit modèle sert aux
  passes annexes (`sidemodel.ts` : résumés, lecture condensée d'une longue page).
- **Routines et travail de fond** sur leur propre modèle (`workmodel.ts`, `routineplus.ts`).
- **Secours** : chaîne ordonnée, nouveaux essais avec attente exponentielle, secours vérifiés en arrière-plan avec un
  outil offert, priorité à un secours qui lit les images (`reliability.ts`, `backupmodels.ts`), santé des modèles.
- **Effort** demandé en tête de message (« réfléchis bien », « réponds vite », en 6 langues) (`messageeffort.ts`).

## Mesuré (07/12/2026)

- Difficulté : 27/37. Ratés : les demandes de code hors français (« script », « fix », « bug » absents de la liste),
  le chinois (texte court en caractères → « facile »), des questions simples contenant « code » ou « report ».
- Effort : 16/18 (le chinois manque).

## Cible

1. I02 : difficulté et effort dans les 7 langues ; compter les caractères CJK autrement que les lettres latines.
2. I04 : routeur **appris** : pour chaque domaine de la suite réelle, garder le taux de réussite par modèle et choisir le
   moins cher qui atteint le seuil ; repli sur la règle actuelle quand il n'y a pas de mesure. Toujours parmi les
   modèles déjà autorisés pour le compte.
