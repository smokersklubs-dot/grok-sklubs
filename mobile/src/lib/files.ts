/**
 * Library files: downloaded with the session header into the app's cache, then handed to the system share sheet
 * (save to Files, open in another app, send…). https://docs.expo.dev/versions/v58.0.0/sdk/filesystem/
 * (File.downloadFileAsync with `headers`, `idempotent`) and https://docs.expo.dev/versions/v58.0.0/sdk/sharing/
 */
import { Directory, File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import type { ApiClient } from "../api/client";

const safeName = (name: string) => {
  const clean = name.replace(/[^\w.\- ]+/g, "_").slice(0, 120).trim();
  return !clean || clean === "." || clean === ".." ? "file" : clean;
};
let copySequence = 0;

// A share sheet can open a file in an external editor that retains its URI.
// Give each opening a fresh directory, even for the same file or basename.
// Create exclusively (including after a process restart); never overwrite an
// earlier working copy. These are cache files, not a second library.
function workingDirectory(botId: string): Directory {
  const parent = new Directory(Paths.cache, "downloads", safeName(botId));
  parent.create({ intermediates: true, idempotent: true });
  for (let i = 0; i < 10; i++) {
    const dir = new Directory(parent, `${Date.now()}-${++copySequence}`);
    try { dir.create({ idempotent: false }); return dir; }
    catch (err) { if (!dir.exists) throw err; }
  }
  throw new Error("Could not create a new working copy");
}

export async function downloadToCache(client: ApiClient, botId: string, filePath: string, name: string): Promise<File> {
  const dir = workingDirectory(botId);
  const dest = new File(dir, safeName(name));
  try {
    return await File.downloadFileAsync(client.fileUrl(botId, filePath, "download"), dest, { headers: client.authHeaders(), idempotent: false });
  } catch (err) {
    // Android may leave a partial download on failure; only this new private
    // directory can be removed. Never delete a copy already handed to sharing.
    try { dir.delete(); } catch { /* cache can be reclaimed later */ }
    throw err;
  }
}

export async function shareLibraryFile(client: ApiClient, botId: string, filePath: string, name: string, mime?: string) {
  const file = await downloadToCache(client, botId, filePath, name);
  if (!(await Sharing.isAvailableAsync())) throw new Error("sharing unavailable");
  await Sharing.shareAsync(file.uri, { mimeType: mime || undefined, dialogTitle: name });
}
