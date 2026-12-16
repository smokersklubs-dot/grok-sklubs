'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { TerminalJournal } = require('../../src/main/terminal-journal');
const { runShell } = require('../../src/main/capabilities/shell');

const job = { botId:'bot-a', out:'log', err:'', truncated:false, done:false, exitCode:null, startedAt:0, endedAt:0 };
test('journal preserves only the original bot snapshot and reports interrupted state', () => {
  const j = new TerminalJournal(() => 1000), id = j.id();
  j.save(id,job);
  assert.notEqual(id,j.id());
  assert.equal(j.read(id,'bot-b'),null);
  assert.equal(j.read(id,'bot-a').interrupted,true);
  assert.equal(j.read(id,'bot-a').running,false);
  assert.equal(j.read(id,'bot-a').exitCode,null);
  assert.equal(j.read(id,'bot-a').stdout,'log');
});
test('journal expires, bounds output and purges on clear', () => {
  let now=1000; const j=new TerminalJournal(()=>now), id=j.id();
  j.save(id,{...job,out:'a'.repeat(100000)});
  assert.equal(j.read(id,'bot-a').stdout.length,32768);
  assert.equal(j.read(id,'bot-a').truncated,true);
  for(let i=0;i<20;i++) j.save(j.id(),job);
  assert.equal(j.read(id,'bot-a'),null);
  const recent=j.id(); j.save(recent,job); now+=15*60000;
  assert.equal(j.read(recent,'bot-a'),null);
  const last=j.id(); j.save(last,job); j.clear(); assert.equal(j.read(last,'bot-a'),null);
});
test('missing working directory and pre-aborted commands never execute', async () => {
  const args={ command:'echo unexpected',timeoutMs:1000,maxOutputBytes:4096,cwd:null };
  const ac=new AbortController(); ac.abort();
  const stopped=await runShell({...args,signal:ac.signal});
  assert.equal(stopped.cancelled,true);assert.equal(stopped.stdout,'');
  const absent=await runShell({...args,cwd:require('node:path').join(require('node:os').tmpdir(),'missing-'+require('node:crypto').randomUUID())});
  assert.equal(absent.exitCode,null);assert.equal(absent.stdout,'');assert.match(absent.stderr,/unavailable/);
});
