import {writeFileSync} from "node:fs";
import {timelineComposition} from "../../src/studiomotion.js";
const path=process.argv[2];if(!path)throw Error("Choose an output file");
const motion={type:"timeline" as const,design:"classic" as const,start:.5,end:2.5,title:"SKLUBOT",steps:["Prepare","Render","Verify"]};
writeFileSync(path,timelineComposition(motion,"vertical",{width:1080,height:1920,fps:30}));
