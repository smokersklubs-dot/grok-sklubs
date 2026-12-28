"""Blender -b -P scripts/companions/transfer.py -- catalog.json output.blend"""
import bpy as b
import json, sys
from pathlib import Path
src, dest = sys.argv[sys.argv.index("--")+1:]
clips = json.loads(Path(src).read_text())["boule-violet"]["clips"]
b.ops.wm.read_factory_settings(use_empty=True)
b.ops.import_scene.gltf(filepath=str(Path("web/public/companions/plush/violet0.glb").resolve()))
scene = b.context.scene
scene.render.fps = 100
rig = next(o for o in scene.objects if o.type=="ARMATURE")
body = rig.pose.bones["body"]
keys = {k:[d.key_blocks[k] for d in b.data.shape_keys if k in d.key_blocks]
        for k in ("blinkL","blinkR","jawOpen")}
assert all(keys.values())
start = 1
for mood, versions in clips.items():
    clip = versions["256"]
    scene.timeline_markers.new(mood,frame=start)
    frames = clip["frames"]
    x,y = frames[0]["pose"]["center"]
    w,h = frames[0]["pose"]["size"]
    for f in frames+[dict(ms=clip["total"],pose=frames[0]["pose"])]:
        t = start+f["ms"]/10
        p = f["pose"]
        body.location = ((p["center"][0]-x)/105,(y-p["center"][1])/105,0)
        a,c = p["size"]
        body.scale = (a/w,c/h,1)
        for prop in ("location","scale"):
            body.keyframe_insert(data_path=prop,frame=t,group=mood)
        # Rough dark-region estimates calibrated to the violet portrait only.
        for name,blocks in keys.items():
            value = (p[name]-95)/350 if name=="jawOpen" else (600-p[name])/500
            for block in blocks:
                block.value = max(0,min(1,value))
                block.keyframe_insert(data_path="value",frame=t,group=mood)
    start += round(clip["total"]/10)+1
scene.frame_end = start-1
scene.frame_set(scene.timeline_markers["talk"].frame)
print("VALIDATION",len(scene.timeline_markers),len(b.data.actions),body.bone.vector[:],{k:len(v) for k,v in keys.items()})
b.ops.wm.save_as_mainfile(filepath=str(Path(dest).resolve()))
