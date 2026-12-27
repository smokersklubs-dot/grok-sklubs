import assert from "node:assert/strict";
import {stripTypeScriptTypes} from "node:module";
import { readFileSync } from "node:fs";
import test from "node:test";
const source=readFileSync(new URL("../src/lib/voice.ts", import.meta.url), "utf8");
function setup(src,broken) {
 const stats={tracks:0, contexts:0, sockets:0, socketClose:0, listeners:0}; let call={botId:"fake",muted:false,status:"connecting",lines:[]}; let socket; 
 const makeNode=()=>({connect(){},disconnect(){},gain:{value:1,setValueAtTime(){},setTargetAtTime(){}},frequency:{value:0},Q:{value:0}, threshold:{value:0},knee:{value:0},ratio:{value:0},attack:{value:0},release:{value:0}});
 class AC {state="running";destination={};currentTime=0;audioWorklet={addModule:async()=>{}};resume=async()=>{};close=async()=>{stats.contexts++;this.state="closed"};createMediaStreamSource=()=>makeNode();createGain=()=>makeNode();createDynamicsCompressor=()=>makeNode();createAnalyser=()=>makeNode();createBiquadFilter=()=>makeNode();}
 class AW {constructor(){if(broken==="worklet") throw new Error("Audio graph unavailable");Object.assign(this,makeNode());this.port={onmessage:null};}}
 class WS {static OPEN=1;static CONNECTING=0;readyState=0;constructor(){if(broken==="socket")throw new Error("socket creation failed");stats.sockets++;socket=this}send(){}close(){stats.socketClose++;this.readyState=3}}
 const deps={navigator:{mediaDevices:{getUserMedia:async()=>({getTracks:()=>[{stop(){stats.tracks++}}]})}}, AudioContext:AC, AudioWorkletNode:AW, WebSocket:WS,location:{protocol:"https:",host:"example.invalid"},document:{addEventListener(){stats.listeners++},removeEventListener(){stats.listeners--}},useStore:{getState:()=>({call}),setState(fn){call={...call,...fn({call}).call}}},micConstraints:x=>x,watchMic:()=>()=>{},createAudioLevelSource:()=>()=>0,createReplyGate:()=>({stopped(){}}),createOrderedAudioQueue:()=>({clear(){}}),voiceMark:()=>{},voiceStopped:()=>{},t:x=>x};
 const stripped=stripTypeScriptTypes(src.replace(/^import .*$/gm,"").replace(/^export /gm,""),{mode:"transform"});
 const api=Function(...Object.keys(deps),stripped+"\nreturn {startServerCall,endServerCall,serverCallActive};")(...Object.values(deps));return {api,stats,getSocket:()=>socket,getCall:()=>call};
}
for(const broken of ["worklet","socket",null]) {
 test(broken ? "voice startup releases resources on " + broken + " failure" : "voice startup succeeds and hangup releases resources", async () => {
 const {api,stats}=setup(source,broken);
 let result, thrown=false;try{result=await api.startServerCall("fake","fr-FR")}catch(e){thrown=true}
 if(broken){ assert.equal(thrown,false);assert.equal(result,false);assert.equal(stats.tracks,1);assert.equal(stats.contexts,1);assert.equal(stats.socketClose,stats.sockets);assert.equal(stats.listeners,0)}
 else {assert.equal(result,true);assert.equal(api.serverCallActive(),true);api.endServerCall();assert.equal(stats.tracks,1);assert.equal(stats.contexts,1);assert.equal(stats.socketClose,1);assert.equal(stats.listeners,0)}
 });
}

test("voice capture confirmation is required only when the server advertises it", async () => {
const {api,getSocket,getCall}=setup(source,null);
await api.startServerCall("fake","fr-FR");
const ws=getSocket();ws.readyState=1;ws.onopen();
const msg=(m)=>ws.onmessage({data:JSON.stringify(m)});
msg({type:"capture_ready"});assert.equal(getCall().status,"connecting");
msg({type:"ready",captureAck:true,stt:"fake",tts:"fake"});assert.equal(getCall().status,"connecting");
msg({type:"capture_ready"});assert.equal(getCall().status,"live");assert.equal(getCall().listening,true);
const first=getCall().startedAt;msg({type:"capture_ready"});assert.equal(getCall().startedAt,first);
msg({type:"final",text:"Bonjour"});assert.equal(getCall().lines[0].text,"Bonjour");
api.endServerCall();
const old=setup(source,null);await old.api.startServerCall("fake","fr-FR");old.getSocket().onmessage({data:JSON.stringify({type:"ready",stt:"fake",tts:"fake"})});assert.equal(old.getCall().status,"live");old.api.endServerCall();


});
