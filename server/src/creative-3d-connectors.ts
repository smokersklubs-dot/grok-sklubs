type Snapshot={name:string;status:string;tools:{name:string;readOnly:boolean}[]};
export function discover3DConnectors(snapshots:Snapshot[]){
 return snapshots.slice(0,100).flatMap(s=>{
  const provider=/blender|tripo|meshy|hunyuan|rodin|3d/i.test(s.name);
  const names=s.tools.filter(t=>/3d|mesh|blender|scene|rig|morph|model.*generat/i.test(t.name)&&/^[A-Za-z0-9_.-]{1,100}$/.test(t.name)).map(t=>t.name).slice(0,30);
  if(!provider&&!names.length)return [];
  return [{name:s.name.slice(0,60),status:s.status,tools:names,qualified:false,executionAuthorized:false}];
 });
}
export function image3DRoute(mode:unknown){
 if(mode==="texture-plane"||mode==="depth-relief")return {mode,engine:"native image mesh",requiresDepth:mode==="depth-relief",reconstructsHiddenSurfaces:false,externalCall:false,executed:false};
 if(mode==="full-object")return {mode,engine:"qualified image-to-3D provider required",candidates:["Tripo","Meshy","Hunyuan3D"],requirements:["Inspect actual model capabilities and license","Check owner-approved reference and privacy destination","Explicit cost authorization for any paid generation","Verify retrieved GLB/mesh, texture, scale, topology and all sides","Use Blender for retopology and rigging when required"],reconstructsHiddenSurfaces:true,executed:false,authorized:false,notes:"Target capability, not a reconstruction result. Hidden surfaces are inferred by a generative engine and may be inaccurate."};
 throw Error("Unknown image-to-3D mode");
}
