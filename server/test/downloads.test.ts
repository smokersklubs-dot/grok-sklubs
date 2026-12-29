import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

/**
 * The public download page (/telecharger): GET /api/downloads needs no session, and lists the newest Ollobu desktop
 * build of each kind (Sklubot-<version>-<os>.<ext>, companion/package.json), the Android app when the server has it,
 * and the GitHub releases page. The desktop app has the relay built in, so it is also offered as a relay download.
 */
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-downloads-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.PUBLIC_URL = "http://127.0.0.1";
process.env.RELEASE_DOWNLOADS = "0";

const { api } = await import("../src/routes.js");
const { appDownloads, relayDownloads, releaseFilesOf } = await import("../src/relay.js");
import type { AppDownloads } from "../src/shared.js";

test("GET /api/downloads is public and always gives the releases page", async () => {
  const res = await api.request("/downloads");
  assert.equal(res.status, 200);
  const body = (await res.json()) as AppDownloads;
  assert.match(body.releasesUrl, /^https:\/\/github\.com\/smokersklubs-dot\/grok-sklubs\/releases$/);
  assert.ok(Array.isArray(body.desktop));
});

test("desktop builds: newest of each kind, odd names ignored, Android when present", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "sklubot-dl-"));
  const put = (name: string, bytes = 10) => writeFileSync(path.join(dir, name), Buffer.alloc(bytes));
  put("Sklubot-1.0.0-linux.AppImage", 100);
  put("Sklubot-1.2.0-linux.AppImage", 120);
  put("Sklubot-1.10.0-linux.deb", 90);
  put("Sklubot-1.2.0-win.exe", 70);
  put("Sklubot-1.2.0-win.zip", 75);
  put("Sklubot-1.2.0-mac.dmg", 80);
  put("Sklubot-latest-linux.AppImage");
  put("Sklubot-1.2.0-linux.AppImage.sh");
  put("..Sklubot-1.2.0-win.exe");
  put("sklubot.apk", 50);
  mkdirSync(path.join(dir, "Sklubot-9.9.9-win.exe"));
  const d = appDownloads(dir);
  assert.equal(d.android, null, "a bare sklubot.apk (the retired WebView app) is not a public download");
  assert.deepEqual(d.desktop.map((f) => [f.name, f.os, f.kind, f.version, f.size]), [
    ["Sklubot-1.10.0-linux.deb", "linux", "deb", "1.10.0", 90],
    ["Sklubot-1.2.0-linux.AppImage", "linux", "AppImage", "1.2.0", 120],
    ["Sklubot-1.2.0-mac.dmg", "mac", "dmg", "1.2.0", 80],
    ["Sklubot-1.2.0-win.exe", "windows", "exe", "1.2.0", 70],
    ["Sklubot-1.2.0-win.zip", "windows", "zip", "1.2.0", 75],
  ]);
  assert.ok(d.desktop.every((f) => f.url === `/download/${f.name}`));
  const relay = relayDownloads(dir);
  assert.ok(relay.files.some((f) => f.name === "Sklubot-1.2.0-mac.dmg" && f.platform === "mac"), "the desktop app is also offered as the relay");
});

test("no download folder: nothing but the releases page", () => {
  const d = appDownloads(path.join(tmpdir(), "does-not-exist-sklubot"));
  assert.deepEqual(d.desktop, []);
  assert.equal(d.android, null);
});

test("GitHub release files fill in what this server lacks; a local copy of the same version wins", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "sklubot-dl-rel-"));
  writeFileSync(path.join(dir, "Sklubot-1.0.0-linux.AppImage"), Buffer.alloc(30));
  const gh = (name: string) => ({ name, url: `https://github.com/smokersklubs-dot/grok-sklubs/releases/download/desktop-v1.0.0/${name}`, size: 99 });
  const d = appDownloads(dir, [gh("Sklubot-1.0.0-linux.AppImage"), gh("Sklubot-1.0.0-win.exe"), gh("Sklubot-1.0.0-mac.dmg"), gh("notes.txt")]);
  assert.deepEqual(d.desktop.map((f) => [f.name, f.url.startsWith("/download/") ? "local" : "github"]), [
    ["Sklubot-1.0.0-linux.AppImage", "local"],
    ["Sklubot-1.0.0-mac.dmg", "github"],
    ["Sklubot-1.0.0-win.exe", "github"],
  ]);
  const relay = relayDownloads(dir, [gh("Sklubot-1.0.0-win.exe")]);
  assert.ok(relay.files.some((f) => f.name === "Sklubot-1.0.0-win.exe" && f.url.startsWith("https://github.com/")));
});

