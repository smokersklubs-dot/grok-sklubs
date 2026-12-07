# Moteur de personnalité et de comportement

## Existant (lu)

- Personnages, formes, couleurs, thèmes (`botthemes.ts`, `docs/experience/BIBLE-PERSONNAGES.md`) : **à conserver tels quels**.
- Style appris de l'utilisateur, règles de conversation (7 règles finales, consignes du bot en tête :
  `conversationrules.ts`), charte de marque du compte injectée dans tous les bots (PR 50), compétences « Chasser les
  signes d'IA » et « Goût des pages » (PR 47), langue de réponse (`nodguidance.ts languageLine`).

## Mesuré

Rien en hors ligne (le comportement dépend du modèle). Suite réelle prête : 7 scénarios « présente-toi » qui vérifient
la langue de la réponse et l'absence de jargon technique (API, LLM, token, prompt, noms d'outils).

## Cible

- I03 : mesurer la langue et l'absence de jargon sur les 7 langues.
- Ajouter des scénarios de constance (même personnage, même ton sur 5 messages) quand le harnais dans l'appli existe (I05).
- Aucun changement visuel ni de personnage.
