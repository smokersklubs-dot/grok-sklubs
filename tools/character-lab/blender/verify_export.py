"""Validate a generated source model and its actual GLB round trip in Blender.

Run in a fresh background process; this script opens the source and imports GLB.
It checks static geometry and morph presence, not animation/material visual parity.
Optional --reference JSON contains browser surface samples for cross-language checks.
"""
import argparse
import json
import math
import struct
import sys
from pathlib import Path
import bpy
import bmesh
from mathutils import Vector

sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parent))
from build_profile import eye_anchor,load_profile,surface

MORPHS=["Basis","Squash","Stretch","Breathe","Wave"]

def inspect_scene(profile,check_manifold):
    meshes={obj.name:obj for obj in bpy.context.scene.objects if obj.type=="MESH"}
    assert set(meshes)=={"Character_Body","Eye_L","Eye_R"},list(meshes)
    body=meshes["Character_Body"]
    assert json.loads(body["source_profile"])==profile,"Embedded profile differs"
    assert list(body.data.shape_keys.key_blocks.keys())==MORPHS,"Missing body morph targets"
    result={}
    for name,obj in meshes.items():
        points=[obj.matrix_world@v.co for v in obj.data.vertices]
        assert points and all(math.isfinite(c) for p in points for c in p),"Non-finite mesh: "+name
        for key in obj.data.shape_keys.key_blocks if obj.data.shape_keys else []:
            assert all(math.isfinite(c) for v in key.data for c in v.co),"Non-finite morph: "+name
        if check_manifold:
            mesh=bmesh.new();mesh.from_mesh(obj.data)
            assert all(edge.is_manifold for edge in mesh.edges),"Open mesh: "+name
            mesh.free()
        result[name]={"vertices":len(points),"polygons":len(obj.data.polygons),
            "min":[min(p[i] for p in points) for i in range(3)],
            "max":[max(p[i] for p in points) for i in range(3)]}
    for side,name in ((-1,"Eye_L"),(1,"Eye_R")):
        eye=meshes[name]
        direction=Vector((side*.31*profile["eyeSpacing"],.09,1)).normalized()
        center,normal=eye_anchor(direction,profile)
        assert (eye.matrix_world.translation-center).length<1e-5,"Eye anchor mismatch: "+name
        facing=eye.matrix_world.to_quaternion()@Vector((0,-1,0))
        assert facing.dot(normal)>.99999,"Eye normal mismatch: "+name
    result["morphs"]=MORPHS[1:]
    result["materials"]=[m.name for m in bpy.data.materials if m.users]
    return result

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--blend",required=True,type=Path)
    parser.add_argument("--glb",required=True,type=Path)
    parser.add_argument("--profile",required=True,type=Path)
    parser.add_argument("--reference",type=Path)
    parser.add_argument("--report",required=True,type=Path)
    args=parser.parse_args(sys.argv[sys.argv.index("--")+1:])
    assert bpy.app.background,"Use a dedicated background Blender process"
    profile=load_profile(args.profile)
    blob=args.glb.read_bytes()
    magic,version,length=struct.unpack_from("<III",blob)
    assert magic==0x46546C67 and version==2 and length==len(blob),"Invalid GLB header"
    n,kind=struct.unpack_from("<II",blob,12)
    assert kind==0x4E4F534A,"GLB JSON chunk missing"
    document=json.loads(blob[20:20+n])
    assert document["asset"]["version"]=="2.0"
    assert len(document["meshes"])==3,"Unexpected GLB mesh count"
    morph_mesh=[m for m in document["meshes"] if "weights" in m]
    assert len(morph_mesh)==1 and morph_mesh[0]["extras"]["targetNames"]==MORPHS[1:]
    assert all(len(p["targets"])==4 for p in morph_mesh[0]["primitives"])
    bpy.ops.wm.open_mainfile(filepath=str(args.blend.resolve()))
    source=inspect_scene(profile,True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(args.glb.resolve()))
    imported=inspect_scene(profile,False)
    max_bounds_error=max(abs(source[name][bound][axis]-imported[name][bound][axis])
        for name in ("Character_Body","Eye_L","Eye_R") for bound in ("min","max") for axis in range(3))
    assert max_bounds_error<1e-5,"GLB round-trip changed world bounds"
    parity=None
    if args.reference:
        samples=json.loads(args.reference.read_text())
        count=0;max_error=0;eye_count=0;max_eye_error=0;max_normal_error=0
        for item in samples:
            for point in item["points"]:
                expected=point["position"]
                expected=Vector((expected[0],-expected[2],expected[1]))
                d=point["direction"]
                error=(surface(d[0],d[1],d[2],item["profile"])-expected).length
                max_error=max(max_error,error);count+=1
            for eye in item.get("eyes",[]):
                center,normal=eye_anchor(Vector(eye["direction"]),item["profile"])
                def converted(v): return Vector((v[0],-v[2],v[1]))
                max_eye_error=max(max_eye_error,(center-converted(eye["position"])).length)
                max_normal_error=max(max_normal_error,(normal-converted(eye["normal"])).length)
                eye_count+=1
        assert max_error<1e-5,"Browser/Blender surface mismatch"
        assert max_eye_error<1e-4 and max_normal_error<1e-4,"Browser/Blender eye-anchor mismatch"
        parity={"points":count,"max_error":max_error,"eye_anchors":eye_count,
            "max_eye_position_error":max_eye_error,"max_eye_normal_error":max_normal_error}
    report={"blender":bpy.app.version_string,"profile":profile,"source":source,"glb":imported,
        "glb_bytes":len(blob),"max_roundtrip_bounds_error":max_bounds_error,"surface_parity":parity,
        "limits":["Static rest pose and body morph targets validated.",
            "Eyes still need runtime anchoring when body morph values change.",
            "No accessories, runtime behavior, audio, or full browser shader/environment parity exported."]}
    args.report.parent.mkdir(parents=True,exist_ok=True)
    args.report.write_text(json.dumps(report,indent=2)+"\n")
    print(json.dumps(report,indent=2))

if __name__=="__main__": main()
