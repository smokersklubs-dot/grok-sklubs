import assert from "node:assert/strict";
import { test } from "node:test";
import { verifiedInputCopy,newTransferBudget,type TransferIO } from "../src/workflow-verified-transfer.js";
function fixture(){
 const bytes=Buffer.from("result");
 const data=new Map([["source:out/result.txt",bytes]]);
 const io:TransferIO={
  list:()=>[{name:"result.txt",size:bytes.length,dir:false}],
  read:(b,p)=>{const v=data.get(b+":"+p);if(!v)throw Error("missing");return v;},
  write:(b,p,n,v)=>{const path=p+"/"+n;data.set(b+":"+path,Buffer.from(v));return {path};}
 };
 return {io,data,bytes};
}
test("WF03: transfer verifies byte-for-byte readback and returns deterministic evidence",()=>{
 const {io,data,bytes}=fixture();
 const a=verifiedInputCopy(io,"source","out","target","batch1",newTransferBudget());
 const b=verifiedInputCopy(io,"source","out","target","batch2",newTransferBudget());
 assert.deepEqual(data.get("target:batch1/result.txt"),bytes);
 assert.deepEqual(a,b);assert.equal(a.files,1);assert.equal(a.bytes,6);assert.match(a.manifestHash,/^[a-f0-9]{64}$/);
});
test("WF03: missing output, mismatch, path drift or partial copy cannot produce success",()=>{
 let f=fixture();f.io.list=()=>[];assert.throws(()=>verifiedInputCopy(f.io,"source","out","target","batch",newTransferBudget()));
 f=fixture();const write=f.io.write;f.io.write=(b,p,n,v)=>write(b,p,n,Buffer.from("broken"));assert.throws(()=>verifiedInputCopy(f.io,"source","out","target","batch",newTransferBudget()));
 f=fixture();f.io.write=()=>({path:"different"});assert.throws(()=>verifiedInputCopy(f.io,"source","out","target","batch",newTransferBudget()));
 f=fixture();f.io.list=()=>[{name:"result.txt",size:6,dir:false},{name:"missing.txt",size:6,dir:false}];assert.throws(()=>verifiedInputCopy(f.io,"source","out","target","batch",newTransferBudget()));
});
test("WF03: unsafe paths, oversize and aggregate limits fail closed",()=>{
 const f=fixture();const original=f.io.list;
 f.io.list=()=>[{name:"../secret",size:1,dir:false}];assert.throws(()=>verifiedInputCopy(f.io,"source","out","target","batch",newTransferBudget()));
 f.io.list=()=>[{name:"result.txt",size:5_000_001,dir:false}];assert.throws(()=>verifiedInputCopy(f.io,"source","out","target","batch",newTransferBudget()));
 f.io.list=original;assert.throws(()=>verifiedInputCopy(f.io,"source","out","target","batch",{files:60,bytes:0,entries:0}));
});
