/** Independent safety guards for the existing Chantier runner, not a second scheduler. */
export function currentAttempt(
  chantier: { status: string } | null,
  task: { state: string; goalId: string | null; attempts: number } | null,
  last: { id: string; result: string } | null,
  expected: { goalId: string; n: number; attemptId: string },
): boolean {
  return !!chantier && ["running", "waiting_owner"].includes(chantier.status) &&
    !!task && task.state === "checking" && task.goalId === expected.goalId && task.attempts === expected.n &&
    !!last && last.id === expected.attemptId && last.result === "running";
}
