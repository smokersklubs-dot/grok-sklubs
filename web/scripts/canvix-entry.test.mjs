import { test } from "node:test";
import assert from "node:assert/strict";
import { canvixEntryAccount, confirmedCanvixEntry } from "../src/lib/creative-graphics/entry.ts";

const owner = { owner: true, canEdit: true };
const gate = { account: "owner", access: owner, currentVersionId: "v2", baseVersionId: "v2", loadedVersionId: "v2", state: "saved", dirty: false };

test("Canvix navigation opens only an owned, clean, loaded current version", () => {
  assert.equal(canvixEntryAccount(gate), "owner");
  for (const patch of [
    { account: undefined }, { access: { owner: false, canEdit: false } },
    { access: { owner: false, canEdit: true } }, { access: { owner: true, canEdit: false } },
    { currentVersionId: null }, { currentVersionId: "v3" }, { loadedVersionId: "v1" },
    { baseVersionId: "v1" }, { dirty: true }, { state: "readonly" },
    { state: "conflict" }, { state: "saving" }, { state: "offline" },
  ]) assert.equal(canvixEntryAccount({ ...gate, ...patch }), undefined, JSON.stringify(patch));
});

const preview = { kind:"library", path:"uploads/one.png", name:"one.png", bytes:42, digest:"1".repeat(64), available:true };
const related = { ...preview, path:"uploads/related.png" };
const version = { id:"v2", creationId:"c1", files:[preview, related], n:2 };
const creation = { id:"c1", botId:"b1", access:owner, currentVersionId:"v2", versions:[version] };
const want = { creationId:"c1", botId:"b1", versionId:"v2", preview };

test("Canvix revalidates the exact current image and uses the confirmed version files", () => {
  assert.deepEqual(confirmedCanvixEntry(creation,want), {version,preview});
  for (const patch of [
    { id:"other" }, { botId:"other" }, { currentVersionId:"v3" }, { access:{owner:false,canEdit:true} },
    { access:{owner:true,canEdit:false} }, { versions:[] }, { versions:[{...version,creationId:"other"}] },
    { versions:[{...version,files:[{...preview,digest:"2".repeat(64)}]}] },
    { versions:[{...version,files:[{...preview,available:false}]}] },
    { versions:[{...version,files:[preview,preview]}] },
    { versions:[{...version,files:[related]}] },
  ]) assert.equal(confirmedCanvixEntry({...creation,...patch},want), null, JSON.stringify(patch));
  assert.equal(confirmedCanvixEntry(creation,{...want,versionId:"v1"}),null);
  assert.equal(confirmedCanvixEntry(creation,{...want,preview:{...preview,available:false}}),null);
});
