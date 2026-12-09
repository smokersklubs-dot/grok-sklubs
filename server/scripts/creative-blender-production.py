"""Operator-only synthetic qualification. Use a reviewed, self-contained GLB and plan.
Run in an isolated offline Blender instance, not via unrestricted MCP execute_code.
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python this.py -- asset.glb plan.json
Exports a .blend and one still per shot, not a fully rendered movie.
"""
import hashlib
import json
import math
import pathlib
import sys
import tempfile

def main():
    import bpy
    from mathutils import Vector
    args = sys.argv[sys.argv.index("--") + 1:]
    if len(args) not in (2,4) or (len(args)==4 and args[2]!="--animation-frames"):
        raise ValueError("Provide GLB and typed production plan, optionally --animation-frames N")
    animation_frames=int(args[3]) if len(args)==4 else 0
    if not 0<=animation_frames<=24:
        raise ValueError("Qualification animation limit")
    asset, plan = map(pathlib.Path, args[:2])
    if asset.suffix.lower() != ".glb" or asset.stat().st_size > 8_000_000 or plan.stat().st_size > 200_000:
        raise ValueError("Input limit")
    p = json.loads(plan.read_text(encoding="utf-8"))
    data = asset.read_bytes()
    if len(data) > 8_000_000 or hashlib.sha256(data).hexdigest() != p["assetSha256"]:
        raise ValueError("Asset digest mismatch")
    # Require server inspection and operator review of the exact GLB and typed plan before invoking.
    if p["version"] != 1 or p["renderer"] not in ("cycles", "eevee") or p["fps"] not in (24,25,30):
        raise ValueError("Invalid production settings")
    if not 1 <= len(p["shots"]) <= 16 or not 1 <= len(p["lights"]) <= 6 or len(p["rigTracks"]) > 32 or len(p["faceTracks"]) > 32:
        raise ValueError("Scene limit")
    if not 320 <= p["width"] <= 1920 or not 320 <= p["height"] <= 1920 or p["width"]*p["height"] > 2073600:
        raise ValueError("Resolution limit")
    # Reject external resources and extensions independently of the server report.
    import struct
    if len(data)<28:
        raise ValueError("GLB header")
    magic,version,length,jlen,jtype=struct.unpack_from("<5I",data)
    if (magic,version,length,jtype)!=(0x46546c67,2,len(data),0x4e4f534a) or jlen>1_000_000 or jlen%4 or 28+jlen>len(data):
        raise ValueError("GLB header")
    gltf=json.loads(data[20:20+jlen])
    def check(v, depth=0):
        if depth>32:
            raise ValueError("GLB nesting")
        if isinstance(v,dict):
            if set(v)&{"uri","extensions","extensionsRequired","extensionsUsed","sparse"}:
                raise ValueError("Unsupported resources")
            for x in v.values():check(x,depth+1)
        elif isinstance(v,list):
            for x in v:check(x,depth+1)
    check(gltf)
    out=pathlib.Path(tempfile.mkdtemp(prefix="sklubot-blender-production-"))
    verified=out/"input.glb"
    verified.write_bytes(data)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s=bpy.context.scene
    s.render.fps=p["fps"]
    s.frame_start=0
    s.frame_end=p["shots"][-1]["end"]
    if not 1<=s.frame_end<=1800:
        raise ValueError("Timeline limit")
    if "FINISHED" not in bpy.ops.import_scene.gltf(filepath=str(verified)):
        raise RuntimeError("Import failed")
    imported=list(s.objects)
    imported_actions=len(bpy.data.actions)
    # Plans use GLTF Y-up; Blender imports into Z-up. Convert stage positions.
    def xyz(v):return Vector((v[0],-v[2],v[1]))
    def find(name,kind):
        matches=[o for o in imported if o.name==name and o.type==kind]
        if len(matches)!=1:raise ValueError("Missing or ambiguous target: "+name)
        return matches[0]
    for t in p["rigTracks"]:
        obj=find(t["object"],"ARMATURE")
        bone=obj.pose.bones.get(t["bone"])
        if bone is None:raise ValueError("Unknown bone")
        bone.rotation_mode="XYZ"
        for k in t["keys"]:
            bone.rotation_euler=tuple(math.radians(v) for v in k["rotation"])
            bone.keyframe_insert(data_path="rotation_euler",frame=k["frame"])
    for t in p["faceTracks"]:
        obj=find(t["object"],"MESH")
        shapes=obj.data.shape_keys
        key=shapes.key_blocks.get(t["morph"]) if shapes else None
        if key is None or key==shapes.key_blocks[0]:raise ValueError("Unknown morph")
        for k in t["keys"]:
            key.value=k["weight"]
            key.keyframe_insert(data_path="value",frame=k["frame"])
    for l in p["lights"]:
        light=bpy.data.lights.new(l["id"],"AREA")
        light.energy=l["power"]
        light.size=l["size"]
        h=l["color"].lstrip("#")
        light.color=tuple((v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4) for v in [int(h[i:i+2],16)/255 for i in (0,2,4)])
        obj=bpy.data.objects.new(l["id"],light)
        s.collection.objects.link(obj)
        obj.location=xyz(l["position"])
        obj.rotation_euler=(xyz(l["target"])-obj.location).to_track_quat("-Z","Y").to_euler()
    cameras=[]
    for shot in p["shots"]:
        camera=bpy.data.cameras.new("Camera "+shot["id"])
        camera.lens=shot["lens"]
        obj=bpy.data.objects.new("Camera "+shot["id"],camera)
        target=bpy.data.objects.new("Target "+shot["id"],None)
        s.collection.objects.link(obj)
        s.collection.objects.link(target)
        constraint=obj.constraints.new("TRACK_TO")
        constraint.target=target
        constraint.track_axis="TRACK_NEGATIVE_Z"
        constraint.up_axis="UP_Y"
        for k in shot["camera"]:
            obj.location=xyz(k["position"])
            target.location=xyz(k["target"])
            obj.keyframe_insert(data_path="location",frame=k["frame"])
            target.keyframe_insert(data_path="location",frame=k["frame"])
        # Linear camera keyframes: version-specific action access must be qualified.
        for animated in (obj,target):
            action=animated.animation_data.action
            curves=getattr(action,"fcurves",None)
            if curves is None:
                # Modern layered actions.
                curves=action.layers[0].strips[0].channelbag(animated.animation_data.action_slot).fcurves
            for curve in curves:
                for key in curve.keyframe_points:key.interpolation="LINEAR"
        marker=s.timeline_markers.new(shot["label"],frame=shot["start"])
        marker.camera=obj
        cameras.append((shot,obj))
    s.camera=cameras[0][1]
    s.world=bpy.data.worlds.new("Neutral studio")
    s.world.use_nodes=True
    s.world.node_tree.nodes.get("Background").inputs[0].default_value=(.1,.1,.1,1)
    s.render.engine="CYCLES" if p["renderer"]=="cycles" else "BLENDER_EEVEE"
    if p["renderer"]=="cycles":
        s.cycles.device="CPU"
        s.cycles.samples=24
        # Ubuntu CPU build can lack OpenImageDenoise; no dependency on optional denoising.
        s.cycles.use_denoising=False
    s.render.resolution_x=p["width"]
    s.render.resolution_y=p["height"]
    s.render.resolution_percentage=100
    s.render.image_settings.file_format="PNG"
    s.frame_set(0)
    bpy.ops.wm.save_as_mainfile(filepath=str(out/"scene.blend"))
    renders=[]
    for i,(shot,camera) in enumerate(cameras):
        s.frame_set((shot["start"]+shot["end"])//2)
        s.camera=camera
        path=out/("shot-%02d.png"% (i+1))
        s.render.filepath=str(path)
        bpy.ops.render.render(write_still=True)
        if not path.is_file():raise RuntimeError("Missing still")
        renders.append(path.name)
    animation=[]
    if animation_frames:
        if imported_actions<1 or p["shots"][0]["end"]-p["shots"][0]["start"]+1<animation_frames:
            raise ValueError("Animation qualification requires imported action and sufficient shot duration")
        s.camera=cameras[0][1]
        start=p["shots"][0]["start"]
        for i in range(animation_frames):
            s.frame_set(start+i)
            path=out/("frame-%03d.png"%i)
            s.render.filepath=str(path)
            bpy.ops.render.render(write_still=True)
            if not path.is_file():raise RuntimeError("Missing animation frame")
            animation.append({"file":path.name,"frame":start+i,"sha256":hashlib.sha256(path.read_bytes()).hexdigest()})
    (out/"report.json").write_text(json.dumps({"inputSha256":p["assetSha256"],"blenderVersion":bpy.app.version_string,"engine":s.render.engine,"renders":renders,"importedActions":imported_actions,"animation":animation,"fps":p["fps"],"artisticQualityVerified":False,"denoising":False if p["renderer"]=="cycles" else None},indent=2))
    print(str(out))
if __name__=="__main__":
    main()
