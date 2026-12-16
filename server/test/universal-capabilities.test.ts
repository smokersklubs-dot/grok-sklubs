import assert from "node:assert/strict";
import { test } from "node:test";
import { capabilityProjection,schemaFingerprint,type CapabilitySource } from "../src/universal-capabilities.js";
const a:CapabilitySource={adapter:"mcp-remote",connectionId:"con-a",connectionName:"Example",connectionState:"connected",operation:"read_file",effect:"read-declared",schema:{type:"object",properties:{x:{type:"string",description:"do not expose this"}}}};
test("UC01: identity is stable across reconnects and scoped by adapter and connection",()=>{
 const [first]=capabilityProjection([a]);const [next]=capabilityProjection([{...a,connectionState:"unknown"}]);
 assert.equal(first!.id,next!.id);
 assert.notEqual(first!.id,capabilityProjection([{...a,connectionId:"con-b"}])[0]!.id);
 assert.notEqual(first!.id,capabilityProjection([{...a,adapter:"mcp-local"}])[0]!.id);
 assert.equal(first!.executionAuthorized,false);assert.equal(first!.verification,"unverified");
 assert.ok(!JSON.stringify(first).includes("do not expose this"));
});
test("UC01: schema fingerprints are canonical, reject invalid and bounded schemas",()=>{
 assert.equal(schemaFingerprint({b:1,a:2}),schemaFingerprint({a:2,b:1}));
 assert.notEqual(schemaFingerprint({a:2}),schemaFingerprint({a:3}));
 assert.equal(schemaFingerprint({a:Infinity}),null);
 assert.equal(schemaFingerprint({a:"x".repeat(70000)}),null);
 assert.equal(schemaFingerprint(undefined),null);
});
test("UC01: duplicate entries and result limits are enforced",()=>{
 assert.equal(capabilityProjection([a,a]).length,1);
 assert.equal(capabilityProjection([a,{...a,operation:"other"}],1).length,1);
 assert.equal(capabilityProjection([{...a,operation:""}]).length,0);
});
