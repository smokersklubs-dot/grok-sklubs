import {inspectCreativeImage,compareOutsideRegion} from "./creative-image-inspection.js";
export async function compareDesignVisuals(reference:Buffer,result:Buffer,expectedReference:string,expectedResult:string){
 const a=await inspectCreativeImage(reference),b=await inspectCreativeImage(result);
 if(a.sha256!==expectedReference||b.sha256!==expectedResult)throw Error("Selected image changed");
 const sameSize=a.width===b.width&&a.height===b.height;
 const difference=sameSize?await compareOutsideRegion(reference,result,{x:0,y:0,width:a.width,height:a.height}):null;
 return {reference:a,result:b,sameSize,changedPixels:difference?.changedInside??null,changedPercent:difference?Number((100*difference.changedInside/difference.insidePixels).toFixed(4)):null,exactDecodedMatch:difference?difference.changedInside===0:null,artisticQualityVerified:false,notes:"Raw decoded pixel difference is not a perceptual similarity or fidelity score. Different dimensions are not registered or resized; inspect real screenshots and design intent separately."};
}
