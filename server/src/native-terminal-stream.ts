import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer, type WebSocket } from "ws";
import { originAllowed, parseCookies, SESSION_COOKIE, userForToken } from "./auth.js";
import { emailGateBlocks } from "./publicsignup.js";
import { suspended } from "./hosted.js";
import { pagesOrigin } from "./pagesorigin.js";
import { bots } from "./store.js";
import { nativeTerminal, nativeTerminalEnabled } from "./native-terminal.js";
import { validTerminalId, terminalInput } from "./competitor/terminal-protocol.js";
import { parseTerminalFrame } from "./competitor/terminal-wire.js";
import { HttpError } from "./routeinput.js";
import { terminalStreamGate } from "./competitor/terminal-stream-gate.js";

const path = /^\/api\/bots\/([^/]+)\/terminals\/([^/]+)\/stream$/;
const wss = new WebSocketServer({ noServer:true,maxPayload:8192,perMessageDeflate:false });
const open = new Set<string>();
const refuse = (socket:Duplex, status:number) => { socket.end("HTTP/1.1 "+status+" Refused\r\nConnection: close\r\nContent-Length: 0\r\n\r\n"); };
export function terminalUpgrade(req:IncomingMessage,socket:Duplex,head:Buffer):boolean {
  const match=path.exec(new URL(req.url??"/","http://local").pathname);
  if(!match) return false;
  const pages=pagesOrigin();
  if(!req.headers.origin || !originAllowed(req.headers.origin,req.headers.host) ||
     (pages && (new URL(pages).host===req.headers.host || req.headers.origin===new URL(pages).origin))) {refuse(socket,403);return true;}
  const token=parseCookies(req.headers.cookie)[SESSION_COOKIE];
  const user=userForToken(token);
  if(!user || emailGateBlocks(user.id) || suspended(user.id)){refuse(socket,403);return true;}
  let botId:string,id:string;
  try{botId=decodeURIComponent(match[1]);id=decodeURIComponent(match[2]);}catch{refuse(socket,400);return true;}
  const bot=bots.owned(user.id,botId);
  if(!bot || !nativeTerminalEnabled(bot) || !validTerminalId(id)){refuse(socket,404);return true;}
  if(open.has(botId) || open.size>=16){refuse(socket,409);return true;}
  wss.handleUpgrade(req,socket,head,ws=>pipe(ws,botId,id,user.id,token));
  return true;
}
function pipe(ws:WebSocket,botId:string,id:string,uid:string,token:string) {
  open.add(botId);
  let closed=false,last:string|undefined,lastId=0,alive=true,windowStart=Date.now(),frames=0;
  const gate = terminalStreamGate();
  const cleanup=()=>{if(closed)return;closed=true;clearInterval(timer);clearInterval(heartbeat);open.delete(botId);};
  const close=(code=1008)=>{cleanup();ws.close(code);};
  const authorized=()=>{const u=userForToken(token);const b=u?.id===uid&&!emailGateBlocks(uid)&&!suspended(uid)?bots.owned(uid,botId):null;return b&&nativeTerminalEnabled(b)?b:null;};
  const send=(data:unknown)=>{if(closed||ws.readyState!==ws.OPEN)return;if(ws.bufferedAmount>128*1024){close(1013);return;}ws.send(JSON.stringify(data));};
  const capture=()=>gate.read(async()=>{if(closed)return;const b=authorized();if(!b){close();return;}
    try{const r=await nativeTerminal(b,"capture",id);if(!authorized()){close();return;}
      if(!("styledOutput" in r)||typeof r.styledOutput!=="string"){close();return;}
      const s=r.styledOutput;if(s!==last){last=s;send({type:"snapshot",output:s});}
    }catch(e){if(e instanceof HttpError&&(e.status===404||e.status===403)){close();return;}last=undefined;send({type:"unavailable"});}
  });
  const timer=setInterval(()=>void capture(),2000);
  const heartbeat=setInterval(()=>{if(!authorized()||!alive){cleanup();ws.terminate();return;}alive=false;ws.ping();},15000);
  ws.on("pong",()=>{alive=true;});
  ws.on("close",cleanup);ws.on("error",()=>{cleanup();ws.terminate();});
  ws.on("message",(data,isBinary)=>{
    if(closed)return;
    if(Date.now()-windowStart>=1000){windowStart=Date.now();frames=0;}
    if(++frames>20){close(1008);return;}
    const b=authorized();if(!b){close();return;}
    const frame=isBinary?null:parseTerminalFrame(data.toString());if(!frame){close();return;}
    if(frame.type==="refresh"){return;} // fixed polling cadence; client cannot amplify Docker calls
    if(frame.id<=lastId||!terminalInput(frame.value)){close();return;}
    lastId=frame.id;
    const operation=gate.write(async()=>{
      // A read already in flight may finish first. Recheck session and ownership AFTER waiting.
      // Never replay input, never execute a queued frame after the socket has closed.
      const current=closed?null:authorized();
      if(!current){if(!closed)close();return;}
      try { await nativeTerminal(current,"input",id,frame.value);
        if(authorized())send({type:"ack",id:frame.id,ok:true});else close();
      } catch(e) {send({type:"ack",id:frame.id,ok:false});if(e instanceof HttpError&&(e.status===403||e.status===404))close();}
    });
    if(!operation){send({type:"ack",id:frame.id,ok:false});return;}
    void operation.then(()=>{if(!closed)void capture();},()=>{if(!closed)close(1011);});
  });
  void capture();
}
