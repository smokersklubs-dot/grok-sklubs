import {test} from "node:test";
import assert from "node:assert/strict";
import {communityPath,parseCommunityPage,validCommunityQuery} from "../src/lib/activepiecesCatalog.ts";
const commit="a".repeat(40),sha="b".repeat(64),repo="https://github.com/activepieces/activepieces";
const reference={slug:"google-sheets",name:"Google Sheets",version:"1.2.3",packageName:"@activepieces/piece-google-sheets",sourceUrl:`${repo}/tree/${commit}/packages/pieces/community/google-sheets`,packageSha256:sha,entrySha256:sha,license:"MIT-root-community",qualification:"adaptation_required",connectable:false,executionAvailable:false,providerCost:"not_verified"};
const page={source:"activepieces_community_manifest",sourceCommit:commit,licenseUrl:`${repo}/blob/${commit}/LICENSE`,licenseSha256:sha,sourceCatalogUrl:"https://www.activepieces.com/pieces",results:[reference],total:1,nextOffset:null};
test("community page accepts the exact pinned manifest and local search",()=>{
 assert.deepEqual(parseCommunityPage(page,0),page);assert.deepEqual(parseCommunityPage({...page,total:0,results:[]},0),{...page,total:0,results:[]});
 assert.equal(validCommunityQuery("Google Sheets"),true);assert.equal(validCommunityQuery("écriture"),true);assert.equal(validCommunityQuery("a?b"),false);assert.equal(communityPath("Google Sheets",6),"/connectors/activepieces/catalog?q=Google+Sheets&limit=6&offset=6");
 const first={...page,total:7,nextOffset:6,results:Array.from({length:6},(_,i)=>({...reference,slug:`app-${i}`,packageName:`@activepieces/piece-app-${i}`,sourceUrl:`${repo}/tree/${commit}/packages/pieces/community/app-${i}`}))};assert.deepEqual(parseCommunityPage(first,0),first);assert.deepEqual(parseCommunityPage({...page,total:7},6),{...page,total:7});
});
test("no invented runtime, provider cost, arbitrary URLs or inconsistent count",()=>{
 for(const row of [{...reference,connectable:true},{...reference,executionAvailable:true},{...reference,qualification:"qualified"},{...reference,providerCost:"free"},{...reference,license:"MIT"},{...reference,sourceUrl:"https://unknown.example.com"},{...reference,packageName:"npm install something"}])assert.equal(parseCommunityPage({...page,results:[row]},0),null);
 for(const p of [{...page,sourceCommit:"latest"},{...page,licenseUrl:"https://unknown.example.com"},{...page,total:15},{...page,nextOffset:6},{...page,results:[reference,reference],total:2}])assert.equal(parseCommunityPage(p,0),null);
});
