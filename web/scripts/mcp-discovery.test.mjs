import {test} from "node:test";
import assert from "node:assert/strict";
import {parseDiscoveryPage,validDiscoveryQuery,discoveryPath} from "../src/lib/mcpDiscovery.ts";
const remote={url:"https://vendor.example.com/mcp",type:"streamable-http",requiresSetup:false};
const item={name:"io.vendor/service",title:"Service",description:"Public listing",version:"1.2.3",updatedAt:null,remotes:[remote],verification:"unverified",connectable:false};
const result={source:"official_mcp_registry",preview:true,results:[item],nextCursor:"12345678-1234-1234-1234-123456789abc",skipped:0,fetchedAt:123};
test("explicit MCP registry query, finite page and absent credential fields",()=>{
 assert.equal(validDiscoveryQuery("notion"),true);assert.equal(validDiscoveryQuery("a"),false);assert.equal(validDiscoveryQuery("secret key"),false);
 assert.equal(discoveryPath("io.vendor/service",result.nextCursor),"/connectors/mcp/discover?q=io.vendor%2Fservice&limit=12&cursor=12345678-1234-1234-1234-123456789abc");
 assert.deepEqual(parseDiscoveryPage(result),result);assert.deepEqual(parseDiscoveryPage({...result,results:[],skipped:12}),{...result,results:[],skipped:12});
});
test("registry metadata must never gain connection or authorization status",()=>{
 for(const row of [{...item,connectable:true},{...item,verification:"verified"},{...item,version:"latest"},{...item,remotes:[{...remote,url:"javascript:alert(1)"}]},{...item,remotes:[{...remote,url:"https://vendor.example.com/mcp?token=secret"}]}])assert.equal(parseDiscoveryPage({...result,results:[row]}),null);
 for(const page of [{...result,source:"unknown"},{...result,preview:false},{...result,skipped:12},{...result,results:[item,item]},{...result,nextCursor:"https://external.example.com"}])assert.equal(parseDiscoveryPage(page),null);
});
