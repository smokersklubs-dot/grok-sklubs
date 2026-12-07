# Système multi-agent

## Existant (lu)

- Messages entre bots, avec la marque « a lu du contenu extérieur » qui rend le destinataire prudent (`agent/team.ts`).
- Salons : « qui répond » en mode auto — mention d'abord, puis passe gratuite par nom ou par mots du rôle, puis petit
  modèle (≤ 160 jetons, coupé à 1,5 s) ; le routage ne change jamais les droits du bot choisi (`roomrouting.ts`).
- Table ronde, recrutement de bots, règles « qui peut demander à qui » (ouvert / hiérarchie), assistants en file au-delà
  de 4, rapport au format imposé (`askrules.ts`, `recruit.ts`, `roundtable.ts`), budget de salon (`roombudget.ts`).

## Mesuré (07/12/2026)

- Nom cité sans @ : 4/4.
- « C'est une tâche ? » : 11/21 (rien hors FR/EN).
- Passe par mots du rôle : 2/4 — prudente par conception (elle exige un mot du rôle), le petit modèle prend le relais.

## Cible

- I02 : `looksLikeTask` dans les 7 langues.
- I05 : scénarios de supervision dans l'appli (délégation, rapport, arrêt d'un assistant bloqué), mesure du coût du
  routage par modèle.
