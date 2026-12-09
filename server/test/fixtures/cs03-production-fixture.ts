import {writeFileSync} from "node:fs";
import {motionWorkerPayload} from "../../src/studio-motion-worker.js";
import type {StudioStory} from "../../src/videostudio.js";
const story={aspect:"wide",platform:"youtube",scenes:[{seconds:1}],layers:[{id:"moving",kind:"shape",shape:"rect",start:0,length:1,x:.25,y:.5,w:.2,h:.3,fill:"#ff0000",keys:[{p:"x",t:0,v:.25},{p:"x",t:.5,v:.75}]}]} as StudioStory;
const payload=motionWorkerPayload(story,1,true);
if(!payload)throw Error("Expected production worker");
writeFileSync(process.argv[2],JSON.stringify({motionWorker:payload}));
