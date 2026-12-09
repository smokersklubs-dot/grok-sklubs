import type { DatabaseSync } from "node:sqlite";

/** Refuse unrecognized post-v32 lineages BEFORE any backup, write or version stamp.
 * Schema markers are a conservative compatibility check, not a full certificate. */
export function assertReconciledLineage(db:DatabaseSync,version:number):void{
 const has=(name:string)=>!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
 const required:string[]=[];
 if(version>=33)required.push("validated_facts","fact_settings");
 if(version>=35)required.push("review_lists");
 if(version>=36)required.push("published_templates");
 if(version>=42)required.push("ma03_boards","ma03_members","ma03_entries");
 if(version>=43)required.push("ma03_plan","ma03_tasks");
 if(version>=44)required.push("ma03_reporting","ma03_report_batches");
 if(version>=45)required.push("ma03_report_receipts");
 if(version>=46)required.push("creative_director_projects");
 if(version>=47)required.push("creative_jobs");
 if(version>=48)required.push("creative_deliveries");
 if(version>=49)required.push("creative_game_projects");
 if(version>=50)required.push("creative_game_asset_bytes");
 if(version>=51)required.push("creative_game_checkpoints");
 if(version>=52)required.push("cm07_deliveries");
 const missing=required.filter(name=>!has(name));
 if(version>=34){
  const cols=new Set((db.prepare("PRAGMA table_info(plans)").all() as {name:string}[]).map(c=>c.name));
  for(const name of ["shared_agents","meetings"])if(!cols.has(name))missing.push("plans."+name);
 }
 const terminal=has("native_terminal_sessions")&&has("native_terminal_operations");
 // v37 terminal-only is the known branch exception; v38 also permits the
 // same branch after interruption between the audience and reconciliation steps.
 const terminalLineage=terminal&&(version===37||(version===38&&has("audience_holds")));
 if(version>=37&&!has("member_prefs")&&!terminalLineage)missing.push("member_prefs");
 if(version>=38&&!has("audience_holds"))missing.push("audience_holds");
 if(version>=39&&!terminal)missing.push("native_terminal_registry");
 if(version>=40&&!has("agent_ask_receipts"))missing.push("agent_ask_receipts");
 if(version>=41&&has("agent_ask_receipts")){
  const cols=new Set(db.prepare("PRAGMA table_info(agent_ask_receipts)").all().map(c=>c.name));
  for(const name of ["history_stored_at","recovery_text","recovery_checked_at","recovery_status"])if(!cols.has(name))missing.push("agent_ask_receipts."+name);
 }
 // Future creative/compute markers on a lower stamp may be a divergent branch.
 // Refuse rather than allowing CREATE IF NOT EXISTS to silently bless a mismatched table.
 const future = [[46,"creative_director_projects"],[47,"creative_jobs"],[48,"creative_deliveries"],[49,"creative_game_projects"],[50,"creative_game_asset_bytes"],[51,"creative_game_checkpoints"],[52,"cm07_deliveries"]] as const;
 for(const [introduced,table] of future)if(version<introduced&&has(table))missing.push("unexpected "+table);
 if(version>=52&&has("cm07_deliveries")){
  const cols=new Set(db.prepare("PRAGMA table_info(cm07_deliveries)").all().map(c=>c.name));
  for(const name of ["job_id","user_id","bot_id","generation","thread","manifest_digest","row_seq","created_at"])if(!cols.has(name))missing.push("cm07_deliveries."+name);
 }
 if(missing.length)throw Error("Unrecognized database migration lineage at version "+version+"; restore a matching backup or reconcile offline. Missing schema markers: "+missing.join(", ")+". Nothing was migrated.");
}
