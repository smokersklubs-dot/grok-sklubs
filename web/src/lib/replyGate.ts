/**
 * Which audio replies of a server call may still be played (and so move the bot's mouth). Two ways a reply goes stale:
 * - the user interrupted: the sentences the server sent before it read « interrupt » are dropped until the server
 *   confirms each interruption with `barge_in` (server/src/voice/session.ts and realtime.ts always answer one);
 * - any cut (the Interrupt button, `barge_in`, hanging up) while a reply is still being decoded: it must not start after.
 */
export interface ReplyGate {
  /** A reply arrives: its ticket, or null when it is stale already. */
  ticket(): number | null;
  /** After decoding: whether the reply holding this ticket may still start. */
  valid(ticket: number): boolean;
  /** Playback was stopped (anything being decoded is dropped). */
  stopped(): void;
  /** The user's « interrupt » was sent: replies are stale until the server confirms it. */
  interrupted(): void;
  /** The server's `barge_in`: one interruption confirmed (or the server cut by itself, on the user's voice). */
  confirmed(): void;
}

export function createReplyGate(): ReplyGate {
  let epoch = 0;
  let unconfirmed = 0;
  return {
    ticket: () => (unconfirmed ? null : epoch),
    valid: (ticket) => !unconfirmed && ticket === epoch,
    stopped: () => { epoch++; },
    interrupted: () => { epoch++; unconfirmed++; },
    confirmed: () => { epoch++; if (unconfirmed) unconfirmed--; },
  };
}
