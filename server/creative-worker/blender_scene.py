"""Fixed Blender CPU scene generator; no uploaded code or project opened."""
import json
import math
import pathlib
import sys
import bpy
from mathutils import Vector

plan, output = map(pathlib.Path, sys.argv[sys.argv.index("--") + 1:])
p = json.loads(plan.read_text())
bpy.ops.wm.read_factory_settings(use_empty=True)
s = bpy.context.scene
s.render.engine = "CYCLES"
s.cycles.device = "CPU"
s.cycles.samples = 8
# Ubuntu's Blender build may lack OpenImageDenoise. Keep CPU rendering independent of it.
s.cycles.use_denoising = False
s.render.threads_mode = "FIXED"
s.render.threads = 1
s.render.resolution_x = s.render.resolution_y = p["size"]
s.render.resolution_percentage = 100
s.render.image_settings.file_format = "PNG"
s.render.fps = 24
s.frame_start = 1
s.frame_end = p["frames"]
if p["shape"] == "sphere":
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12)
elif p["shape"] == "torus":
    bpy.ops.mesh.primitive_torus_add(major_segments=24, minor_segments=12)
else:
    bpy.ops.mesh.primitive_cube_add(size=1.6)
obj = bpy.context.object
obj.name = "SKLUBOT object"
mat = bpy.data.materials.new("Requested color")
rgb = tuple(int(p["color"][i:i+2],16)/255 for i in (1,3,5))
mat.diffuse_color = (*rgb,1)
obj.data.materials.append(mat)
if p["operation"] == "blender-animation":
    for frame, angle in ((1,0),(p["frames"],math.pi*2)):
        obj.rotation_euler.z = angle
        obj.keyframe_insert(data_path="rotation_euler",frame=frame)
if p["operation"] == "blender-cloth":
    obj.modifiers.new("Collision", "COLLISION")
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=20,y_subdivisions=20,size=3,location=(0,0,1.8))
    cloth=bpy.context.object
    cloth.name="Cloth"
    cloth.modifiers.new("Cloth","CLOTH")
    for frame in range(1,p["frames"]+1):
        s.frame_set(frame)
    # Export an evaluated snapshot; preserve the editable cloth modifier in the .blend.
    bpy.context.view_layer.update()
if p["operation"] == "blender-animation":
    s.frame_set(max(1,p["frames"]//2))
bpy.ops.object.camera_add(location=(4,-6,4))
cam=bpy.context.object
cam.rotation_euler=(-cam.location).to_track_quat("-Z","Y").to_euler()
s.camera=cam
bpy.ops.object.light_add(type="AREA",location=(2,-3,5))
light=bpy.context.object
light.data.energy=600
light.data.shape="DISK"
light.data.size=4
light.rotation_euler=(-light.location).to_track_quat("-Z","Y").to_euler()
s.world=bpy.data.worlds.new("Studio")
s.world.color=(0.2,0.2,0.2)
bpy.ops.wm.save_as_mainfile(filepath=str(output/"scene.blend"))
fmt=p["format"]
target=str(output/("model."+fmt))
bpy.ops.object.select_all(action="DESELECT")
for mesh in s.objects:
    if mesh.type=="MESH":
        mesh.select_set(True)
if fmt in ("glb","gltf"):
    bpy.ops.export_scene.gltf(filepath=target,export_format="GLB" if fmt=="glb" else "GLTF_SEPARATE",use_selection=True,export_apply=True)
elif fmt=="fbx":
    bpy.ops.export_scene.fbx(filepath=target,use_selection=True)
else:
    bpy.ops.wm.obj_export(filepath=target,export_selected_objects=True)
if p["operation"]!="blender-model":
    s.render.filepath=str(output/"preview.png")
    bpy.ops.render.render(write_still=True)
