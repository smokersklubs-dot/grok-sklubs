'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {makeCore}=require('./helpers');
const bob={id:'bot_b',name:'Bob'};
test('transient disconnect aborts job but original bot can retrieve bounded output after new session',async()=>{
  let aborted=false;
  const h=makeCore({autoConfirm:true,extraCaps:{runShell:({signal,onChunk})=>new Promise(resolve=>{
    onChunk('stdout','before disconnect');
    signal.addEventListener('abort',()=>{aborted=true;resolve({exitCode:null});},{once:true});
  })}});
  await h.req('session.start');
  const started=await h.req('shell.start',{command:'echo hello'});
  assert.equal(started.ok,true);
  const id=started.result.jobId;
  h.core.onDisconnected();
  assert.equal(aborted,true);
  assert.equal((await h.req('shell.read',{jobId:id})).error.code,'no_session');
  await h.req('session.start');
  const read=await h.req('shell.read',{jobId:id});
  assert.equal(read.ok,true);assert.equal(read.result.interrupted,true);assert.equal(read.result.stdout,'before disconnect');
  h.core.stop('user'); h.core.unlock(); await h.req('session.start',{},bob);
  assert.equal((await h.req('shell.read',{jobId:id},bob)).error.code,'not_found');
  h.core.endSession('bot');
});
