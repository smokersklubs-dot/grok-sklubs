import test from "node:test";
import assert from "node:assert/strict";
import {parsePreview,inspectBrowser,runPreview} from "./nedo-browser.mjs";
test("strict request bounds",()=>{const p={scene:"cloth",segments:12,steps:30};assert.deepEqual(parsePreview(p),p);for(const patch of [{scene:"script"},{segments:999},{steps:0},{url:"https://example.com"}])assert.throws(()=>parsePreview({...p,...patch}));});
test("no adapter does not qualify",async()=>{assert.equal((await inspectBrowser(null)).available,false);assert.equal((await inspectBrowser({requestAdapter:async()=>null})).qualified,false);});
test("adapter is candidate, not qualified",async()=>{const c=await inspectBrowser({requestAdapter:async()=>({limits:{maxStorageBuffersPerShaderStage:8},features:new Set()})});assert.equal(c.available,true);assert.equal(c.qualified,false);});
test("aborted before world creation",async()=>{const c=new AbortController();c.abort();await assert.rejects(runPreview({}, {scene:"cloth",segments:4,steps:1},c.signal));});
