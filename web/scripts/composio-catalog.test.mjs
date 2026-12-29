import {test} from "node:test";
import assert from "node:assert/strict";
import {parseToolkitPage,toolkitPath,validToolkitQuery} from "../src/lib/composioCatalog.ts";
const item={slug:"notion",name:"Notion",description:"Public metadata",version:null,toolsCount:15,triggersCount:null,authSchemes:["OAUTH2"],managedAuthSchemes:null,noAuth:false,categories:[{id:"productivity",name:"Productivity"}],verification:"unverified",connectable:false,connectionState:"not_connected_via_catalog"};
const page={source:"composio_native_catalog",enabled:true,connectionState:"not_connected_via_catalog",results:[item],nextCursor:null,skipped:0,providerTotal:100,fetchedAt:123};
test("metadata and disabled response are distinct, no invented totals",()=>{
 assert.deepEqual(parseToolkitPage(page),page);const disabled={...page,enabled:false,results:[],providerTotal:null,fetchedAt:null};assert.deepEqual(parseToolkitPage(disabled),disabled);
 assert.equal(parseToolkitPage({...disabled,results:[item]}),null);assert.equal(parseToolkitPage({...page,fetchedAt:null}),null);
 assert.equal(validToolkitQuery("Google Sheets"),true);assert.equal(validToolkitQuery(""),true);assert.equal(validToolkitQuery("abc?"),false);assert.equal(toolkitPath("Google Sheets","productivity","12345678-1234-1234-1234-123456789abc"),"/connectors/composio/catalog?q=Google+Sheets&limit=12&category=productivity&cursor=12345678-1234-1234-1234-123456789abc");
});
test("reject connected/qualified or malformed provider metadata",()=>{
 for(const row of [{...item,connectable:true},{...item,verification:"verified"},{...item,connectionState:"connected"},{...item,toolsCount:-1},{...item,categories:[{id:"?",name:"Private"}]}])assert.equal(parseToolkitPage({...page,results:[row]}),null);
 for(const x of [{...page,results:[item,item]},{...page,providerTotal:-1},{...page,nextCursor:"https://provider.com"},{...page,source:"unknown"}])assert.equal(parseToolkitPage(x),null);
});
