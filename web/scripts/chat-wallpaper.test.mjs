import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { DEFAULT_WALLPAPER, parseWallpaper, wallpaperMedia, resolveWallpaper, wallpaperKey, writeWallpaper } from "../src/lib/chatWallpaper.ts";
function store() { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k,v) => m.set(k,v), removeItem: k => m.delete(k) }; }
const id = { viewer:"alice", bot:"agent", generation:1 };
const image = { kind:"image", intensity:60, blur:3 };
const video = { kind:"video", intensity:80, blur:0 };
test("default, scoped precedence, explicit none and inherit", () => {
  const s = store();
  assert.deepEqual(resolveWallpaper(s,id),DEFAULT_WALLPAPER);
  assert.equal(writeWallpaper(s,id,"global",image),true);
  assert.deepEqual(resolveWallpaper(s,id),image);
  writeWallpaper(s,id,"agent",video); assert.deepEqual(resolveWallpaper(s,id),video);
  writeWallpaper(s,id,"conversation",DEFAULT_WALLPAPER); assert.deepEqual(resolveWallpaper(s,id),DEFAULT_WALLPAPER);
  writeWallpaper(s,id,"conversation",undefined); assert.deepEqual(resolveWallpaper(s,id),video);
});
test("viewer, bot and generation isolation", () => {
  const s = store(); writeWallpaper(s,id,"conversation",video);
  for(const other of [{...id,viewer:"bob"},{...id,bot:"other"},{...id,generation:2}]) assert.deepEqual(resolveWallpaper(s,other),DEFAULT_WALLPAPER);
  assert.notEqual(wallpaperKey({...id,viewer:"a:b",bot:"c"},"agent"),wallpaperKey({...id,viewer:"a",bot:"b:c"},"agent"));
});
test("invalid state and blocked storage fail closed", () => {
  for(const v of [null,"{",JSON.stringify({kind:"external",intensity:70,blur:0}),JSON.stringify({...image,intensity:101}),JSON.stringify({...image,blur:-1})]) assert.equal(parseWallpaper(v),undefined);
  assert.equal(writeWallpaper(undefined,id,"global",image),false);
  assert.equal(writeWallpaper(store(),{...id,viewer:""},"global",image),false);
  assert.deepEqual(resolveWallpaper({getItem(){throw Error("blocked")}},id),DEFAULT_WALLPAPER);
});

test("Higgsfield built-in backgrounds resolve locally and old preferences remain valid", () => {
  for (const asset of ["light", "dark", "companions"]) {
    const s = store(); const v = {...video,asset};
    assert.equal(writeWallpaper(s,id,"conversation",v),true);
    assert.deepEqual(resolveWallpaper(s,id),v);
    assert.match(wallpaperMedia(asset).poster,/^\/(xfield|wallpapers)\//);
    assert.match(wallpaperMedia(asset).video,/\.mp4$/);
  }
  assert.deepEqual(parseWallpaper(JSON.stringify(image)),image);
  assert.equal(parseWallpaper(JSON.stringify({...image,asset:"https://untrusted.invalid"})),undefined);
  // « Mon fond »: the viewer's own photo or video is named "custom"; its bytes stay on the device (wallpaperUpload.ts).
  assert.deepEqual(parseWallpaper(JSON.stringify({...video,asset:"custom"})),{...video,asset:"custom"});
  assert.equal(parseWallpaper(JSON.stringify({...video,asset:"blob:custom"})),undefined);
});

test("every bundled wallpaper points to existing local media", () => {
  for (const asset of ["light", "dark", "companions"]) {
    const {poster,video} = wallpaperMedia(asset);
    for(const path of [poster,video]) assert.ok(existsSync(new URL("../public"+path,import.meta.url)),path);
  }
  for(const name of ["web","apps","layers","image","video"]) assert.ok(existsSync(new URL("../public/xfield/icons/"+name+"-192.webp",import.meta.url)));
  assert.ok(existsSync(new URL("../public/xfield/icons/wallpaper-96.webp",import.meta.url)));
});
