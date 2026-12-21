import { api } from "../api";
import { t as tr } from "../i18n";
import { useStore } from "../store";
import type { Row } from "../types";
import { sendKeysFor } from "../../../mobile/shared/sendKey";

/** Sends one message to the bot's chat (a send key makes a retried click harmless). Throws the server's error. */
export async function askBot(botId: string, text: string, o: { thread?: number; attachments?: string[] } = {}): Promise<Row> {
  const words = text.trim();
  if (!words) throw new Error(tr("studio.companion.empty"));
  const keys = sendKeysFor(botId), paths = o.attachments ?? [];
  const r = await api<{ row: Row }>("POST", `/bots/${botId}/messages`, {
    text: words, ...(paths.length ? { attachments: paths } : {}), ...(o.thread ? { thread: o.thread } : {}),
    clientKey: keys.keyFor(JSON.stringify([words, paths, o.thread ?? 0])),
  });
  keys.done();
  useStore.getState().addRows(botId, [r.row]);
  return r.row;
}
