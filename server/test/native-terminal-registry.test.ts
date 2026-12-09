import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nativeTerminalRegistry } from "../src/migrations/037-native-terminal-registry.js";
import { terminalRegistry } from "../src/competitor/terminal-registry.js";
import { terminalId } from "../src/competitor/terminal-protocol.js";

test("native terminal metadata and exclusive operation survive connection restart; no stale-token release",()=>{
  const dir=mkdtempSync(join(tmpdir(),"sklubot-terminal-"));
  const file=join(dir,"test.db");
  const owner={id:"b1",userId:"u1"},foreign={id:"b1",userId:"u2"},other={id:"b2",userId:"u2"};
  let db=new DatabaseSync(file);let peer:DatabaseSync|undefined;
  try {
    db.exec("PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY); CREATE TABLE bots(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE); INSERT INTO users VALUES('u1'),('u2'); INSERT INTO bots VALUES('b1','u1'),('b2','u2');");
    nativeTerminalRegistry(db);
    let r=terminalRegistry(db);
    const token=r.acquire(owner,"create")!;
    assert.ok(token);
    const id=terminalId();
    assert.equal(r.observe(owner,token,[id],{id,profileId:"p1"})[0].profile_id,"p1");
    peer=new DatabaseSync(file);
    const second=terminalRegistry(peer);
    assert.equal(second.acquire(owner,"input"),null);
    assert.equal(second.acquire(foreign,"input"),null);
    assert.equal(second.release(foreign,token),false);
    assert.throws(()=>second.observe(foreign,token,[id]));
    const otherToken=second.acquire(other,"list")!;
    assert.ok(otherToken);
    assert.deepEqual(second.observe(other,otherToken,[]),[]);
    assert.equal(second.release(other,otherToken),true);
    peer.close();peer=undefined;db.close();
    db=new DatabaseSync(file);r=terminalRegistry(db);
    assert.equal(r.acquire(owner,"input"),null);
    assert.equal(r.release(owner,"stale-token"),false);
    assert.equal(r.observe(owner,token,[id])[0].profile_id,"p1");
    assert.equal(r.observe(owner,token,[])[0].state,"missing");
    assert.equal(r.observe(owner,token,[id])[0].state,"live");
    assert.equal(r.observe(owner,token,[],undefined,id)[0].state,"closed");
    assert.equal(r.release(owner,token),true);
    const next=r.acquire(owner,"list")!;
    assert.notEqual(next,token);
    assert.equal(r.release(owner,token),false);
    assert.equal(r.release(owner,next),true);
  } finally {peer?.close();db.close();rmSync(dir,{recursive:true,force:true});}
});
