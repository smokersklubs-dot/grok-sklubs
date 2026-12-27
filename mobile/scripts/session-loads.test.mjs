import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const source = globalThis.__storeSource ?? readFileSync(new URL("../src/state/store.ts", import.meta.url), "utf8");
const deferred = () => { let resolve, reject; const promise = new Promise((a,b) => {resolve=a; reject=b;}); return {promise,resolve,reject}; };
function fixture() {
  const streams = [], saved = [];
  class ApiClient { constructor(options) { this.options=options; } setToken() {} }
  class EventStream { constructor(options){ this.options=options; streams.push(this); } start(){} stop(){} resetBackoff(){} }
  const create = init => { let state; const get=()=>state;const set=patch=>{state={...state,...(typeof patch==="function"?patch(state):patch)};}; state=init(set,get);return {getState:get,setState:set}; };
  const globals={AppState:{currentState:"active",addEventListener(){}},create,ApiClient,EventStream,
    liveInFront(){},liveSession(){},liveDisable(){},liveResume(){},relayResume(){},clearNativeAlerts(){},
    usePrefs:{getState:()=>({set(){},locale:"en"})},saveToken:(...args)=>{saved.push(args);return Promise.resolve();},
    getLocale:()=>"en",setLocale(){},errText:()=> "request failed", PAGE:30,
    emptyThread:()=>({generation:1,rows:[],loaded:false,loading:false,loadingEarlier:false,hasMore:true}),
    applyRowsPage:(thread,page)=>({...thread,rows:page.rows,loaded:true,loading:false,loadingEarlier:false})};
  const stripped=source.split("\n").filter(line=>!line.startsWith("import ")).join("\n").replace(/^export /gm,"");
  const {useStore,makeClient,startStream}=new Function(...Object.keys(globals),stripTypeScriptTypes(stripped,{mode:"transform"})+"\nreturn {useStore,makeClient,startStream};")(...Object.values(globals));
  const setup=(owner,client,patch={})=>useStore.setState({boot:"ready",origin:"https://fixture.invalid",client,user:{id:owner},bots:{bot:{id:"bot",generation:1}},live:{},threads:{bot:{generation:1,rows:[{seq:5}],loaded:true,loading:false,loadingEarlier:false,hasMore:true}},bundles:{},tasks:null,blocked:[],...patch});
  return {useStore,makeClient,startStream,setup,streams,saved};
}
for(const [method,reply,key,expected] of [
  ["loadTasks",{tasks:[{id:"old"}]},"tasks",null],
  ["loadBundle",{name:"old"},"bundles",{}],
  ["loadBlocked",{blocks:[{userId:"old"}]},"blocked",[]],
  ["loadBots",{bots:[{id:"old"}],live:{}},"bots",{bot:{id:"bot",generation:1}}],
  ["refreshMe",{user:{id:"old"}},"me",{user:{id:"new"}}],
]){
  test(method+" ignores an obsolete account response",async()=>{
    const f=fixture(), d=deferred();f.setup("old",{get:()=>d.promise});const p=f.useStore.getState()[method]("bot");
    f.setup("new",{get:()=>Promise.resolve({})},{me:{user:{id:"new"}}});
    d.resolve(reply);await p;assert.deepEqual(f.useStore.getState()[key],expected);
  });
}
for(const method of ["loadRows","loadEarlier"]){
  for(const fails of [false,true]) test(method+" keeps current request state ("+(fails?"failure":"success")+")",async()=>{
    const f=fixture(),d=deferred();f.setup("old",{get:()=>d.promise});const p=f.useStore.getState()[method]("bot",true);
    const current={generation:1,rows:[{seq:10}],loaded:true,loading:true,loadingEarlier:true,hasMore:true};
    f.setup("new",{get:()=>Promise.resolve({})},{threads:{bot:current}});
    if(fails)d.reject(Error("late"));else d.resolve({generation:1,rows:[{seq:1}]});
    await p;assert.deepEqual(f.useStore.getState().threads.bot,current);
  });
}
test("a current task load succeeds and ordinary failure still resolves empty",async()=>{
 const f=fixture();f.setup("new",{get:()=>Promise.resolve({tasks:[{id:"current"}]})});
 await f.useStore.getState().loadTasks();assert.deepEqual(f.useStore.getState().tasks,[{id:"current"}]);
 f.setup("new",{get:()=>Promise.reject(Error("offline"))});await f.useStore.getState().loadTasks();assert.deepEqual(f.useStore.getState().tasks,[]);
});
test("late task failure cannot clear a new account pending state",async()=>{
 const f=fixture(),d=deferred();f.setup("old",{get:()=>d.promise});const p=f.useStore.getState().loadTasks();
 f.setup("new",{get:()=>Promise.resolve({})});d.reject(Error("late"));await p;assert.equal(f.useStore.getState().tasks,null);
});
test("late logout retains newer account",async()=>{
 const f=fixture(),d=deferred();f.setup("old",{post:()=>d.promise,setToken(){}});
 const p=f.useStore.getState().signOut();f.setup("new",{get:()=>Promise.resolve({}),setToken(){}});
 d.resolve({});await p;assert.equal(f.useStore.getState().user.id,"new");assert.equal(f.useStore.getState().boot,"ready");
});
test("obsolete stream callbacks and client session callbacks are ignored",async()=>{
 const f=fixture(),old=f.makeClient("https://fixture.invalid","old-token"),now=f.makeClient("https://fixture.invalid","new-token");
 f.setup("old",old);f.startStream();f.setup("new",now,{online:true});
 f.streams[0].options.onDown(); f.streams[0].options.onUnauthorized();old.options.onToken(null);old.options.onUnauthorized();
 await Promise.resolve();await Promise.resolve();assert.equal(f.useStore.getState().user.id,"new");assert.equal(f.useStore.getState().online,true);assert.deepEqual(f.saved,[]);
});
test("current unauthorized callback signs out and clears account state",async()=>{
 const f=fixture(),client=f.makeClient("https://fixture.invalid","token");
 f.setup("current",client,{tasks:[{id:"current"}],blocked:["x"]});client.options.onUnauthorized();
 await Promise.resolve();await Promise.resolve();assert.equal(f.useStore.getState().boot,"signedOut");assert.equal(f.useStore.getState().user,null);assert.equal(f.useStore.getState().tasks,null);assert.deepEqual(f.useStore.getState().blocked,[]);
});
