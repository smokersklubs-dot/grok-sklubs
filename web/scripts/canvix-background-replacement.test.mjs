import {backgroundReplaced,addTextLayer,setImageCrop,setRetouch,createDoc} from "../src/lib/creative-graphics/editor.ts";
import assert from "node:assert/strict"; import {test} from "node:test";
const d=addTextLayer(setImageCrop(setRetouch(createDoc(800,600),{brightness:25}),{left:10,top:0,right:0,bottom:0}),"Texte",{x:10,y:15});
test("background replacement does not reset dimensions, layers, retouch or crop",()=>{
 const n=backgroundReplaced(d);assert.deepEqual({...n,rev:d.rev},d);assert.equal(n.rev,d.rev+1);assert.notEqual(n,d);
});
