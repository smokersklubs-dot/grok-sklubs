import type { Post } from "./socialApi";
import type { Issue } from "../../../../server/src/social-text.js";

/** Only deliveries being decided now can block that approval. Past failures stay in the queue. */
export function approvalBlocker(post: Pick<Post, "deliveries">): Issue | undefined {
  for (const delivery of post.deliveries) {
    if (delivery.status !== "awaiting_approval") continue;
    const issue = delivery.issues.find(i => i.blocking);
    if (issue) return issue;
  }
}
