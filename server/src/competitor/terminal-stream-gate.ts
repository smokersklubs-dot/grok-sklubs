/**
 * Serialize a socket's observational capture and its one explicit input.
 * A write can wait for an already running read; no second write or read can queue.
 * No operation is retried. The caller must revalidate authorization/connection
 * immediately before dispatching its write. Cross-process ownership stays in SQLite.
 */
export function terminalStreamGate() {
  let reading: Promise<void> | null = null;
  let writing = false;
  function read(run: () => Promise<void>): Promise<void> | null {
    if (reading || writing) return null;
    const task = Promise.resolve().then(run);
    reading = task;
    // Keep an explicit rejection handler without creating an unhandled finally promise.
    const clear = () => { if (reading === task) reading = null; };
    void task.then(clear, clear);
    return task;
  }
  function write(run: () => Promise<void>): Promise<void> | null {
    if (writing) return null;
    writing = true;
    const previous = reading;
    return (async () => {
      try {
        if (previous) await previous.catch(() => {});
        await run();
      } finally { writing = false; }
    })();
  }
  return { read, write };
}
