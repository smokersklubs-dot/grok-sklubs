/** Platform item 10: the offline store of the app, in a JSON file of the app's own documents folder (kept across restarts). https://docs.expo.dev/versions/v58.0.0/sdk/filesystem/ (File, Paths.document, text(), write()) */
import { File, Paths } from "expo-file-system";
import { createOfflineStore } from "./offlineDrafts";

const file = () => new File(Paths.document, "sklubot-offline.json");
export const offline = createOfflineStore({
  read: async () => { const f = file(); return f.exists ? await f.text() : null; },
  write: async (s) => { const f = file(); if (!f.exists) f.create(); f.write(s); },
});
