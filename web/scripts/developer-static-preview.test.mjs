import assert from "node:assert/strict";
import {test} from "node:test";
import {setPagesOrigin} from "../src/lib/pagesOrigin.ts";
import {verifiedStaticPreviewGrant,listedStaticProjects} from "../src/lib/developerStaticPreview.ts";
test("render only the configured separate pages host, fixed POST path, short expiry and static mode",()=>{
 const own="https://app.example.test",origin="https://pages.example.test",ticket="x".repeat(43),at=1000;
 setPagesOrigin(origin);
 const good={mode:"static-snapshot",ticket,expiresAt:at+60000,url:origin+"/p/dev-preview"};
 assert.equal(verifiedStaticPreviewGrant(good,own,at)?.url,good.url);
 for(const bad of [{...good,url:own+"/p/dev-preview"},{...good,url:"https://evil.test/p/dev-preview/"+ticket},{...good,url:good.url+"/"+ticket},{...good,url:good.url+"?q=1"},{...good,url:good.url+"#x"},{...good,url:origin+"/p/other/"+ticket},{...good,mode:"live"},{...good,expiresAt:at},{...good,expiresAt:at+66000}])assert.equal(verifiedStaticPreviewGrant(bad,own,at),null);
 setPagesOrigin("");assert.equal(verifiedStaticPreviewGrant(good,own,at),null);
});
test("malformed project lists do not open arbitrary routes",()=>{
 const p={kind:"creation",projectId:"saved",version:"v1",title:"One"};
 assert.deepEqual(listedStaticProjects({projects:[p,{...p,projectId:"../private"},{...p,kind:"live"}]}),[p]);
 assert.deepEqual(listedStaticProjects(null),[]);
});
