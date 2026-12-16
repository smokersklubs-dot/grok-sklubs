// Inspect the live call state at dispatch time, before sending a device request.
// No transcript, audio or deferred action is stored. Each call deregisters only itself.
type Probe = { owner: string; pending: () => boolean };
const speech = new Map<string, Set<Probe>>();
export function trackOwnerSpeech(owner: string, botId: string, pending: () => boolean) {
  const entry = { owner, pending };
  const calls = speech.get(botId) ?? new Set<Probe>();
  calls.add(entry);
  speech.set(botId, calls);
  return () => {
    calls.delete(entry);
    if (!calls.size && speech.get(botId) === calls) speech.delete(botId);
  };
}
export function awaitingOwnerSpeech(owner: string, botId: string): boolean {
  const calls = speech.get(botId);
  if (calls) for (const call of calls) if (call.owner === owner && call.pending()) return true;
  return false;
}

/** Only the authenticated bot owner may end that bot's own paired-device control from a call. */
export function stopVoiceControl(o: {
  actorId: string; ownerId: string; botId: string;
  devices: () => readonly { id: string; session?: { botId: string } | null; asking?: { botId: string; kind: string } | null }[];
  interrupt: () => boolean;
  stopDevice: (deviceId: string) => boolean;
}): { accepted: boolean; interrupted: boolean; devices: number } {
  if (o.actorId !== o.ownerId) return { accepted: false, interrupted: false, devices: 0 };
  const interrupted = o.interrupt();
  let devices = 0;
  for (const d of o.devices()) {
    const awaiting = !d.session && d.asking?.kind === "session" && d.asking.botId === o.botId;
    if ((d.session?.botId === o.botId || awaiting) && o.stopDevice(d.id)) devices++;
  }
  // These are Stop requests, not confirmation of the physical computer having acted.
  return { accepted: true, interrupted, devices };
}
