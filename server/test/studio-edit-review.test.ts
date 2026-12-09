import {test} from "node:test";
import assert from "node:assert/strict";
import {buildMultiRushPlan} from "../src/studio-cut-plan.js";
import {reviewSilences,exportMetadataReview} from "../src/studio-edit-review.js";
const sources=new Map([["uploads/a.mp4",{duration:10,hasAudio:true}],["uploads/b.webm",{duration:8,hasAudio:false}]]);
test("multiple rushes preserve ordered sources and matching audio",()=>{
 const p=buildMultiRushPlan(sources,[{file:"uploads/b.webm",start:1,end:3},{file:"uploads/a.mp4",start:4,end:7,volume:.7}]);
 assert.equal(p.duration,5);assert.equal(p.clips.length,3);assert.equal(p.clips[0].path,"uploads/b.webm");assert.equal(p.clips[1].start,2);assert.equal(p.clips[2].start,2);assert.equal(p.clips[2].volume,.7);assert.equal(new Set(p.clips.map(c=>c.id)).size,3);
});
test("multi-source rejects unknown media, invalid ranges, and limit",()=>{
 for(const r of [[{file:"uploads/x.mp4",start:0,end:1}],[{file:"uploads/b.webm",start:0,end:9}],Array(25).fill({file:"uploads/a.mp4",start:0,end:1})])assert.throws(()=>buildMultiRushPlan(sources,r));
});
test("review preserves protected speech and source-time offsets",()=>{
 const p=reviewSilences({start:10,end:20},[{start:12,end:18}],[{start:14,end:16}],.1);
 assert.equal(p.proposals.length,2);assert.ok(p.proposals[0].end<=14);assert.ok(p.proposals[1].start>=16);assert.equal(p.retained[0].start,10);assert.equal(p.retained.at(-1)?.end,20);assert.equal(p.requiresReview,true);
});
test("review leaves tiny boundary cuts alone and validates input",()=>{
 const p=reviewSilences({start:0,end:10},[{start:0,end:3},{start:8,end:10}],[],.1);assert.equal(p.proposals.length,0);
 assert.throws(()=>reviewSilences({start:0,end:61},[]));assert.throws(()=>reviewSilences({start:0,end:10},[{start:3,end:2}]));
});
test("export metadata distinguishes pass from visual verification",()=>{
 const expected={duration:5,width:1920,height:1080,fps:30,audio:true};
 const report={duration:5.03,video:{width:1920,height:1080,avg_frame_rate:"30/1",codec_name:"h264"},audio:{codec_name:"aac"}};
 const ok=exportMetadataReview(report,expected);assert.equal(ok.metadataPassed,true);assert.equal(ok.visualAndAudioInspectionRequired,true);
 const wrong=exportMetadataReview({...report,duration:7,audio:null},expected);assert.equal(wrong.metadataPassed,false);assert.equal(wrong.checks.find(c=>c.name==="duration")?.pass,false);
 assert.equal(exportMetadataReview({...report,video:{...report.video,avg_frame_rate:"0/0"}},expected).metadataPassed,false);
});
