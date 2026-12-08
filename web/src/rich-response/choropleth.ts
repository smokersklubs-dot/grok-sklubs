export type Region={id:string;label:string;rings:number[][][]};
export type RegionValue={id:string;value:number};
export function joinRegions(regions:Region[],values:RegionValue[]){
 if(!Array.isArray(regions)||!regions.length||regions.length>200||!Array.isArray(values)||values.length>200)throw new Error("Invalid region data");
 const ids=new Set<string>(),lookup=new Map<string,number>();let vertices=0;
 for(const v of values){if(typeof v.id!=="string"||!v.id||v.id.length>120||lookup.has(v.id)||!Number.isFinite(v.value)||Math.abs(v.value)>1e12)throw new Error("Invalid region value");lookup.set(v.id,v.value);}
 for(const r of regions){if(typeof r.id!=="string"||!r.id||r.id.length>120||ids.has(r.id)||typeof r.label!=="string"||r.label.length>120||!Array.isArray(r.rings)||!r.rings.length||r.rings.length>30)throw new Error("Invalid region");ids.add(r.id);
 for(const ring of r.rings){if(!Array.isArray(ring)||ring.length<4||ring.length>500)throw new Error("Invalid ring");vertices+=ring.length;if(vertices>20000)throw new Error("Too many vertices");
 for(const p of ring)if(!Array.isArray(p)||p.length!==2||!p.every(x=>typeof x==="number"&&Number.isFinite(x)&&x>=0&&x<=1000))throw new Error("Invalid projected point");
 const first=ring[0],last=ring[ring.length-1];if(first[0]!==last[0]||first[1]!==last[1])throw new Error("Unclosed ring");}}
 if([...lookup.keys()].some(id=>!ids.has(id)))throw new Error("Unknown region");
 const numbers=[...lookup.values()],min=numbers.length?Math.min(...numbers):0,max=numbers.length?Math.max(...numbers):0;
 return {min,max,regions:regions.map(r=>{const value=lookup.get(r.id);return {...r,value,intensity:value===undefined?null:min===max?.5:(value-min)/(max-min)};})};
}
