'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
test('pinned Windows native cleanup closes both pipes and disposes the worker after process exit',t=>{
  let manifest;
  try { manifest=require.resolve('node-pty/package.json'); }
  catch(e) { if(process.platform==='win32')throw e; t.skip('Optional node-pty not installed on this platform'); return; }
  const {WindowsPtyAgent}=require(path.join(path.dirname(manifest),'lib','windowsPtyAgent.js'));
  const cleanup=WindowsPtyAgent.prototype._cleanUpProcess;
  const calls=[];
  const fake={_useConptyDll:false,
    _inSocket:{readable:true,destroy:()=>calls.push('in')},
    _outSocket:{readable:true,destroy:()=>calls.push('out')},
    _conoutSocketWorker:{dispose:()=>calls.push('worker')}};
  cleanup.call(fake);
  assert.equal(fake._inSocket.readable,false);assert.equal(fake._outSocket.readable,false);
  assert.deepEqual(calls,['in','out','worker']);
  fake._useConptyDll=true;calls.length=0;cleanup.call(fake);
  assert.deepEqual(calls,[]);
});
