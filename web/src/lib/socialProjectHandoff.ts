import { api } from "../api";
import { useStore } from "../store";
import { createSocialHandoffInbox, resolveSocialHandoff } from "./projectHandoff";
import type { ProjectHandoff } from "../../../server/src/clientshared/projecthandoff";
import type { Post } from "../components/social/socialApi";

const inbox = createSocialHandoffInbox();
const owner = () => useStore.getState().user?.id;
useStore.subscribe((next, prev) => {
  if (next.user?.id !== prev.user?.id || (prev.view === "social" && next.view !== "social")) inbox.clear();
});
export const pendingSocialHandoff = () => inbox.peek(owner());
export const consumeSocialHandoff = (result: NonNullable<ReturnType<typeof pendingSocialHandoff>>) => inbox.consume(result, owner());

export async function openSocialHandoff(project: ProjectHandoff) {
  const checked = await resolveSocialHandoff(project, owner, (id, account) => api<{post:Post}>("GET", "/social/posts/" + encodeURIComponent(id), undefined, undefined, account));
  if (checked.kind !== "ready") return checked.kind;
  if (!inbox.put(checked, owner())) return "obsolete";
  useStore.getState().setView("social");
  return "ready";
}
