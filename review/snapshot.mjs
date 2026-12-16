import * as fs from "node:fs";
import {createHash} from "node:crypto";
import {join} from "node:path";
import assert from "node:assert/strict";
export const digest=(file)=>{
  const hash=createHash("sha256"), b=Buffer.alloc(1024*256);
  const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
  try{
    const stat=fs.fstatSync(fd);
    assert(stat.isFile() && stat.nlink===1);
    let n;
    while ((n=fs.readSync(fd,b,0,b.length,null))>0) hash.update(b.subarray(0,n));
    return hash.digest("hex");
  } finally {fs.closeSync(fd)}
};
export const names=["sklubot.db","sklubot.db-wal","sklubot.db-journal"];
const listing=(dir)=>{
  const info={};
  for (const n of names) {
    const p=join(dir,n),s=fs.lstatSync(p,{throwIfNoEntry:false,bigint:true});
    if(!s && n!==names[0])continue;
    assert(s && s.isFile() && s.nlink===1n);
    if(n===names[0])assert(s.size>=512n);
    info[n]=[s.size,s.ino,s.ctimeNs,s.mtimeNs].map(String);
  }
  return info;
};
const hashes=(d,list)=>Object.fromEntries(Object.keys(list).map(n=>[n,digest(join(d,n))]));
export function durable(file){
  const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
  try{fs.fsyncSync(fd)} finally {fs.closeSync(fd)}
}
export function keep(file,obj){
  fs.writeFileSync(file,JSON.stringify(obj,null,2)+"\n",{flag:"wx",mode:0o600});
  durable(file);
}
export function duplicate(dir,out,sums) {
  fs.mkdirSync(out,{mode:0o700});
  for (const n of Object.keys(sums)) {
    assert(names.includes(n));
    const file=join(out,n);
    fs.copyFileSync(join(dir,n),file,fs.constants.COPYFILE_EXCL);
    fs.chmodSync(file,0o600);
    durable(file);
    assert.equal(digest(file),sums[n]);
  }
  durable(out);
}
export function snapshot(dir,vault) {
  // This volume must already be offline. Never open it with SQLite. The shm
  // index is rebuilt from the WAL on a second disposable copy only.
  const before=listing(dir),out=join(vault,"archive");
  const total=Object.values(before).reduce((a,p)=>a+Number(p[0]),0);
  const stat=fs.statfsSync(vault);
  assert(stat.bavail*stat.bsize > 8*total+256*1024*1024);
  const sum=hashes(dir,before);
  assert.deepEqual(listing(dir),before);
  if(!fs.existsSync(out)){
    const stage=fs.mkdtempSync(join(vault,".capture-"));
    const copy=join(stage,"cold");
    duplicate(dir,copy,sum);
    assert.deepEqual(listing(dir),before);
    assert.deepEqual(hashes(dir,before),sum);
    keep(join(copy,"SHA256.json"),{files:sum,at:new Date().toISOString()});
    durable(copy);
    assert(!fs.existsSync(out));
    fs.renameSync(copy,out);
    fs.rmdirSync(stage);
    durable(vault);
  }
  assert(fs.lstatSync(out).isDirectory());
  assert.deepEqual(JSON.parse(fs.readFileSync(join(out,"SHA256.json"),"utf8")).files,sum);
  const recheck=()=>{
    assert.deepEqual(listing(dir),before);
    assert.deepEqual(hashes(dir,before),sum);
    assert.deepEqual(hashes(out,listing(out)),sum);
    assert.deepEqual(listing(dir),before);
  };
  recheck();
  return {out,sum,recheck};
}
