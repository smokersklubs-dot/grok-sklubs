import {createHash} from "node:crypto";
import {parseCreativeJob,type CreativeJob} from "./creative-job-state.js";
import {inspectCreativeImage} from "./creative-image-inspection.js";
export async function prepareCreativeOutput(raw:CreativeJob,bytes:Buffer){
 const job=parseCreativeJob(raw);
 if(job.phase!=="output-verified"||!job.outputDigest)throw Error("Output has not been verified");
 const report=await inspectCreativeImage(bytes);
 if(report.sha256!==job.outputDigest||report.format!=="png"||report.width!==job.width||report.height!==job.height)throw Error("Output does not match verified job");
 const manifest={version:1,jobId:job.id,sceneDigest:job.sceneDigest,workflowDigest:job.workflowDigest,checkpointDigest:job.checkpointDigest,outputDigest:report.sha256,width:report.width,height:report.height,format:report.format,bytes:report.bytes,generatedWithAI:true,artisticQualityVerified:false,provenance:"Original worker output preserved byte-for-byte; hashes identify artifacts, not signed content credentials or artistic approval."};
 const metadata=Buffer.from(JSON.stringify(manifest,null,2)+"\n");
 const base="creative-"+job.id;
 return {image:bytes,metadata,manifest,imageName:base+".png",metadataName:base+".json",metadataDigest:createHash("sha256").update(metadata).digest("hex")};
}
