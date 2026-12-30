// This module is also loaded directly by Node's native TypeScript test runner.
import { VisemeChannel } from "../../../server/src/clientshared/companionVisemes.ts";

/** A transient visual channel. No audio, transcript, store mutation or cross-bot broadcast.
 * A new call supersedes even a previous call for the same bot.
 */
type Listener = (level: number) => void;

export class PlaybackMotionChannel {
  private scope: { botId: string; level: number; at: number } | null = null;
  private listeners = new Map<string, Set<Listener>>();

  private now: () => number;
  readonly visemes: VisemeChannel;
  constructor(now: () => number = Date.now) {
    this.now = now;
    this.visemes = new VisemeChannel(now);
  }

  begin(botId: string): (level: number) => void {
    this.clear();
    const scope = { botId, level: 0, at: this.now() };
    this.scope = scope;
    return (level) => {
      if (this.scope !== scope || !Number.isFinite(level) || level < 0 || level > 1) return;
      scope.level = level;
      scope.at = this.now();
      this.emit(botId, level);
    };
  }

  clear() {
    this.visemes.clear();
    const current = this.scope;
    this.scope = null; // invalidate old publishers before notifying listeners
    if (current) this.emit(current.botId, 0);
  }

  subscribe(botId: string, listener: Listener, maxAgeMs: number): () => void {
    const listeners = this.listeners.get(botId) ?? new Set<Listener>();
    listeners.add(listener);
    this.listeners.set(botId, listeners);
    listener(this.scope?.botId === botId && this.now() - this.scope.at <= maxAgeMs ? this.scope.level : 0);
    return () => {
      listeners.delete(listener);
      if (!listeners.size && this.listeners.get(botId) === listeners) this.listeners.delete(botId);
    };
  }

  private emit(botId: string, level: number) {
    // A view being disposed must not interrupt the actual audio transport.
    for (const listener of this.listeners.get(botId) ?? []) { try { listener(level); } catch { /* presentation only */ } }
  }
}

export const playbackMotion = new PlaybackMotionChannel();
export const currentNativeViseme = (botId: string) => playbackMotion.visemes.read(botId);
