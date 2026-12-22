// @ts-check
'use strict';
const {contextBridge,ipcRenderer}=require('electron');
const p='owner-windows-terminal:';
contextBridge.exposeInMainWorld('ownerTerminal',{
  start:(options)=>ipcRenderer.invoke(p+'start',options),
  write:(generation,data)=>ipcRenderer.send(p+'write',generation,data),
  resize:(generation,cols,rows)=>ipcRenderer.send(p+'resize',generation,cols,rows),
  stop:(generation)=>ipcRenderer.send(p+'stop',generation),
  acknowledge:(generation,seq)=>ipcRenderer.send(p+'ack',generation,seq),
  onState:(callback)=>ipcRenderer.on(p+'state',(_event,data)=>callback(data)),
  onData:(callback)=>ipcRenderer.on(p+'data',(_event,data)=>callback(data)),
  onError:(callback)=>ipcRenderer.on(p+'error',(_event,data)=>callback(data))
});
