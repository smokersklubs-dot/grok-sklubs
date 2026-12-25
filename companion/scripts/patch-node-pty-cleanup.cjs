'use strict';
// node-pty 1.1.0 (MIT) disposes its ConPTY output worker on explicit kill,
// but not when the OS reports a normal shell exit using the system ConPTY.
// Drain first via upstream's existing timer, then close the input and worker.
// Do not call kill after exit: the shell PID could have been reused.
// Remove this exact version-checked patch once the upstream cleanup is fixed.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const root=path.join(__dirname,'..','node_modules','node-pty');
if(!fs.existsSync(path.join(root,'package.json'))){
  if(process.platform==='win32')throw new Error('Required native Windows PTY dependency missing');
  console.log('Optional node-pty absent on this platform');
  process.exit(0);
}
assert.equal(JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).version,'1.1.0',
  'Re-qualify worker cleanup after updating node-pty');
const target=path.join(root,'lib','windowsPtyAgent.js');
const original="        this._inSocket.readable = false;\n        this._outSocket.readable = false;\n        this._outSocket.destroy();\n    };\n    return WindowsPtyAgent;";
const fixed="        this._inSocket.readable = false;\n        this._outSocket.readable = false;\n        this._inSocket.destroy();\n        this._outSocket.destroy();\n        this._conoutSocketWorker.dispose();\n    };\n    return WindowsPtyAgent;";
const before=fs.readFileSync(target,'utf8').replace(/\r\n/g,'\n');
if(process.argv.includes('--check')||before.includes(fixed)){
  assert.equal(before.split(fixed).length-1,1,'Missing or ambiguous cleanup patch');
  assert.equal(before.includes(original),false,'Unpatched cleanup remains');
}else{
  assert.equal(before.split(original).length-1,1,'Unexpected upstream PTY implementation');
  fs.writeFileSync(target,before.replace(original,fixed));
}
// The real Windows runner found EPIPE in the worker's pipe when the main
// endpoint closes after a successful CMD exit. Only that endpoint's ordinary
// disconnect is handled; unexpected errors still fail. Don't drain or hide output.
const worker=path.join(root,'lib','worker','conoutSocketWorker.js');
const wire="        conoutSocket.pipe(workerSocket);";
const safeWire="        workerSocket.on('error', function (error) {\n            if (error.code !== 'EPIPE' && error.code !== 'ECONNRESET') throw error;\n            conoutSocket.unpipe(workerSocket);\n            workerSocket.destroy();\n        });\n        conoutSocket.pipe(workerSocket);";
const source=fs.readFileSync(worker,'utf8').replace(/\r\n/g,'\n');
if(process.argv.includes('--check')||source.includes(safeWire)){
  assert.equal(source.split(safeWire).length-1,1,'Missing or ambiguous ConPTY disconnect handler');
}else{
  assert.equal(source.split(wire).length-1,1,'Unexpected upstream output worker');
  fs.writeFileSync(worker,source.replace(wire,safeWire));
}
console.log('Verified ConPTY cleanup and expected pipe disconnect handling for node-pty 1.1.0.');
