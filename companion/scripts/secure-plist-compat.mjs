// Temporary import-only compatibility shim for the pinned packaging toolchain.
// plist >=5.0.1 fixes the binary parser advisory but no longer exports a default.
// Do not downgrade it or bypass the audit. Fail closed if these packages change.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const root = fileURLToPath(new URL("../node_modules/", import.meta.url));
const packages = [
  ["app-builder-lib", "27.0.0-alpha.17", ["dist/util/mac/macosIconComposer.js", "dist/util/mac/plist.js"]],
  ["@electron/osx-sign", "2.7.2", ["dist/sign.js", "dist/pkg-utils/pkg.js", "dist/util-entitlements.js", "dist/util-provisioning-profiles.js"]],
  ["@electron/universal", "3.0.6", ["dist/index.js"]],
];
assert.equal(JSON.parse(readFileSync(resolve(root, "plist/package.json"), "utf8")).version, "5.0.1");
for (const [name, version, files] of packages) {
  assert.equal(JSON.parse(readFileSync(resolve(root, name, "package.json"), "utf8")).version, version,
    "Review compatibility shim before changing packaging dependencies");
  for (const file of files) {
    const path = resolve(root, name, file);
    const original = readFileSync(path, "utf8");
    const pattern = /^import (plist(?:_1)?) from (["'])plist\2;$/m;
    const patched = /^import \* as plist(?:_1)? from (["'])plist\1;$/m;
    if (patched.test(original)) continue;
    assert.ok(pattern.test(original), "Unexpected upstream import: " + name + "/" + file);
    writeFileSync(path, original.replace(pattern, "import * as $1 from $2plist$2;"));
  }
}
const plist = await import("plist");
assert.deepEqual(plist.parse(plist.build({ CFBundleName: "Ollobu", nested: { enabled: true } })), { CFBundleName: "Ollobu", nested: { enabled: true } });
await import("app-builder-lib");
console.log("Secure plist parser and packaging toolchain loaded");
