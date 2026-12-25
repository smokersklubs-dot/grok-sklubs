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

test('ConPTY output worker handles ordinary consumer disconnects, but not unexpected pipe errors',t=>{
  let manifest;
  try { manifest=require.resolve('node-pty/package.json'); }
  catch(e) { if(process.platform==='win32')throw e; t.skip('Optional node-pty not installed on this platform'); return; }
  const {EventEmitter}=require('node:events');
  const vm=require('node:vm');
  const fs=require('node:fs');
  const worker=path.join(path.dirname(manifest),'lib','worker','conoutSocketWorker.js');
  const calls=[];
  class Source extends EventEmitter {
    setEncoding(){}
    connect(name,ready){ready();}
    pipe(target){calls.push(['pipe',target]);}
    unpipe(target){calls.push(['unpipe',target]);}
  }
  let accept;
  const dependencies={
    worker_threads:{workerData:{conoutPipeName:'fixture'},parentPort:{postMessage(){}}},
    net:{Socket:Source,createServer(callback){accept=callback;return {listen(){}};}},
    '../shared/conout':{getWorkerPipeName:()=> 'fixture-worker'},
  };
  vm.runInNewContext(fs.readFileSync(worker,'utf8'),{exports:{},require(name){assert.ok(dependencies[name]);return dependencies[name];}});
  for(const code of ['EPIPE','ECONNRESET']){
    const consumer=new EventEmitter();
    consumer.destroy=()=>calls.push(['destroy',consumer]);
    accept(consumer);
    consumer.emit('error',Object.assign(new Error('closed'),{code}));
    assert.deepEqual(calls.splice(0),[['pipe',consumer],['unpipe',consumer],['destroy',consumer]]);
  }
  const consumer=new EventEmitter();consumer.destroy=()=>assert.fail('unexpected error must fail');
  accept(consumer);
  assert.throws(()=>consumer.emit('error',Object.assign(new Error('unexpected'),{code:'EACCES'})),/unexpected/);
});
