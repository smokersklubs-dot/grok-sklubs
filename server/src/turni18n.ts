/** French texts of the turn-control batch (L63, L64, L72, L78, L79, L83, L84, L94, L97, L98), merged into i18n.ts FR. */
export const TURN_FR: Record<string, string> = {
  // OBT-013 (agent/botdelete.ts)
  "Deleting bots": "Supprime des bots", "delete bots": "supprimer des bots", "Allow {bot} to delete the bot {names}?": "Autoriser {bot} à supprimer le bot {names} ?", "Allow {bot} to delete {n} bots: {names}?": "Autoriser {bot} à supprimer {n} bots : {names} ?",
  "Each one goes to the trash with its conversations, memory and routines: you can restore it for {days} days.": "Chacun part à la corbeille avec ses conversations, sa mémoire et ses routines : tu peux le restaurer pendant {days} jours.",
  "{bot} deleted: {names}. They stay {days} days in the trash.": "{bot} a supprimé : {names}. Ils restent {days} jours dans la corbeille.",
  // OBT-052 (convshareroutes.ts)
  "Type the bot's name to confirm.": "Tape le nom du bot pour confirmer.",
  // OBT-025 / OBT-029 (turncontrolroutes.ts)
  "Write the new text.": "Écris le nouveau texte.", "This message already waits in a thread.": "Ce message attend déjà dans un fil.", "Several messages were joined into this one: it can be removed, not moved.": "Plusieurs messages ont été réunis dans celui-ci : il peut être retiré, pas déplacé.", "This message cannot move further, or the bot has already read it.": "Ce message ne peut pas aller plus loin, ou le bot l'a déjà lu.", "Several messages were joined into this one: it can be removed, not edited.": "Plusieurs messages ont été réunis dans celui-ci : tu peux le retirer, pas le modifier.",
  // OBT-076 (threadmeta.ts)
  "That thread does not exist.": "Ce fil n'existe pas.", "The bot is working in this thread: wait for it to finish, or stop it, then delete.": "Le bot travaille dans ce fil : attends qu'il ait fini, ou arrête-le, puis supprime.", "Too late: this thread is already deleted.": "Trop tard : ce fil est déjà supprimé.",
  // OBT-043 (turncontrolroutes.ts)
  "This wait is already over.": "Cette attente est déjà terminée.", "Wait cancelled: {bot} will not come back to this by itself ({reason}).": "Attente annulée : {bot} ne reviendra pas dessus tout seul ({reason}).",
  // OBT-183 (native/sendhold.ts)
  "Sending the email to {to} in {n} s.": "Envoi de l'e-mail à {to} dans {n} s.", "Sending the email in {n} s.": "Envoi de l'e-mail dans {n} s.", "Too late: this message was already sent.": "Trop tard : ce message est déjà parti.",
  // L94 (agent/steering.ts, turncontrolroutes.ts)
  "The server restarted before I read your note: “{note}”. It is kept — press « Resume my note » to send it again.": "Le serveur a redémarré avant que je lise ta note : « {note} ». Elle est gardée — appuie sur « Reprendre ma note » pour la renvoyer.",
  "This note was already sent again, or is gone.": "Cette note a déjà été renvoyée, ou n'existe plus.",
  // L63 (agent/stopcommand.ts)
  "{n} helper(s)": "{n} assistant(s)", "{n} background task(s)": "{n} tâche(s) de fond", "{n} teammate(s) working for me": "{n} coéquipier(s) qui travaillai(en)t pour moi",
  "Stopped at your request.": "Arrêtée à ta demande.",
  "Heavy routine: postponed to {time}, when the night window opens.": "Routine lourde : reportée à {time}, à l'ouverture de la plage de nuit.",
  "Too many items already wait for this routine: skipped.": "Trop d'éléments attendent déjà cette routine : passé.",
  "{n} planned new try(ies) of a routine": "{n} nouvel(s) essai(s) de routine prévu(s)",
  " Also stopped: {list}.": " Arrêté aussi : {list}.", "Also stopped: {list}.": "Arrêté aussi : {list}.",
  "Everything is stopped.": "Tout est arrêté.",
  " {n} waiting message(s) or follow-up(s) were cancelled.": " {n} message(s) ou suite(s) en attente annulé(s).",
  " Nothing was waiting.": " Rien n'attendait.",
  " What was already done is kept.": " Ce qui était déjà fait est gardé.",
  " {n} message(s) still wait and will run next — « Stop all » cancels them.": " {n} message(s) attend(ent) encore et passera(ont) ensuite — « Tout arrêter » les annule.",
  // L78 (agent/sidequestion.ts)
  "↪ Side answer:": "↪ Réponse à côté :",
  "↪ I have no quick answer to that. Send it with /apres and I will look into it after the current task.": "↪ Je n'ai pas de réponse rapide. Envoie-la avec /apres et je m'en occupe après la tâche en cours.",
  "I could not answer the side question just now ({detail}). The work under way is not affected.": "Je n'ai pas pu répondre à la question à côté ({detail}). Le travail en cours n'est pas touché.",
  // L72 (agent/loop.ts stepLimitReached, agent/autocontinue.ts)
  "I reached {n} steps and the work is moving forward: I am carrying on on my own ({left} more time(s) at most).": "J'ai atteint {n} étapes et le travail avance : je continue tout seul ({left} fois de plus au maximum).",
  "I stopped after {n} steps: the last stretch was not moving forward, so I did not carry on by myself. Tell me how to go on, or press Continue.": "Je me suis arrêté après {n} étapes : la dernière série n'avançait pas, donc je n'ai pas continué tout seul. Dis-moi comment continuer, ou appuie sur Continuer.",
  // L84 (agent/endcheck.ts)
  "End check: the work still looks unfinished ({reason}), and I already went back to it {n} times. Tell me how to go on.": "Contrôle de fin : le travail semble encore inachevé ({reason}), et j'y suis déjà retourné {n} fois. Dis-moi comment continuer.",
  "End check: not finished yet ({reason}). I am going back to it ({n}/{max}).": "Contrôle de fin : pas encore fini ({reason}). J'y retourne ({n}/{max}).",
  "End check: this needs you before it can be finished — {reason}": "Contrôle de fin : il faut ton aide pour finir — {reason}",
  "End check: this work is blocked — {reason}": "Contrôle de fin : ce travail est bloqué — {reason}",
  // L97 (agent/waitlater.ts)
  "⏰ I will come back to this in {min} min (around {time}): {reason}": "⏰ Je repasse dans {min} min (vers {time}) : {reason}",
  "⏰ I will come back to this on {when}: {reason}": "⏰ Je repasse le {when} : {reason}",
  "back at {time}": "de retour à {time}",
  "back in {min} min": "de retour dans {min} min", "Coming back later": "Repasse plus tard",
  "You refused {n} actions in a row: I stop deciding alone here and ask you for each action until your next message.": "Tu as refusé {n} actions de suite : j'arrête de décider seul ici et je te demande chaque action jusqu'à ton prochain message.",
  "You refused {n} actions in a row in this conversation: I ask you for each one until your next message.": "Tu as refusé {n} actions de suite dans cette discussion : je te demande chacune jusqu'à ton prochain message.",
  // L79 (agent/richquestion.ts)
  "Proposing a plan": "Propose un plan",
  // L98 (agent/undoable.ts)
  "{bot} updated your shared profile ({fields}).": "{bot} a mis à jour ton profil partagé ({fields}).",
  "{bot} saved a new skill: {name}.": "{bot} a enregistré une nouvelle compétence : {name}.",
  "{bot} changed its skill: {name}.": "{bot} a modifié sa compétence : {name}.",
  "{bot} paused the routine {name}.": "{bot} a mis en pause la routine {name}.",
  "{bot} changed the routine {name}.": "{bot} a modifié la routine {name}.",
};
