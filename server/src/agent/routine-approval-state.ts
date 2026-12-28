/** Native approval continuation: identity comes only from the persisted paused turn, never from model text. */
import { q } from "../db.js";
import { approvals, type BotRecord } from "../store.js";
import type { Locale } from "../shared.js";
import type { PausedTurn } from "./loop.js";
import type { Trigger } from "./turn-request.js";
import { rows } from "../store.js";
import { noteOutcome } from "./executions.js";
import { forgetCall } from "./approval-wait.js";
export const approvalNotes:Record<Locale,{waiting:string;failed:string}>={
 en:{waiting:"Waiting for your approval",failed:"The requested approval was refused or its action did not succeed. Completion is unconfirmed."},
 fr:{waiting:"En attente de ton accord",failed:"L’accord demandé a été refusé ou l’action a échoué. Le résultat n’est pas confirmé."},
 es:{waiting:"Esperando tu aprobación",failed:"La autorización se rechazó o la acción falló. El resultado no está confirmado."},
 de:{waiting:"Wartet auf deine Zustimmung",failed:"Die Zustimmung wurde verweigert oder die Aktion ist fehlgeschlagen. Das Ergebnis ist nicht bestätigt."},
 it:{waiting:"In attesa della tua approvazione",failed:"L'approvazione è stata rifiutata o l'azione è fallita. Il risultato non è confermato."},
 pt:{waiting:"Aguardando sua aprovação",failed:"A aprovação foi recusada ou a ação falhou. O resultado não está confirmado."},
 zh:{waiting:"等待你的批准",failed:"批准被拒绝或操作失败，结果尚未确认。"},
 ja:{waiting:"承認待ち",failed:"承認が拒否されたか操作が失敗しました。結果は未確認です。"},
 ar:{waiting:"في انتظار موافقتك",failed:"رُفضت الموافقة أو فشل الإجراء. النتيجة غير مؤكدة."},
 hi:{waiting:"आपकी मंज़ूरी की प्रतीक्षा",failed:"मंज़ूरी नहीं मिली या कार्रवाई विफल रही। परिणाम की पुष्टि नहीं हुई है।"},
};
export function pausedRoutineRun(bot:BotRecord,held:PausedTurn|null|undefined):string|null{
 if(!held||held.origin!=="routine"||held.generation!==bot.generation||!held.spendKey?.startsWith("routine:"))return null;
 const approval=approvals.byId(held.approvalId);
 if(!approval||approval.userId!==bot.userId||approval.botId!==bot.id||approval.generation!==held.generation)return null;
 const id=held.spendKey.slice(8);
 return q.get(`SELECT x.id FROM routine_runs x JOIN routines r ON r.id=x.routine_id JOIN bots b ON b.id=r.bot_id
  WHERE x.id=? AND x.status='running' AND r.bot_id=? AND b.user_id=?`,id,bot.id,bot.userId)?id:null;
}

export function parkedRoutineWait(bot:BotRecord,runId:string,includeQueued=false):boolean{
 return !!q.get(`SELECT 1 FROM parked_approvals p JOIN approvals a ON a.id=p.approval_id
 WHERE p.bot_id=? AND p.generation=? AND p.spend_key=? AND p.parked_at IS NOT NULL AND a.user_id=? AND a.bot_id=p.bot_id
 AND (a.status='pending' OR (?=1 AND a.status IN ('allowed','always'))) AND a.consumed_at IS NULL`,bot.id,bot.generation,"routine:"+runId,bot.userId,includeQueued?1:0) || (includeQueued&&!!q.get(`SELECT 1 FROM bot_queue WHERE bot_id=? AND status IN ('pending','running','held','deferred')
 AND CASE WHEN json_valid(trigger) THEN json_extract(trigger,'$.spendScope')=? AND json_extract(trigger,'$.approvalResumeId') IS NOT NULL ELSE 0 END`,bot.id,"routine:"+runId));
}
export function parkedRoutineResume(bot:BotRecord,trigger:Trigger):{runId:string;approvalId:string}|null{
 if(trigger.kind!=="system"||trigger.origin!=="routine"||!trigger.approvalResumeId||!trigger.spendScope?.startsWith("routine:"))return null;
 const a=approvals.byId(trigger.approvalResumeId),id=trigger.spendScope.slice(8);
 if(!a||a.userId!==bot.userId||a.botId!==bot.id||a.generation!==bot.generation)return null;
 return q.get(`SELECT x.id FROM routine_runs x JOIN routines r ON r.id=x.routine_id JOIN bots b ON b.id=r.bot_id
 WHERE x.id=? AND x.status='running' AND r.bot_id=? AND b.user_id=?`,id,bot.id,bot.userId)?{runId:id,approvalId:a.id}:null;
}
export function parkedApprovalSucceeded(bot:BotRecord,id:string):boolean{
 const a=approvals.byId(id);if(!a||a.botId!==bot.id||a.userId!==bot.userId||!a.consumedAt)return false;
 const row=rows.get(bot.id,a.generation,a.seq);
 return row?.body.kind==="card"&&row.body.card.type==="approval"&&row.body.card.outcome==="done";
}

/** A resumed CLI that never carries out the exact approved call cannot retain an unused grant. */
export function retireUnverifiedParkedApproval(bot:BotRecord,id:string):void{
 if(parkedApprovalSucceeded(bot,id))return;
 const a=approvals.byId(id);
 if(a?.botId===bot.id&&a.userId===bot.userId){
  const card=rows.get(bot.id,a.generation,a.seq)?.body;
  if(card?.kind==="card"&&card.card.type==="approval"&&!card.card.outcome)noteOutcome(bot,a.id,a.consumedAt?"uncertain":"failed");
  forgetCall(id);
 }
}
