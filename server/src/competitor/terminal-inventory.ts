/** Inventory must be complete: a tail-only Docker result can hide a live session. */
export const TERMINAL_INVENTORY_BYTES = 96_000;

export async function collectTerminalInventory<T extends {stdout: Buffer}>(
  execute: (sink: (chunk: Buffer) => Promise<void>) => Promise<T>,
): Promise<T> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  let overflow = false;
  const result = await execute(async chunk => {
    bytes += chunk.length;
    if (overflow || bytes > TERMINAL_INVENTORY_BYTES) {
      overflow = true;
      throw Error("Incomplete terminal inventory");
    }
    chunks.push(Buffer.from(chunk));
  });
  // Some executors convert a sink failure into an ordinary exit result.
  if (overflow) throw Error("Incomplete terminal inventory");
  return {...result, stdout: Buffer.concat(chunks)};
}