test("the newest standard APK is offered and the older Complet build is retired", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "sklubot-dl-apk-"));
  writeFileSync(path.join(dir, "sklubot.apk"), Buffer.alloc(10));
  const gh = (name: string) => ({ name, url: `https://github.com/smokersklubs-dot/grok-sklubs/releases/download/desktop-v1.0.0/${name}`, size: 75 });
  const d = appDownloads(dir, [gh("sklubot-android-1.2.0.apk"), gh("sklubot-android-1.10.0.apk"), gh("sklubot-complet-9.0.0.apk")]);
  assert.deepEqual(d.android, { url: gh("sklubot-android-1.10.0.apk").url, size: 75, version: "1.10.0", name: "sklubot-android-1.10.0.apk" });
  assert.equal(appDownloads(dir, [gh("sklubot-complet-1.1.0.apk")]).android, null);
});

test("/download/sklubot.apk redirects to the latest standard APK or the installation page", async () => {
  const { Hono } = await import("hono");
  const { apkRedirect } = await import("../src/apkdownload.js");
  const dir = mkdtempSync(path.join(tmpdir(), "sklubot-dl-redirect-"));
  writeFileSync(path.join(dir, "sklubot.apk"), Buffer.alloc(10));
  const native = { name: "sklubot-android-1.2.0.apk", url: "https://github.com/smokersklubs-dot/grok-sklubs/releases/download/android-v1.2.0/sklubot-android-1.2.0.apk", size: 75 };
  let released: { name: string; url: string; size: number }[] = [native];
  const app = new Hono();
  app.get("/download/sklubot.apk", apkRedirect(dir, () => released));
  app.get("/download/sklubot.apk", (c) => c.text("old file"));
  const r = await app.request("/download/sklubot.apk");
  assert.equal(r.status, 302);
  assert.equal(r.headers.get("location"), native.url);
  released = [];
  const old = await app.request("/download/sklubot.apk");
  assert.equal(old.status, 302);
  assert.equal(old.headers.get("location"), "/telecharger");
});

test("GitHub releases: the newest published desktop-v release wins, never a draft or a prerelease, with checksums and notes", () => {
  const base = "https://github.com/smokersklubs-dot/grok-sklubs/releases";
  const rel = (tag: string, version: string, extra: Record<string, unknown> = {}) => ({
    tag_name: tag, html_url: `${base}/tag/${tag}`, draft: false, prerelease: false, ...extra,
    assets: [
      { name: "SHA256SUMS.txt", size: 537, browser_download_url: `${base}/download/${tag}/SHA256SUMS.txt` },
      ...["win.exe", "win.zip", "mac.dmg", "mac.zip", "linux.AppImage", "linux.deb"].map((k) => ({ name: `Sklubot-${version}-${k}`, size: 100, browser_download_url: `${base}/download/${tag}/Sklubot-${version}-${k}` })),
    ],
  });
  // GitHub lists the newest first; the order must not matter.
  const list = [
    rel("desktop-v1.3.0", "1.3.0", { draft: true }),
    rel("desktop-v1.2.1", "1.2.1", { prerelease: true }),
    { ...rel("desktop-v9.0.0", "9.0.0"), draft: undefined }, // a field missing: not trusted
    rel("other-v8.0.0", "8.0.0"),
    rel("desktop-v1.1.1", "1.1.1"),
    rel("desktop-v1.2.0", "1.2.0"),
    { tag_name: "app-v1.2.0", html_url: `${base}/tag/app-v1.2.0`, draft: false, prerelease: false, assets: [
      { name: "SHA256SUMS.txt", size: 92, browser_download_url: `${base}/download/app-v1.2.0/SHA256SUMS.txt` },
      { name: "sklubot-android-1.2.0.apk", size: 75, browser_download_url: `${base}/download/app-v1.2.0/sklubot-android-1.2.0.apk` },
      { name: "Sklubot-7.0.0-win.exe", size: 1, browser_download_url: "https://evil.example/Sklubot-7.0.0-win.exe" },
    ] },
  ];
  const files = releaseFilesOf(list);
  assert.ok(files.every((f) => f.url.startsWith("https://github.com/")));
  assert.ok(!files.some((f) => /1\.3\.0|1\.2\.1|9\.0\.0|8\.0\.0|7\.0\.0/.test(f.name)), "drafts, prereleases, other tags and other hosts are left out");
  const d = appDownloads(path.join(tmpdir(), "does-not-exist-sklubot"), files);
  assert.deepEqual(d.desktop.map((f) => f.name), ["Sklubot-1.2.0-linux.AppImage", "Sklubot-1.2.0-linux.deb", "Sklubot-1.2.0-mac.dmg", "Sklubot-1.2.0-mac.zip", "Sklubot-1.2.0-win.exe", "Sklubot-1.2.0-win.zip"]);
  for (const f of d.desktop) {
    assert.equal(f.sha256Url, `${base}/download/desktop-v1.2.0/SHA256SUMS.txt`);
    assert.equal(f.notesUrl, `${base}/tag/desktop-v1.2.0`);
  }
  assert.equal(d.android?.version, "1.2.0");
  assert.equal(d.android?.sha256Url, `${base}/download/app-v1.2.0/SHA256SUMS.txt`);
  assert.equal(d.android?.notesUrl, `${base}/tag/app-v1.2.0`);
  assert.deepEqual(releaseFilesOf({ message: "API rate limit exceeded" }), []);
});

