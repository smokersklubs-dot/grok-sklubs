// Pure projection helper: fits the character in short, wide or portrait companion viewports.
export function portraitFraming(aspect,profile){
 const a=Number.isFinite(aspect)&&aspect>0?aspect:1;
 const top=['halo','sprout','headphones'].includes(profile.accessory)?.28:0;
 const halfY=1.25*profile.height+top,halfX=1.22*profile.width;
 const half=Math.max(halfY,halfX/a);
 return {targetY:top*.55,distance:half/Math.tan(36*Math.PI/360)+.55*profile.depth};
}
