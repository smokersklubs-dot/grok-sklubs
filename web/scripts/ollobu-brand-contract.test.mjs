import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {createRequire} from "node:module";
import {BRAND} from "../src/brand.ts";
import {heardWake,WAKE_KEY} from "../src/lib/wakeword.ts";
import {OPEN_APP_LINK,linkMode} from "../src/lib/linkMode.ts";
const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
const json=p=>JSON.parse(read(p));
const require=createRequire(import.meta.url);
const approved={
  "companion/assets/icon.png": "83e183be0ed48f69840138f01f3b078a80eebd60",
  "companion/assets/tray-active.png": "0045f05fc63b24a20bd75b76cd7f53b28edfd438",
  "companion/assets/tray-active@2x.png": "3d9eac5aa5472e397718388fe8a13bb5e1565974",
  "companion/assets/tray-idle.png": "1889c64f54f5d1a8b60933bc2c287cb83e0a23e1",
  "companion/assets/tray-idle@2x.png": "a98f7d3246d9726e73097379463466988d4c4516",
  "companion/assets/tray-paused.png": "731f78fe6db0897b1c2bd0787832edf3e7742381",
  "companion/assets/tray-paused@2x.png": "32a4b2c6d6f3df3a7935a9d10f5983da611bc9cf",
  "companion/assets/tray-unread.png": "a32e2e7ae53d4e2229f3a54e9a4f1e80d4c602d2",
  "companion/assets/tray-unread@2x.png": "b74038769b284ac7e70604123ef35236d019a4e4",
  "companion/build/icon.icns": "b5f68c27039339300108143ed28ea5295e8cf881",
  "companion/build/icon.ico": "54b3c64ab4066f0a21bc665aa497bbc588802bb9",
  "companion/build/icon.png": "7df8bbd728997175b9d1dd949e6b0c90b3c73a2e",
  "companion/build/icons/128x128.png": "3e62c0a0b042393039c9ab7bb2742ef73fc6f9c4",
  "companion/build/icons/16x16.png": "ebec57a1ccbbd27fd2196c2dbc7262b37ffd688e",
  "companion/build/icons/24x24.png": "82b930cdb8f9af0fe0f0b1e3482ea9262ed43b2b",
  "companion/build/icons/256x256.png": "bbcb03030430b5b47ec18a3e493b61f1d79c1fc2",
  "companion/build/icons/32x32.png": "0b3d5a2edd6b6618d881b4b4abf079f448fd44bc",
  "companion/build/icons/48x48.png": "ddc755668c01571db337b7b35cb1c0f5fb229ca4",
  "companion/build/icons/512x512.png": "83e183be0ed48f69840138f01f3b078a80eebd60",
  "companion/build/icons/64x64.png": "8eb2ec8bedcead855ff75bd766e500aaa4a3df75",
  "mobile/assets/android-icon-background.png": "e9610e0cc7a9548eba3b82a2fb1053b72072033e",
  "mobile/assets/android-icon-foreground.png": "4bcbb00ee91fd7ca459f08ddf1b87c4bf6a2419a",
  "mobile/assets/android-icon-monochrome.png": "fcab662fedfc94fd8decaf37e0157cb9f1487d8e",
  "mobile/assets/favicon.png": "ddc755668c01571db337b7b35cb1c0f5fb229ca4",
  "mobile/assets/icon.png": "7df8bbd728997175b9d1dd949e6b0c90b3c73a2e",
  "mobile/assets/notification-icon.png": "d833a953b62f11c30a3de58fcab0c6f449ee4e34",
  "mobile/assets/splash-icon.png": "83e183be0ed48f69840138f01f3b078a80eebd60",
  "mobile/store/icon-512.png": "83e183be0ed48f69840138f01f3b078a80eebd60",
  "web/public/apple-touch-icon.png": "e1e28c21a07009fe880136992985345f2a025679",
  "web/public/favicon.ico": "24d042a1c1f3cd49001053b6d1400745f7144ce7",
  "web/public/icon-192.png": "82ea4e09bae9d7b47200a3519e571a8630d1af0b",
  "web/public/icon-512.png": "83e183be0ed48f69840138f01f3b078a80eebd60",
  "web/public/icon-maskable-512.png": "57cda442a7804491950194900767dfa7236896d6",
  "web/public/icon-maskable.svg": "36e466da6744c6575eb2f883878e23d22b0b5cfa",
  "web/public/icon.svg": "190799f319f5edc9be952ee1b0568b426ca9b4c9",
  "web/public/ollobu-mark.jpg": "86327af8aa34f10ffcedbf53f15fad55eaac34c9",
  "web/public/promo/ollobu-og.jpg": "582e6de6e6369419b3cdd3fe6e94bd7d43988f40"
};
test("35 approved binary assets and two vector wrappers are exactly the reviewed Git blobs",()=>{
 assert.equal(Object.keys(approved).length,37);
 for(const [path,sha] of Object.entries(approved)){
  const bytes=readFileSync(new URL("../../"+path,import.meta.url));
  assert.equal(createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex"),sha,path);
 }
});
test("Ollobu display names and historical desktop / mobile IDs coexist with branded installers and unchanged native registration or profile",()=>{
 assert.equal(BRAND,"Ollobu");
 assert.match(read("web/index.html"),/<title>Ollobu<\/title>/);
 assert.match(read("web/index.html"),/promo\/ollobu-og\.jpg/);
 const m=json("web/public/manifest.webmanifest");assert.equal(m.name,BRAND);assert.equal(m.short_name,BRAND);
 const d=json("companion/package.json");assert.equal(d.productName,BRAND);assert.equal(d.build.productName,BRAND);
 assert.equal(d.name,"sklubot-desktop");assert.equal(d.build.appId,"fr.sklubot.desktop");assert.deepEqual(d.build.protocols[0].schemes,["sklubot"]);
 assert.equal(d.build.artifactName,"Ollobu-${version}-${os}.${ext}");assert.equal(d.build.win.executableName,"Ollobu");assert.equal(d.build.linux.executableName,"sklubot");
 assert.equal(d.build.nsis.shortcutName,BRAND);assert.equal(d.build.nsis.uninstallDisplayName,BRAND);
 assert.match(read("companion/src/main/main.js"),/app\.setPath\('userData', path\.join\(app\.getPath\('appData'\), 'Sklubot'\)\)/);
 const mob=read("mobile/app.config.ts");assert.match(mob,/name: store \? "Ollobu" : "Ollobu Complet"/);assert.match(mob,/slug: "sklubot"/);assert.match(mob,/scheme: "sklubot"/);
 assert.match(mob,/fr\.sklubot\.app/);
});
test("old and new wake and desktop aliases remain functional and remote self-control stays forbidden",()=>{
 assert.equal(WAKE_KEY,"sklubot.wakeWord");assert.equal(OPEN_APP_LINK,"sklubot://relier");
 assert.ok(heardWake("Salut Ollobu","Marie"));assert.ok(heardWake("Ok Sklubot","Marie"));assert.ok(heardWake("Salut Marie","Marie"));
 const G=require("../../companion/src/main/guard.js");
 for(const name of ["Sklubot","Ollobu"]){
  assert.equal(linkMode({userAgent:`${name}/1.3.0 Electron/45.2.0`,desktop:null,os:"windows"}),"old_app");
  assert.equal(G.deniedGroup({app:name,bundle:name+" Relais",title:""}),"self");
 }
});
test("visible mail, legal, iOS shortcut translations and native push title use final product identity",()=>{
 const legacy=/\b(?:Sklubot|SKLUBOT)\b/u;
 for(const f of ["server/src/accountmail.ts","server/src/accountdeletion-text.ts","server/src/privacyhosted.ts","server/src/privacy.ts","server/src/nativepush-provider.ts","mobile/targets/sklubot-live/Localizable.xcstrings"]){
  assert.doesNotMatch(read(f),legacy,f);
  assert.match(read(f),/Ollobu/,f);
 }
 for(const l of ["ar","de","en","es","fr","hi","it","ja","pt","zh"]){
  const values=Object.values(json(`mobile/locales/${l}.json`).ios);
  for(const value of values)assert.doesNotMatch(value,legacy);
 }
});
