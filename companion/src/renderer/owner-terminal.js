'use strict';
const api=window.ownerTerminal;
const box=document.getElementById('terminal'), status=document.getElementById('status'), start=document.getElementById('start'), stop=document.getElementById('stop'), shell=document.getElementById('shell');
const term=new Terminal({cursorBlink:true,scrollback:4000,fontSize:14,fontFamily:'Consolas, monospace',theme:{background:'#111827',foreground:'#e5e7eb',cursor:'#74d8c6'},allowProposedApi:false});
const fit=new FitAddon.FitAddon();
term.loadAddon(fit);
term.open(box);
// Local PTY may print OSC control strings. Never act on clipboard, hyperlinks or window title.
for(const code of [0,1,2,8,52])term.parser.registerOscHandler(code,()=>true);
let generation=0,running=false,opening=false;
function refreshSize(){
  try{fit.fit();if(running)api.resize(generation,Math.max(20,Math.min(300,term.cols)),Math.max(5,Math.min(120,term.rows)));}catch{}
}
new ResizeObserver(refreshSize).observe(box);
api.onState(e=>{
  if(e.generation<generation)return;
  generation=e.generation;
  if(e.state==='starting'){term.reset();opening=true;running=false;status.textContent='Ouverture du shell…';}
  else if(e.state==='running'){opening=false;running=true;status.textContent='Session ConPTY active · 2 h maximum · aucune sortie envoyée au serveur';term.focus();refreshSize();}
  else if(e.state==='ended'){running=false;opening=false;status.textContent='Session terminée — '+(e.reason||'')+(typeof e.code==='number'?' · code '+e.code:'');}
  start.disabled=opening||running;stop.disabled=!running;shell.disabled=opening||running;
});
api.onData(e=>{if(e.generation!==generation)return;term.write(e.data,()=>api.acknowledge(e.generation,e.seq));});
api.onError(e=>{if(e.generation===generation)status.textContent=e.message;});
term.onData(data=>{if(running)api.write(generation,data);});
start.addEventListener('click',async()=>{
  if(running||opening)return;
  opening=true;start.disabled=true;shell.disabled=true;
  refreshSize();
  try{
    const r=await api.start({kind:shell.value,cols:Math.max(20,Math.min(300,term.cols)),rows:Math.max(5,Math.min(120,term.rows))});
    if(!r.ok){status.textContent=r.error;opening=false;start.disabled=false;shell.disabled=false;}
  }catch{status.textContent='Impossible de démarrer le terminal local.';opening=false;start.disabled=false;shell.disabled=false;}
});
stop.addEventListener('click',()=>{if(running){stop.disabled=true;api.stop(generation);}});
refreshSize();
