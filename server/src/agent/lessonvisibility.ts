import { memoryKeep } from "./memorykeep.js";
import { q } from "../db.js";

export interface LessonText {
  objective:string; summary:string; next_steps:string; reason:string; lesson:string; proof:string;
}

// A forgotten detail in the evidence also invalidates the derived recommendation.
export function visibleLesson(botId:string) {
  const filter = memoryKeep.derivativeFilter(botId);
  return (l:LessonText) => [l.objective,l.summary,l.next_steps,l.reason,l.lesson,l.proof].every(s => filter(s) === s);
}

export function experienceCount(userId:string, botId:string) {
  const visible = visibleLesson(botId);
  let count = 0, after = 0;
  for (;;) {
    const rows = q.all<LessonText & {id:number}>(`SELECT id, objective, summary, next_steps, reason, lesson, proof
      FROM work_lessons WHERE user_id=? AND bot_id=? AND status!='rejected' AND id>? ORDER BY id LIMIT 200`,userId,botId,after);
    count += rows.filter(visible).length;
    if (rows.length < 200) return count;
    after = rows[rows.length-1]!.id;
  }
}
