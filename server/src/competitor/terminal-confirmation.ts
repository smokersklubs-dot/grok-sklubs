/** Observe the executor after a mutation; a successful command alone is not proof
 * that a terminal exists or has disappeared. Never retry a mutation here. */
export async function confirmTerminalMutation(
  id: string, expectedPresent: boolean, readSessions: () => Promise<string[]>,
): Promise<string[]> {
  const observed = await readSessions();
  if (observed.includes(id) !== expectedPresent) {
    throw new Error("Terminal mutation could not be confirmed by observation");
  }
  return observed;
}
