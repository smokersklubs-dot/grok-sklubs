import { downloadToCache, shareLibraryFile } from "../src/lib/files";
import type { ApiClient } from "../src/api/client";
import * as Sharing from "expo-sharing";

const mockBytes = new Map<string, string>();
const mockDirs = new Set<string>();
const mockDownloads = jest.fn();
jest.mock("expo-file-system", () => {
  const uri = (parts: any[]) => parts.map(p => typeof p === "string" ? p : p.uri).join("/");
  class Directory {
    uri: string;
    constructor(...parts: any[]) { this.uri = uri(parts); }
    get exists() { return mockDirs.has(this.uri); }
    create(options: any = {}) {
      if (this.exists && !options.idempotent) throw Error("already exists");
      mockDirs.add(this.uri);
    }
    delete() { mockDirs.delete(this.uri); for (const key of mockBytes.keys()) if (key.startsWith(this.uri + "/")) mockBytes.delete(key); }
  }
  class File {
    uri: string;
    constructor(...parts: any[]) { this.uri = uri(parts); }
    static async downloadFileAsync(url: string, dest: File, options: any) {
      mockDownloads(url, dest, options);
      if (mockBytes.has(dest.uri) && !options.idempotent) throw Error("already exists");
      mockBytes.set(dest.uri, url);
      return dest;
    }
  }
  return { Directory, File, Paths: { cache: "file:///cache" } };
});
jest.mock("expo-sharing", () => ({ isAvailableAsync: jest.fn(async () => true), shareAsync: jest.fn(async () => {}) }));

const client = {
  fileUrl: (bot: string, p: string, kind: string) => `https://fixture.invalid/${bot}/${kind}/${p}`,
  authHeaders: () => ({ Authorization: "synthetic-session" }),
} as unknown as ApiClient;

beforeEach(() => { mockBytes.clear(); mockDirs.clear(); mockDownloads.mockClear(); jest.clearAllMocks(); });

test("same name and repeated opening never overwrite a previously shared working copy", async () => {
  await shareLibraryFile(client, "bot-a", "uploads/a/report.txt", "report.txt");
  const originalWorkingUri = (Sharing.shareAsync as jest.Mock).mock.calls[0][0];
  mockBytes.set(originalWorkingUri, "edited by the external app");
  const another = await downloadToCache(client, "bot-a", "uploads/b/report.txt", "report.txt");
  const reopened = await downloadToCache(client, "bot-a", "uploads/a/report.txt", "report.txt");
  expect(new Set([originalWorkingUri, another.uri, reopened.uri]).size).toBe(3);
  expect(mockBytes.get(originalWorkingUri)).toBe("edited by the external app");
  expect(mockBytes.get(another.uri)).toContain("uploads/b/report.txt");
  expect(mockBytes.get(reopened.uri)).toContain("uploads/a/report.txt");
  expect(mockDownloads.mock.calls.every(([, , opt]) => opt.headers.Authorization === "synthetic-session" && opt.idempotent !== true)).toBe(true);
});

test("concurrent same-name copies are exclusive and dot names cannot escape the cache", async () => {
  const [a, b] = await Promise.all([
    downloadToCache(client, "..", "uploads/a", ".."),
    downloadToCache(client, "..", "uploads/b", "."),
  ]);
  expect(a.uri).not.toBe(b.uri);
  expect(a.uri).toMatch(/^file:\/\/\/cache\/downloads\/file\/[^/]+\/file$/);
  expect(b.uri).toMatch(/^file:\/\/\/cache\/downloads\/file\/[^/]+\/file$/);
});

test("a failed download cannot share a partial file or erase a prior working copy", async () => {
  const prior = await downloadToCache(client,"bot-a","uploads/a","report.txt");
  mockDownloads.mockImplementationOnce((_url, dest) => { mockBytes.set(dest.uri, "partial"); throw Error("interrupted"); });
  await expect(shareLibraryFile(client,"bot-a","uploads/b","report.txt")).rejects.toThrow("interrupted");
  expect(Sharing.shareAsync).not.toHaveBeenCalled();
  expect([...mockBytes.keys()]).toEqual([prior.uri]);
});
