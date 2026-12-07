# Architecture de la mémoire

Voir aussi [`docs/MEMOIRE.md`](../MEMOIRE.md) (guide utilisateur).

## Existant (lu)

- Notes par bot, datées, avec confiance (une fois / confirmée / contestée), corbeille 30 jours, historique d'édition,
  anti-doublon qui distingue noms, nombres et jours (`agent/memory.ts`, `memorybook.ts`, `memorytidy.ts`).
- Apprentissage automatique (sur un mot de correction, tous les 20 messages), jamais pour les sujets sensibles ni les
  secrets sans demande explicite (`sensitive.ts`).
- Rappel automatique avant chaque message tapé par l'utilisateur : BM25 FR+EN, fraîcheur, confiance (`recall.ts`) ;
  option « Mémoire par le sens » (embeddings OpenAI ou Mistral du compte), fusion RRF (`semantic.ts`, `semanticrecall.ts`).
- Mémoire de salon, recherche dans les conversations (FTS5), « Où on s'était arrêté », leçons de travail.
- Notes proposées de l'extérieur « à vérifier » (accès d'équipe, PR 46).

## Mesuré (07/12/2026)

- Rappel : 41/47. Les 30 questions françaises du banc existant : 28/30 (comme le banc d'origine). Ratés : le chinois
  (aucun mot isolé sans espaces), et toute question dans une autre langue que la note (« Who is our usual carrier? »
  pour une note en français).
- Sujets sensibles : 12/23. Ratés : formes de mots (« diabétique »), anglais courant (« diabetes »), et toutes les
  langues hors FR/EN. **Risque vie privée.**
- Secrets : 9/12. Ratés : « contraseña: », « Passwort: », « 密码： ».

## Cible

1. I02 : listes sensibles et secrets dans les 7 langues, avec formes courantes ; bigrammes pour le chinois dans
   `tokenize` ; garder la règle « jamais sans accord ».
2. Rappel inter-langues : passer par la mémoire par le sens quand elle est allumée (déjà en place) ; sinon le dire.
3. Mesurer la mémoire entre deux conversations dans la suite réelle (I03).
