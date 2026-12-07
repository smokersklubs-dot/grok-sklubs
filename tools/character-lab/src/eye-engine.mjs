export const EYE_STYLES=Object.freeze({oval:[.115,.19,.075],round:[.145,.145,.085],wide:[.19,.115,.07],small:[.085,.125,.065]});
export const EYE_LABELS=Object.freeze({oval:'Ovales',round:'Ronds',wide:'Larges',small:'Discrets'});
export function eyePose(side,frame,profile){
 const separation=profile.eyeSpacing;
 const direction=[side*.31*separation+frame.gaze[0]*.105,.09+frame.gaze[1]*.09,1];
 const length=Math.hypot(...direction);
 const style=EYE_STYLES[profile.eyeStyle];
 return {direction:direction.map(x=>x/length),scale:[style[0]*profile.eyeSize,style[1]*profile.eyeSize*frame.eyeOpen,style[2]*profile.eyeSize]};
}
