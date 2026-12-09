import {test} from "node:test";
import assert from "node:assert/strict";
import {rankHighlights} from "../src/studio-highlight-ranking.js";
const cues=[
 {start:0,end:4,text:"Bienvenue dans cette présentation de notre nouveau logiciel."},
 {start:5.5,end:10,text:"Le montage vidéo conserve les sources et synchronise automatiquement les pistes."},
 {start:12,end:17,text:"La bibliothèque privée protège les fichiers et les projets."},
 {start:19,end:24,text:"Le montage vidéo permet aussi de vérifier les raccords audio."}
];
test("query ranks matching actual transcript passages",()=>{
 const r=rankHighlights(cues,25,"montage vidéo",4,10);
 assert.equal(r.candidates.length,2);
 assert.ok(r.candidates.every(x=>x.matched.includes("montage")&&x.matched.includes("video")));
 assert.ok(r.candidates.every(x=>cues.some(c=>c.start===x.start&&c.end===x.end&&c.text===x.excerpt)));
 assert.equal(r.requiresReview,true);assert.equal(r.semanticQualityVerified,false);
});
test("no lexical match gives no invented candidate",()=>assert.deepEqual(rankHighlights(cues,25,"astronomie").candidates,[]));
test("ranking is deterministic, bounded and non-overlapping",()=>{
 const r=rankHighlights(cues,25,"",2,20);assert.deepEqual(r,rankHighlights(cues,25,"",2,20));assert.ok(r.candidates.length<=2);
 for(const a of r.candidates)for(const b of r.candidates)if(a!==b)assert.ok(a.end<=b.start||b.end<=a.start);
});
test("invalid or overlapping transcript rejected",()=>{
 assert.throws(()=>rankHighlights([{start:0,end:4,text:"x"},{start:3,end:6,text:"y"}],10));
 assert.throws(()=>rankHighlights(cues,3));assert.throws(()=>rankHighlights(cues,25,"",13));
});
test("does not splice over a long gap or exceed maximum duration",()=>{
 assert.ok(rankHighlights(cues,25,"",12,5).candidates.every(x=>x.end-x.start<=5));
 assert.equal(rankHighlights([{start:0,end:1,text:"un deux trois"},{start:4,end:5,text:"quatre cinq six"}],6).candidates.length,0);
});
