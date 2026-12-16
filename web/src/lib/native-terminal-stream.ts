/** Owner-only snapshot transport; no automatic reconnect or replay of input. */
export function openTerminalStream(botId:string, terminalId:string, onSnapshot:(s:string)=>void, onState:(s:boolean)=>void) {
  const url=new URL("/api/bots/"+encodeURIComponent(botId)+"/terminals/"+encodeURIComponent(terminalId)+"/stream",window.location.origin);
  url.protocol=url.protocol==="https:"?"wss:":"ws:";
  const ws=new WebSocket(url);
  let pending:{id:number;resolve:()=>void;reject:(e:Error)=>void;timer:number}|null=null, next=0, disposed=false;
  const finish=(ok:boolean)=>{if(!pending)return;const p=pending;pending=null;window.clearTimeout(p.timer);if(ok)p.resolve();else p.reject(Error("Terminal input not confirmed. Inspect the terminal before retrying."));};
  ws.onopen=()=>{if(!disposed)onState(true);};
  ws.onclose=()=>{finish(false);if(!disposed)onState(false);};
  ws.onerror=()=>{finish(false);if(!disposed)onState(false);};
  ws.onmessage=e=>{if(disposed||typeof e.data!=="string"||e.data.length>350000)return;try{
    const m=JSON.parse(e.data);
    if(m.type==="snapshot"&&typeof m.output==="string"&&m.output.length<=48000)onSnapshot(m.output);
    if(m.type==="ack"&&pending?.id===m.id)finish(m.ok===true);
  }catch{/* ignore invalid server frame */}};
  return {
    ready:()=>!disposed&&ws.readyState===WebSocket.OPEN,
    input:(value:{text:string}|{key:string})=>new Promise<void>((resolve,reject)=>{
      if(disposed||ws.readyState!==WebSocket.OPEN||pending){reject(Error("Terminal connection unavailable."));return;}
      const id=++next;
      const timer=window.setTimeout(()=>{finish(false);ws.close();},15000);
      pending={id,resolve,reject,timer};
      try{ws.send(JSON.stringify({type:"input",id,value}));}catch{finish(false);}
    }),
    dispose:()=>{disposed=true;finish(false);ws.close();}
  };
}
