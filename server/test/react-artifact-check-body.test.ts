import {test} from "node:test";
import assert from "node:assert/strict";
import {readDraftCheckBody,DRAFT_CHECK_BODY_BYTES} from "../src/reactartifact-check-body.js";
import {ReactArtifactError} from "../src/reactartifact-compiler.js";
const request=(body:string|ArrayBuffer,headers:Record<string,string>={})=>new Request("https://example.test/check",{method:"POST",body,headers});
test("reads UTF-8 JSON without publishing anything",async()=>{const value={project:{entry:"App.tsx",label:"é"},expectedVersionId:1};assert.deepEqual(await readDraftCheckBody(request(JSON.stringify(value))),value);});
test("rejects oversized content length and actual streamed bytes without length",async()=>{const tooLarge=(e:unknown)=>e instanceof ReactArtifactError&&e.status===413;await assert.rejects(readDraftCheckBody(request("{}",{"content-length":String(DRAFT_CHECK_BODY_BYTES+1)})),tooLarge);await assert.rejects(readDraftCheckBody(request("x".repeat(DRAFT_CHECK_BODY_BYTES+1))),tooLarge);});
test("malformed UTF-8 and JSON fail closed",async()=>{const bad=(e:unknown)=>e instanceof ReactArtifactError&&e.status===400;await assert.rejects(readDraftCheckBody(request("{")),bad);await assert.rejects(readDraftCheckBody(request(new Uint8Array([0xc3,0x28]).buffer)),bad);});
