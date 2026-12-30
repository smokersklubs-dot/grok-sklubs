import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {tsImport} from "tsx/esm/api";
import {registrySearch,registryResults,proxyDirectory} from "../../server/src/marketRegistry.ts";
import {matchesMarket} from "../src/lib/marketSearch.ts";
const source=file=>readFileSync(new URL(file,import.meta.url),"utf8");
const fixture=(url="https://tools.example.org/mcp",type="streamable-http")=>({
 _meta:{"io.modelcontextprotocol.registry/official":{isLatest:true,status:"active"}},
 server:{name:"org.example/public",remotes:[{type,url}]}
});
test("registre officiel uniquement, paramètre encodé",()=>{
 const q=registrySearch("org.example/public");
 assert.equal(q.origin,"https://registry.modelcontextprotocol.io");
 assert.equal(q.searchParams.get("search"),"org.example/public");
 for(const bad of ["","?","abc&limit=1","https://example.net","a".repeat(65)])assert.throws(()=>registrySearch(bad));
});
test("résultat projeté sans contenu de l’éditeur et dédoublonné",()=>{
 const item=fixture(); item.server.description="untrusted";item.server.packages=[{}];
 assert.deepEqual(registryResults({servers:[item,item]}),[{name:"org.example/public",url:"https://tools.example.org/mcp",host:"tools.example.org"}]);
});
test("pas de serveur local, de secrets dans une URL ni de paquets",()=>{
 for(const bad of ["http://tools.example.org","https://localhost/mcp","https://127.0.0.1/mcp","https://a.internal","https://a.org/mcp?k=123","https://login@a.org/mcp","https://a.org/{id}","https://a.org:9443/mcp","https://a.org/../mcp"])
 assert.deepEqual(registryResults({servers:[fixture(bad)]}),[]);
 assert.deepEqual(registryResults({servers:[fixture(undefined,"sse"),{server:{packages:[{}]}}]}),[]);
});
test("inactif, ancienne version ou en-têtes requis écartés",()=>{
 const a=fixture(),b=fixture(),c=fixture();
 a._meta["io.modelcontextprotocol.registry/official"].status="deleted";
 b._meta["io.modelcontextprotocol.registry/official"].isLatest=false;
 c.server.remotes[0].headers=[{name:"Authorization"}];
 assert.deepEqual(registryResults({servers:[a,b,c]}),[]);
 assert.throws(()=>registryResults(null));
});
test("volume borné",()=>assert.equal(registryResults({servers:Array.from({length:50},(_,i)=>fixture("https://svc"+i+".example.org"))}).length,40));
test("recherche métier en français avec accents et termes multiples",()=>{
 assert.ok(matchesMarket("Referencement seo","native-searchconsole","Search Console"));
 assert.ok(matchesMarket("agenda","native-gcalendar"));
 assert.ok(matchesMarket("jira","atlassian"));
 assert.ok(matchesMarket("GPT oss","groq"));
 assert.ok(!matchesMarket("montage vidéo","github-code"));
});
test("passage au formulaire sans envoi ni jeton privé",()=>{
 const ui=source("../src/components/MarketRegistry.tsx"),modal=source("../src/components/Modals.tsx");
 assert.doesNotMatch(ui,/\/connectors"|apiKey|clientSecret|dangerouslySetInnerHTML/);
 assert.match(modal,/disabled=\{manualOauth \|\| fromRegistry\}/);
 assert.match(modal,/!fromRegistry && privateNet && selfHosted/);
 assert.match(modal,/!fromRegistry && token.trim/);
 assert.match(modal,/readOnly=\{fromRegistry\}/);
});
test("route protégée sans redirection",()=>{
 const s=source("../../server/src/connectorcatalogroutes.ts");
 for(const guard of ['if (!id)','redirect:"error"','cooldown.has(id)','readBodyWithinLimit(res, 1024*1024)','AbortSignal.timeout(8000)'])assert.ok(s.includes(guard));
});
test("fiches distinctes et adresses HTTPS connues",async()=>{
 // Read the runtime storefront, not the formatting of its TypeScript object literals.
 const {catalogFor}=await tsImport("../../server/src/catalog.ts",import.meta.url);
 const cards=catalogFor("fr");
 assert.equal(new Set(cards.map(c=>c.id)).size,cards.length);
 const expected=new Map([
  ["figma","https://mcp.figma.com/mcp"],
  ["atlassian","https://mcp.atlassian.com/v2/mcp"],
  ["cloudflare-api","https://mcp.cloudflare.com/mcp"],
  ["supabase","https://mcp.supabase.com/mcp?read_only=true&features=database,docs"],
  ["expo","https://mcp.expo.dev/mcp"],
  ["microsoft-learn","https://learn.microsoft.com/api/mcp"],
  ["vercel","https://mcp.vercel.com"],
 ]);
 for(const [id,endpoint] of expected){
  const matches=cards.filter(c=>c.id===id);
  assert.equal(matches.length,1,id);
  assert.equal(matches[0].url,endpoint,id);
  const url=new URL(matches[0].url);
  assert.equal(url.protocol,"https:");
  assert.equal(url.username+url.password+url.hash,"");
 }
 assert.equal(new URL(cards.find(c=>c.id==="supabase").url).searchParams.get("read_only"),"true");
});
import {previewSpec,publicBase} from "../../server/src/clientshared/openapi.ts";
test("local OpenAPI preview never forwards examples, descriptions or external references",()=>{
 const doc={openapi:"3.1.0",servers:[{url:"/v1"}],paths:{"/a/{id}":{get:{description:"ignored",example:"ignored"},post:{}},"/b":{$ref:"https://example.org"}}};
 assert.deepEqual(previewSpec(JSON.stringify(doc)),{name:"",baseUrl:"",skipped:1,endpoints:[{method:"GET",path:"/a/{id}"},{method:"POST",path:"/a/{id}"}]});
 assert.equal(previewSpec(JSON.stringify({...doc,swagger:"2.0",host:"api.example.org",basePath:"/v2"})).baseUrl,"https://api.example.org/v2");
});
test("malformed specifications and ambiguous roots are rejected",()=>{
 for(const bad of ["{","{}",'{"openapi":"3.0.0","paths":{}}'," ".repeat(4194305)])assert.throws(()=>previewSpec(bad));
 for(const bad of ["https://a.org/../v1","https://a.org/#secret","https://a.org/?token","http://a.org","https://a.org/{id}"])assert.equal(publicBase(bad),false);
});
test("pagination stays on the registry and rejects injected query parameters",()=>{
 const cursor="org.example/my-app:1.0.0+build";
 assert.equal(registrySearch("app",cursor).searchParams.get("cursor"),cursor);
 assert.throws(()=>registrySearch("app","a&search=b"));
});

test("operator proxy is restricted to the canonical anonymous registry search",()=>{
 const env={NODE_USE_ENV_PROXY:"1",HTTPS_PROXY:"http://proxy.example.org"};
 const page=registrySearch("sentry","org.example/next:1");
 assert.equal(proxyDirectory(page,{}),false);
 assert.equal(proxyDirectory(page,{HTTPS_PROXY:env.HTTPS_PROXY}),false);
 assert.equal(proxyDirectory(page,env),true);
 for (const alternate of [page.href+"&extra=true",page.href.replace("registry.","other."),page.href.replace("/servers","/tools"),"https://tools.example.org/mcp",page.href.replace("https://","https://name@")])
   assert.equal(proxyDirectory(new URL(alternate),env),false);
});