test("an .rpm build is offered like the others once a release has one", () => {
  const d = appDownloads(path.join(tmpdir(), "does-not-exist-sklubot"), [{ name: "Sklubot-1.2.0-linux.rpm", url: "https://github.com/x/y/releases/download/desktop-v1.2.0/Sklubot-1.2.0-linux.rpm", size: 9 }]);
  assert.deepEqual(d.desktop.map((f) => [f.os, f.kind]), [["linux", "rpm"]]);
});


test("Ollobu-branded artifacts are offered without losing legacy compatible downloads", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ollobu-dl-brand-"));
  writeFileSync(path.join(dir, "Ollobu-2.0.0-win.exe"), Buffer.alloc(20));
  writeFileSync(path.join(dir, "Sklubot-1.0.0-linux.AppImage"), Buffer.alloc(10));
  const gh = (name: string) => ({ name, size: 10, url: `https://github.com/example/example/releases/download/app-v2.0.0/${name}` });
  const result = appDownloads(dir, [gh("ollobu-android-2.0.0.apk")]);
  assert.equal(result.desktop.find((x) => x.os === "windows")?.name, "Ollobu-2.0.0-win.exe");
  assert.equal(result.desktop.find((x) => x.os === "linux")?.name, "Sklubot-1.0.0-linux.AppImage");
  assert.equal(result.android?.name, "ollobu-android-2.0.0.apk");
  assert.ok(relayDownloads(dir).files.some((x) => x.name === "Ollobu-2.0.0-win.exe"));
});

test("prefer current branding at equal version, never an older version; equal-brand local file stays preferred", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ollobu-dl-brand-priority-"));
  writeFileSync(path.join(dir, "Sklubot-2.0.0-win.exe"), Buffer.alloc(5));
  writeFileSync(path.join(dir, "Ollobu-2.0.0-mac.dmg"), Buffer.alloc(5));
  const gh = (name: string) => ({ name, size: 10, url: `https://github.com/example/example/releases/download/app-v2.0.0/${name}` });
  const result = appDownloads(dir, ["Ollobu-2.0.0-win.exe", "Ollobu-2.0.0-mac.dmg", "Ollobu-1.0.0-linux.deb", "Sklubot-2.0.0-linux.deb", "sklubot-android-2.0.0.apk", "ollobu-android-2.0.0.apk"].map(gh));
  assert.equal(result.desktop.find((x) => x.os === "windows")?.name, "Ollobu-2.0.0-win.exe");
  assert.ok(result.desktop.find((x) => x.os === "mac")?.url.startsWith("/download/"));
  assert.equal(result.desktop.find((x) => x.os === "linux")?.name, "Sklubot-2.0.0-linux.deb");
  assert.equal(result.android?.name, "ollobu-android-2.0.0.apk");
});

test("release parser accepts both artifact names but refuses untrusted URLs or fake suffixes", () => {
  const names = ["Ollobu-2.0.0-win.exe", "ollobu-android-2.0.0.apk", "Sklubot-1.0.0-mac.dmg", "Ollobu-2.0.0-win.exe.sh"];
  const assets = names.map((name) => ({ name, size: 10, browser_download_url: `https://github.com/example/example/releases/download/app-v2.0.0/${name}` }));
  assets.push({ name: "Ollobu-9.9.9-win.exe", size: 1, browser_download_url: "https://evil.invalid/x" });
  const result = releaseFilesOf([{ tag_name: "app-v2.0.0", draft: false, prerelease: false, assets }]);
  assert.deepEqual(result.map((x) => x.name).sort(), ["Ollobu-2.0.0-win.exe", "Sklubot-1.0.0-mac.dmg", "ollobu-android-2.0.0.apk"]);
});
