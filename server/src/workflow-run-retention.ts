/** Retain live workflows and the evidence still needed by an unfinished native routine.
 * The just-finished run is also protected until a later prune so the caller can still
 * receive its result even if more than the history limit of newer runs finished first.
 * Only terminal, unlinked history of this owner and draft may be collected. */
export const WORKFLOW_RUN_PRUNE_SQL = `DELETE FROM workflow_runs
  WHERE owner_id = ? AND draft_id = ? AND id != ?
    AND status IN ('ok','error')
    AND NOT EXISTS (
      SELECT 1 FROM routine_runs rr JOIN routines r ON r.id=rr.routine_id
      JOIN bots b ON b.id=r.bot_id
      WHERE rr.id=workflow_runs.routine_run_id AND rr.status='running'
        AND b.user_id=workflow_runs.owner_id
    )
    AND id NOT IN (
      SELECT id FROM workflow_runs WHERE owner_id = ? AND draft_id = ?
      ORDER BY started_at DESC, rowid DESC LIMIT ?
    )`;
