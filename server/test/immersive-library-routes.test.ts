import {test} from "node:test";
import assert from "node:assert/strict";
import {Hono} from "hono";
import sharp from "sharp";
import {ImmersiveLibrary} from "../src/immersive-library.js";
import {registerImmersiveLibraryRoutes} from "../src/immersive-library-routes.js";
import type {UserRecord} from "../src/store.js";
function app(){
  const api=new Hono<{Variables:{user:UserRecord}}>();
  // Test-only simulated trusted session. Never use a caller-provided identity header in production.
  api.use("*",async(c,next)=>{const id=c.req.header("x-test-account");if(id)c.set("user",{id} as UserRecord);await next();});
  registerImmersiveLibraryRoutes(api,new ImmersiveLibrary());return api;
}
test("routes deny unauthenticated access and isolate two authenticated owners",async()=>{
 const api=app(),a={"x-test-account":"a"},b={"x-test-account":"b"};
 assert.equal((await api.request("/immersive/assets")).status,401);
 const png=await sharp({create:{width:2,height:1,channels:4,background:"red"}}).png().toBuffer();
 const uploaded=await api.request("/immersive/assets?format=png",{method:"POST",headers:{...a,"content-type":"application/octet-stream"},body:new Uint8Array(png)});
 assert.equal(uploaded.status,201);const {asset}=await uploaded.json();const path="/immersive/assets/"+asset.id;
 assert.deepEqual(await (await api.request("/immersive/assets",{headers:b})).json(),{assets:[]});
 assert.equal((await api.request(path,{headers:b})).status,404);
 assert.equal((await api.request(path,{headers:b,method:"DELETE"})).status,404);
 const result=await api.request(path,{headers:a});assert.equal(result.status,200);assert.equal(result.headers.get("cache-control"),"private, no-store");assert.equal(result.headers.get("content-type"),"image/png");
 const masked=await api.request(path+"/mask",{method:"POST",headers:{...a,"content-type":"application/octet-stream"},body:new Uint8Array([0,255])});
 assert.equal(masked.status,201);assert.equal((await api.request(path,{method:"DELETE",headers:a})).status,200);
});
test("rejects oversized content length, wrong content type and invalid image",async()=>{
 const api=app(),headers={"x-test-account":"a","content-type":"application/octet-stream"};
 assert.equal((await api.request("/immersive/assets",{method:"POST",headers:{...headers,"content-length":"999999999"},body:"abc"})).status,413);
 assert.equal((await api.request("/immersive/assets",{method:"POST",headers:{...headers,"content-type":"text/plain"},body:"abc"})).status,400);
 assert.equal((await api.request("/immersive/assets",{method:"POST",headers,body:"not a raster"})).status,400);
});
