/**
 * Audit 13: the « Nouvelle routine » screen used to store its English instruction for the model as the user's message
 * ("[New routine, from the « Nouvelle routine » screen] Set up a routine … : <the user's words> …"). New messages now
 * store the user's own words (newwork.ts). Rows written before are never rewritten (the stored conversation stays as it
 * was); they are only shown with the user's words, here, for the chat (web) and the sidebar preview (store.ts).
 */
const ROUTINE = /^\[New routine, from the « Nouvelle routine » screen\] Set up a routine for this with routine_create \(ask me only what you need, such as the time or the time zone, if it is not in my words\): ([\s\S]*?)( It should run each time the thing it watches happens\.| It should run at set times\.)?( It only tells me what it found; it changes nothing\.)?$/;
const CHECKIN = /^\[New check-in, from the « Nouvelle routine » screen\] Set this up as a check-in that only looks and tells me, never acts \(checkins_set if it fits, else a routine that only reports\): ([\s\S]*)$/;

/** The user's own words of an old « Nouvelle routine » message; any other text as it is. */
export function ownWordsOf(text: string): string {
  const m = ROUTINE.exec(text) ?? CHECKIN.exec(text);
  return m ? m[1].trim() || text : text;
}
