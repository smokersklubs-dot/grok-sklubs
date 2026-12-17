import test from "node:test";
import assert from "node:assert/strict";
import { CORE_DESTINATIONS, NATIVE_VIEWS, coreDestination, nativeViewFromAddress, destinationLabel } from "../src/lib/nativeDestinations.ts";
test("seven unique destinations route to real native view names",()=>{
 assert.equal(CORE_DESTINATIONS.length,7);
 assert.equal(new Set(CORE_DESTINATIONS.map(d=>d.view)).size,7);
 for(const d of CORE_DESTINATIONS){assert.ok(NATIVE_VIEWS.includes(d.view));assert.equal(coreDestination(d.view),d.id);assert.equal(nativeViewFromAddress(d.id),d.view);}
});
test("legacy links stay valid and unknown routes are rejected",()=>{
 for(const v of NATIVE_VIEWS)assert.equal(nativeViewFromAddress(v),v);
 for(const [a,b] of [["workflows","workflow"],["decisions","inbox"],["documents","docs"]])assert.equal(nativeViewFromAddress(a),b);
 for(const v of [null,"","security","account","__proto__","https://example.com"])assert.equal(nativeViewFromAddress(v),null);
 for(const v of ["today","inbox","surveillance","announcements"])assert.equal(coreDestination(v),"home");
 assert.equal(coreDestination("workflow"),null);
  assert.equal(coreDestination("social"),null);
  assert.equal(nativeViewFromAddress("social"),"social");
});
test("all seven supported languages have distinct labels",()=>{
 for(const locale of ["fr","en","es","de","it","pt","zh","ja","ar","hi"]){const labels=CORE_DESTINATIONS.map(d=>destinationLabel(locale,d.id));assert.equal(new Set(labels).size,7);assert.ok(labels.every(Boolean));}
 assert.equal(destinationLabel("unknown","home"),"Home");
});

import { nativeForHistorical, historicalForNative } from "../src/lib/legacyDestinationBridge.ts";
test("agents is separate from the existing command and oversight route", () => {
 assert.equal(nativeViewFromAddress("agents"), "agents");
 assert.equal(nativeViewFromAddress("command"), "command");
 assert.equal(coreDestination("command"), "home");
 assert.equal(coreDestination("agents"), "agents");
 assert.equal(nativeForHistorical("agents"), "agents");
 assert.equal(nativeForHistorical("command"), "command");
 assert.equal(historicalForNative("agents"), "agents");
 assert.equal(historicalForNative("command"), "command");
});
