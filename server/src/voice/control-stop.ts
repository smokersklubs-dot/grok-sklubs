/** Only the authenticated bot owner may end that bot's own paired-device control from a call. */
export function stopVoiceControl(o: {
  actorId: string; ownerId: string; botId: string;
  devices: () => readonly { id: string; session?: { botId: string } | null }[];
  interrupt: () => boolean;
  stopDevice: (deviceId: string) => boolean;
}): { accepted: boolean; interrupted: boolean; devices: number } {
  if (o.actorId !== o.ownerId) return { accepted: false, interrupted: false, devices: 0 };
  const interrupted = o.interrupt();
  let devices = 0;
  for (const d of o.devices()) if (d.session?.botId === o.botId && o.stopDevice(d.id)) devices++;
  // These are Stop requests, not confirmation of the physical computer having acted.
  return { accepted: true, interrupted, devices };
}
