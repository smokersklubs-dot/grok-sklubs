import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
const dir = mkdtempSync(join(tmpdir(), "ollobu-teach-overflow-"));
process.env.DATA_DIR=dir; process.env.SESSION_SECRET="fixture-secret-only-fixture-secret";
process.env.NO_SCHEDULER="1"; process.env.DESKTOP_RESOLUTION="1280x800x24";
after(()=>rmSync(dir,{recursive:true,force:true}));
const { appSecretBoxes, screenWidth, screenHeight } = await import("../src/teachappmask.js");
type Run = NonNullable<Parameters<typeof appSecretBoxes>[1]>;
const whole = [[0,0,screenWidth(),screenHeight()]];
const header="level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext";
// Synthetic Tesseract TSV words with valid coordinate geometry inside a 1200x700 window.
const ocr = (n:number) => [header,...Array.from({length:n},(_,i)=>`5\t1\t1\t1\t${Math.floor(i/10)+1}\t${i%10+1}\t${(i%10)*110}\t${Math.floor(i/10)*20}\t100\t15\t95\ttoken=fixture`)].join("\n");
const windows = (n:number) => Array.from({length:n},(_,i)=>`0x${(i+1).toString(16)} 0 10 60 1200 700 fixture Editor ${i+1}`).join("\n");
const fake = (win:string, text:string, calls:string[] = []) => (async(args:string[])=>{const cmd=args.at(-1)??""; calls.push(cmd); return {code:0,stdout:Buffer.from(cmd.includes("wmctrl")?win:text),stderr:"",timedOut:false};}) as Run;
test("too many visible windows must hide entire screen before OCR, never silently omit the thirteenth",async()=>{
 const calls:string[]=[]; assert.deepEqual(await appSecretBoxes("fixture",fake(windows(13),ocr(1),calls)),whole); assert.equal(calls.filter(c=>c.includes("tesseract")).length,0);
});
test("an incomplete or nonempty malformed window list cannot be mistaken for an empty safe screen",async()=>{
 const calls:string[]=[]; assert.deepEqual(await appSecretBoxes("fixture",fake(windows(1)+"\n0xBROKEN",ocr(1),calls)),whole); assert.equal(calls.filter(c=>c.includes("tesseract")).length,0);
});
test("more than 200 secret word boxes hides the entire window instead of leaking the last word",async()=>{
 assert.deepEqual(await appSecretBoxes("fixture",fake(windows(1),ocr(201))), [[2,12,1208,748]]);
});
test("aggregate exceeding 200 rectangles hides entire screen",async()=>{
 assert.deepEqual(await appSecretBoxes("fixture",fake(windows(1)+"\n0x99 0 30 70 1200 700 fixture Editor 2",ocr(101))),whole);
});
test("normal valid list and bounded OCR remain granular; sticky panel and empty list behavior preserved",async()=>{
 const one=await appSecretBoxes("fixture",fake("0x00 -1 0 776 1280 24 fixture panel\n"+windows(1),ocr(1))); assert.deepEqual(one,[[-1,9,106,21]]);
 assert.deepEqual(await appSecretBoxes("fixture",fake("",ocr(1))),[]);
});

test("malformed or out-of-crop OCR cannot silently produce no masks",async()=>{
 for(const malformed of ["not a tsv",header+"\n5\tbroken",ocr(1).replace("\t0\t0\t100\t15\t", "\t99999\t0\t100\t15\t")]) {
  assert.deepEqual(await appSecretBoxes("fixture",fake(windows(1),malformed)),[[2,12,1208,748]]);
 }
});
test("bounded streaming prevents dropped prefixes; timeout and overflow fail closed",async()=>{
 const calls:string[]=[];
 const streaming:Run=async(args,opts)=>{
  const cmd=args.at(-1)??""; calls.push(cmd); const data=Buffer.from(cmd.includes("wmctrl")?windows(1):ocr(1));
  assert.equal(typeof opts?.output,"function"); await opts!.output!(data.subarray(0,7)); await opts!.output!(data.subarray(7));
  return {code:0,stdout:Buffer.alloc(0),stderr:"",timedOut:false};
 };
 assert.deepEqual(await appSecretBoxes("fixture",streaming),[[-1,9,106,21]]);
 const exceeded:Run=async(_args,opts)=>{await opts!.output!(Buffer.alloc(opts!.maxBytes!+1));return {code:0,stdout:Buffer.alloc(0),stderr:"",timedOut:false};};
 assert.deepEqual(await appSecretBoxes("fixture",exceeded),whole);
 assert.deepEqual(await appSecretBoxes("fixture",(async()=>({code:0,stdout:Buffer.from(windows(1)),stderr:"",timedOut:true})) as Run),whole);
});
