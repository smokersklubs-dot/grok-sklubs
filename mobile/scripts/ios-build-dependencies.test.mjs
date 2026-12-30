import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const require = createRequire(import.meta.url);
// Follow the plugin's actual resolution chain. Expo also installs other plist parsers.
const plugin = require.resolve("@bacons/apple-targets/app.plugin");
const fromPlugin = createRequire(plugin);
const fromXcode = createRequire(fromPlugin.resolve("@bacons/xcode"));
const fromPlist = createRequire(fromXcode.resolve("@expo/plist"));

test("the Apple plugin uses the scoped XML and UUID overrides", () => {
  assert.equal(typeof require(plugin), "function");
  const overrides = require("../package.json").overrides["@bacons/xcode@1.0.0-alpha.32"];
  assert.equal(fromPlist("@xmldom/xmldom/package.json").version, overrides["@xmldom/xmldom"]);
  assert.equal(fromXcode("uuid/package.json").version, overrides.uuid);
  const { v4, validate, version } = fromXcode("uuid");
  const id = v4();
  assert.ok(validate(id));
  assert.equal(version(id), 4);
});

test("Xcode can write and reopen a workspace plist with escaped keys", (t) => {
  const { IDEWorkspaceChecks } = fromPlugin("@bacons/xcode");
  const dir = mkdtempSync(join(tmpdir(), "ios-workspace-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const workspace = join(dir, "Test.xcworkspace");
  const checks = IDEWorkspaceChecks.create();
  checks.setCheck("État & extension", false);
  checks.saveToWorkspace(workspace);
  assert.deepEqual(IDEWorkspaceChecks.open(workspace).props, checks.props);
});

test("the locked sharp binary converts WebP to a Live Activity PNG", async () => {
  const sharp = require("sharp");
  const { validatePng } = require("./live-companion-assets.cjs");
  const webp = await sharp({ create: { width: 96, height: 96, channels: 4, background: "transparent" } }).webp().toBuffer();
  const png = await sharp(webp).resize(54, 54).png().toBuffer();
  validatePng(png, 54);
});
