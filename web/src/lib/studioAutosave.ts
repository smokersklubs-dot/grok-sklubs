/**
 * When the video editor saves by itself (useStudioAutosave.ts). A change waits for a quiet moment (`delay`, 1.5 s after
 * the last edit) and never longer than `maxWait` while edits keep coming, so a long drag or a typing spree is written
 * once, not on every keystroke. One save at a time: a change made while saving is written right after. A failed save
 * keeps the work in the editor and waits for the next change or for `retry()`: nothing is lost and nothing loops.
 * `flush()` writes what is pending now (leaving the page, the window losing focus); `keep(name)` writes a named version.
 *
 * Every save is a draft the server folds into the previous draft (server/src/videostudio.ts), so autosaving does not
 * fill the project's history: it holds the named versions, the bot's versions and at most one draft on top.
 * Pure (timers and clock injected), so the timing rules are tested in web/scripts/studio-autosave.test.mjs.
 */
export type SaveState = "saved" | "pending" | "saving" | "error";
export interface AutosaveOptions {
  /** Writes the montage as it is at that moment: a draft, or a named version when `note` is given. */
  save: (note?: string) => Promise<void>;
  onState: (state: SaveState, error?: unknown) => void;
  delay?: number;
  maxWait?: number;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
}
export interface Autosaver {
  /** Something changed in the montage. */
  change(): void;
  /** Saves what is pending now (resolves once it is written, or failed). */
  flush(): Promise<void>;
  /** Saves again after a failure. */
  retry(): Promise<void>;
  /** Saves a named version now (whatever is pending is included). */
  keep(note: string): Promise<void>;
  /** True while something is not written yet. */
  pending(): boolean;
  dispose(): void;
}

export function autosaver(o: AutosaveOptions): Autosaver {
  const delay = o.delay ?? 1500, maxWait = o.maxWait ?? 10_000;
  const now = o.now ?? (() => Date.now());
  const setTimer = o.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = o.clearTimer ?? (id => clearTimeout(id as ReturnType<typeof setTimeout>));
  let timer: unknown = null, firstChange = 0, changes = 0, written = 0;
  let running: Promise<void> | null = null, failed = false, disposed = false;
  const state = (s: SaveState, error?: unknown) => { if (!disposed) o.onState(s, error); };
  const stop = () => { if (timer !== null) { clearTimer(timer); timer = null; } };
  const schedule = () => {
    stop();
    if (disposed) return;
    const wait = Math.max(0, Math.min(delay, maxWait - (now() - firstChange)));
    timer = setTimer(() => { timer = null; void write(); }, wait);
  };
  /** One save; `note` makes it a named version and is sent even when nothing changed. */
  const write = async (note?: string): Promise<void> => {
    if (running) { await running.catch(() => {}); return note === undefined ? (changes !== written ? write() : undefined) : write(note); }
    if (note === undefined && changes === written) return;
    stop();
    const target = changes;
    state("saving");
    running = o.save(note);
    try {
      await running;
      written = target; failed = false;
      if (changes !== written) { firstChange = now(); state("pending"); schedule(); } else state("saved");
    } catch (error) {
      failed = true;
      state("error", error);
    } finally { running = null; }
  };
  return {
    change() {
      if ((changes === written || failed) && !running) firstChange = now();
      changes++;
      if (running) return; // written right after the save in progress
      state("pending");
      schedule();
    },
    flush: () => write(),
    retry: () => { failed = false; return write(); },
    keep: note => write(note),
    pending: () => changes !== written || failed,
    dispose() { disposed = true; stop(); },
  };
}
