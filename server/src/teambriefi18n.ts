/**
 * French of the server texts of the team brief, the follow-ups of unfinished work and the questions to a named person
 * (teambrief.ts, teamfollowup.ts, teamask.ts; Spec 09 V1-032/033/034). Other languages: lang/<code>.ts, same English keys.
 */
export const BRIEF_FR: Record<string, string> = {
  "Write the team brief as text.": "Écris la fiche de l'équipe sous forme de texte.",
  "The team brief is too long (6,000 characters at most).": "La fiche de l'équipe est trop longue (6 000 caractères au plus).",
  "Only the owner and the admins of this workspace can change its team brief.": "Seuls le propriétaire et les admins de cet espace peuvent modifier la fiche de l'équipe.",
  "Only the owner and the admins of this workspace can change its follow-ups.": "Seuls le propriétaire et les admins de cet espace peuvent régler les relances.",
  "Follow-ups: between 1 and 30 days.": "Relances : entre 1 et 30 jours.",
  "That person cannot reach this bot: choose someone on its access list.": "Cette personne n'a pas accès à ce bot : choisis quelqu'un de sa liste d'accès.",
  "This question was already answered.": "Cette question a déjà reçu une réponse.",
  "Write your answer.": "Écris ta réponse.",
  "This looks like a secret (a password, a key or a card number): it never goes in an answer. Secrets go in the vault.": "Ça ressemble à un secret (mot de passe, clé ou numéro de carte) : ça ne va jamais dans une réponse. Les secrets vont dans le coffre.",
  "review the result, then accept it or send it back with a note": "relis le résultat, puis accepte-le ou renvoie-le avec une remarque",
  "unblock it: {why}": "débloque-la : {why}",
  "say what is missing to unblock it": "dis ce qui manque pour la débloquer",
  "look at its pull request: merge it or close it": "regarde sa demande d'intégration : fusionne-la ou ferme-la",
  "check where it stands, then let it go on, restart it or stop it": "regarde où elle en est, puis laisse-la continuer, relance-la ou arrête-la",
  "(a priority in the team brief)": "(une priorité de la fiche de l'équipe)",
  "“{title}” — {state}, untouched for {days} day(s).": "« {title} » — {state}, sans mouvement depuis {days} jour(s).",
  "Proposed next step: {step}.": "Prochaine étape proposée : {step}.",
  "A gentle follow-up on work that was started and has not moved:": "Petite relance sur du travail commencé qui n'avance plus :",
  "Tell me if I should pick it up again, stop it, or what is missing.": "Dis-moi si je reprends, si j'arrête, ou ce qui manque.",
  "still in progress": "toujours en cours",
  "waiting for your review": "attend ta relecture",
  "still blocked": "toujours bloquée",
  "still being delivered": "toujours en livraison",
  "A follow-up on {n} unfinished task(s)": "Une relance sur {n} tâche(s) inachevée(s)",
  "{bot} wanted to ask {person}, but this question stays yours: money, deleting, the vault, your computer and what cannot be undone are decided by the owner only.": "{bot} voulait demander à {person}, mais cette question reste la tienne : l'argent, les suppressions, le coffre, ton ordinateur et ce qui ne peut pas être annulé, seul le propriétaire en décide.",
  "Question sent to {name}: “{question}”. Their answer comes back here.": "Question envoyée à {name} : « {question} ». Sa réponse reviendra ici.",
  "{name}, I need your decision: “{question}”. Answer under « Decisions waiting for you » in the workspace {workspace}.": "{name}, j'ai besoin de ta décision : « {question} ». Réponds dans « Décisions qui t'attendent » de l'espace {workspace}.",
  "{name} answered: “{answer}”": "{name} a répondu : « {answer} »",
};
