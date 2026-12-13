import { createHash } from "node:crypto";

/** Private fetch refs are stable per task and cannot contain caller-controlled Git syntax. */
export function deliveryBaseRef(taskId: string): string {
  return "refs/sklubot/delivery/" + createHash("sha256").update(taskId).digest("hex") + "/base";
}

/** Never publish work straight to a base/default branch. */
export function isDeliveryBranch(branch: string, base: string, defaultBranch: string): boolean {
  return !!branch && branch !== base && branch !== defaultBranch;
}

/** Serializes work against one clone in this server process; failed work never poisons the queue. */
export class CloneDeliveryQueue {
  private readonly tails = new Map<string, Promise<void>>();
  async run<T>(clone: string, work: () => Promise<T>): Promise<T> {
    const before = this.tails.get(clone) ?? Promise.resolve();
    const result = before.then(work);
    const tail = result.then(() => {}, () => {});
    this.tails.set(clone, tail);
    try { return await result; }
    finally { if (this.tails.get(clone) === tail) this.tails.delete(clone); }
  }
}
