import {exportSite} from './export.mjs';
const scene={version:1,id:'horizon',canvas:{width:1440,height:900},layers:['far','mid','near'].map((id,z)=>({id,asset:'assets/'+id+'.svg',z,opacity:1,anchor:{x:.5,y:.5},travel:{x:0,y:[.03,.08,.16][z]}}))};
const track=(layer,property,a,b,ease='inOut')=>({layer,property,keys:[{time:0,value:a,ease:'linear'},{time:4,value:b,ease}]});
const make=tracks=>({version:1,duration:4,trigger:'scroll',tracks});
const sequence={version:1,clips:[{scene,timeline:make([track('far','scale',1,1.12),track('near','y',0,.12)]),overlap:0},{scene,timeline:make([track('mid','scale',1,1.2),track('near','rotation',0,8),track('near','opacity',1,.75)]),overlap:1}]};
if(!process.argv[2])throw Error('Usage: node demo.mjs NEW_OUTPUT_DIRECTORY');
console.log(await exportSite(sequence,process.argv[2]));
