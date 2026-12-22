/** Owner-only snapshot transport. Reconnect observations, never input. */
export function openTerminalStream(botId:string, terminalId:string, onSnapshot:(s:string)=>void, onState:(s:boolean)=>void) {
  const url=new URL("/api/bots/"+encodeURIComponent(botId)+"/terminals/"+encodeURIComponent(terminalId)+"/stream",window.location.origin);
  url.protocol=url.protocol==="https:"?"wss:":"ws:";
  let ws:WebSocket|null=null, retry:number|null=null, failures=0, next=0, disposed=false, observed=false;
  let pending:{id:number;resolve:()=>void;reject:(e:Error)=>void;timer:number}|null=null;
  const finish=(ok:boolean)=>{if(!pending)return;const p=pending;pending=null;window.clearTimeout(p.timer);if(ok)p.resolve();else p.reject(Error("Terminal input not confirmed. Inspect the terminal before retrying."));};
  const disconnected=()=>{observed=false;onState(false);finish(false);};
  function reconnect() {
    if(disposed||retry!==null||failures>=8)return;
    const delay=Math.min(30000,500*2**failures++);
    retry=window.setTimeout(()=>{retry=null;connect();},delay);
  }
  function connect() {
    if(disposed)return;
    let socket:WebSocket;
    try{socket=new WebSocket(url);}catch{reconnect();return;}
    ws=socket;
    const current=()=>!disposed&&ws===socket;
    socket.onclose=e=>{
      if(!current())return;
      ws=null;disconnected();
      // Policy revocation and normal deliberate closure must not reconnect.
      if(e.code!==1008&&e.code!==1000)reconnect();
    };
    socket.onerror=()=>{if(current()){disconnected();socket.close();}};
    socket.onmessage=e=>{if(!current()||typeof e.data!=="string"||e.data.length>350000)return;try{
      const m=JSON.parse(e.data);
      if(m.type==="snapshot"&&typeof m.output==="string"&&m.output.length<=48000){
        observed=true;failures=0;onSnapshot(m.output);onState(true);
      }
      if(m.type==="unavailable"){observed=false;onState(false);}
      if(m.type==="ack"&&pending?.id===m.id)finish(m.ok===true);
    }catch{/* ignore invalid server frame */}};
  }
  connect();
  return {
    ready:()=>!disposed&&observed&&ws?.readyState===WebSocket.OPEN,
    input:(value:{text:string}|{key:string})=>new Promise<void>((resolve,reject)=>{
      const socket=ws;
      if(disposed||!observed||!socket||socket.readyState!==WebSocket.OPEN||pending){reject(Error("Terminal connection unavailable."));return;}
      const id=++next;
      // The server may finish a snapshot and several bounded Docker operations
      // before acknowledging. Never resend when the acknowledgement is uncertain.
      const timer=window.setTimeout(()=>{finish(false);socket.close();},90000);
      pending={id,resolve,reject,timer};
      try{socket.send(JSON.stringify({type:"input",id,value}));}catch{finish(false);}
    }),
    dispose:()=>{disposed=true;if(retry!==null)window.clearTimeout(retry);retry=null;finish(false);ws?.close();ws=null;}
  };
}
