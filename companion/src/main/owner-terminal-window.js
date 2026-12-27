// @ts-check
'use strict';
// No IPC handler is reachable from the server webview, installed apps or a Relay request.
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { BrowserWindow, ipcMain } = require('electron');
const { LocalWindowsPty, validSize } = require('./local-windows-pty');
const FILE = path.join(__dirname,'..','renderer','owner-terminal.html');
const URL = pathToFileURL(FILE).href;
const PREFIX = 'owner-windows-terminal:';
const MAX_WINDOWS = 4;
const MAX_PENDING = 512 * 1024;
/** @typedef {{win:Electron.BrowserWindow,pty:LocalWindowsPty,generation:number,pending:number,seq:number,unacked:Map<number,number>}} Entry */
/** @type {Map<number,Entry>} */ const entries=new Map();
let registered=false;
/** @param {Electron.IpcMainEvent|Electron.IpcMainInvokeEvent} e */
function own(e) {
  const v=entries.get(e.sender.id);
  if(!v || v.win.isDestroyed() || e.senderFrame !== e.sender.mainFrame || e.senderFrame?.url!==URL)return null;
  return v;
}
/** @param {Entry} v @param {string} kind @param {object} data */
function send(v,kind,data) {
  if(!v.win.isDestroyed()&&!v.win.webContents.isDestroyed())v.win.webContents.send(PREFIX+kind,{...data,generation:v.generation});
}
function register() {
  if(registered)return;registered=true;
  ipcMain.handle(PREFIX+'start',(e,options)=>{
    const v=own(e);
    if(!v || !options || !['cmd','powershell'].includes(options.kind) || !validSize(options.cols,options.rows))
      return {ok:false,error:'Invalid local terminal request'};
    if(v.pty.pty)return {ok:false,error:'Terminal already running'};
    v.generation++;v.pending=0;v.seq=0;v.unacked.clear();
    send(v,'state',{state:'starting'});
    try {
      v.pty.start({kind:options.kind,cols:options.cols,rows:options.rows,
        onData(data){
          const bytes=Buffer.byteLength(data);
          if(v.pending+bytes>MAX_PENDING||v.unacked.size>=1024){v.pty.close('output-overflow');return;}
          if(!bytes)return;
          const seq=++v.seq;v.pending+=bytes;v.unacked.set(seq,bytes);
          send(v,'data',{data,seq});
        },
        onEnd(reason,code){v.pending=0;v.unacked.clear();send(v,'state',{state:'ended',reason,code});}
      });
      if(v.pty.pty)send(v,'state',{state:'running'});
      return {ok:true};
    } catch(e) {v.pty.close('error');send(v,'state',{state:'ended',reason:'unavailable'});return {ok:false,error:'Windows ConPTY unavailable: '+String(e instanceof Error?e.message:e).slice(0,200)};}
  });
  ipcMain.on(PREFIX+'ack',(e,generation,seq)=>{
    const v=own(e);if(!v||v.generation!==generation||!v.unacked.has(seq))return;
    v.pending-=v.unacked.get(seq)||0;v.unacked.delete(seq);
  });
  ipcMain.on(PREFIX+'write',(e,generation,data)=>{
    const v=own(e);if(!v||v.generation!==generation)return;
    try{if(!v.pty.write(data))send(v,'error',{message:'Input refused (empty, inactive, or above 16 KiB).'});}
    catch{v.pty.close('write-failed');}
  });
  ipcMain.on(PREFIX+'resize',(e,generation,cols,rows)=>{
    const v=own(e);if(!v||v.generation!==generation)return;
    try{v.pty.resize(cols,rows);}catch{v.pty.close('resize-failed');}
  });
  ipcMain.on(PREFIX+'stop',(e,generation)=>{const v=own(e);if(v&&v.generation===generation)v.pty.close();});
}
/** Open from the real Electron application menu only. No automatic shell launch. */
function openOwnerTerminal() {
  if(process.platform!=='win32')return false;
  if(entries.size>=MAX_WINDOWS){const previous=[...entries.values()].at(-1);previous?.win.focus();return false;}
  register();
  const win=new BrowserWindow({title:'Sklubot | Ollobu - Terminal Windows (local)',width:1000,height:670,minWidth:580,minHeight:360,show:false,backgroundColor:'#111827',
    webPreferences:{preload:path.join(__dirname,'..','preload','owner-terminal-preload.js'),contextIsolation:true,sandbox:true,nodeIntegration:false,webSecurity:true,devTools:false,partition:'ollobu-owner-terminal'}});
  const wc=win.webContents;
  const id=wc.id;
  const entry={win,pty:new LocalWindowsPty(),generation:0,pending:0,seq:0,unacked:new Map()};
  entries.set(id,entry);
  wc.session.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
  wc.session.setPermissionCheckHandler(()=>false);
  wc.on('will-navigate',e=>e.preventDefault());
  wc.on('will-redirect',e=>e.preventDefault());
  wc.setWindowOpenHandler(()=>({action:'deny'}));
  wc.on('render-process-gone',()=>{entry.pty.close('renderer-gone');if(!win.isDestroyed())win.destroy();});
  win.removeMenu();
  win.on('closed',()=>{entries.delete(id);entry.pty.close('window-closed');});
  win.once('ready-to-show',()=>win.show());
  void win.loadFile(FILE).catch(()=>{entry.pty.close('load-failed');if(!win.isDestroyed())win.destroy();});
  return true;
}
function closeOwnerTerminals(){for(const v of entries.values()){v.pty.close('app-quit');if(!v.win.isDestroyed())v.win.destroy();}}
module.exports={openOwnerTerminal,closeOwnerTerminals};
