"""Generate an original organic 3D master and editable shape keys. Run in Blender 4.x+."""
import bpy
import math
from pathlib import Path
from mathutils import Vector

OUT = Path(__file__).resolve().parents[1] / "public" / "generated"
OUT.mkdir(parents=True, exist_ok=True)
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)

def material(name, color, roughness, metallic=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes.get("Principled BSDF")
    p.inputs["Base Color"].default_value = (*color, 1)
    p.inputs["Roughness"].default_value = roughness
    p.inputs["Metallic"].default_value = metallic
    return m

body_material = material("SKLUBOT Soft Silicone", (0.76, 0.74, 0.86), 0.43)
eye_material = material("Obsidian Eyes", (0.008, 0.009, 0.012), 0.18)
bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=40, radius=1)
body = bpy.context.object
body.name = "NOVA_Body"
for vertex in body.data.vertices:
    x,y,z = vertex.co
    a = math.atan2(z,x)
    radial = 1 + .085 * math.cos(6*a) * (1-y*y)**2 + .028 * math.sin(3*z+4*x)
    vertex.co = (x*radial, y*radial*.82, z*radial)
body.data.materials.append(body_material)
for poly in body.data.polygons:
    poly.use_smooth = True
basis = body.shape_key_add(name="Basis")
for name, sy in [("Squash", .76),("Stretch", 1.26),("Breathe", 1.035)]:
    key = body.shape_key_add(name=name)
    for i, v in enumerate(basis.data):
        x,y,z = v.co
        key.data[i].co = (x/math.sqrt(sy), y/math.sqrt(sy), z*sy)
    key.slider_min = 0
    key.slider_max = 1
wave = body.shape_key_add(name="Wave")
for i,v in enumerate(basis.data):
    wave.data[i].co = v.co * (1+.045*math.sin(4*v.co.x+3*v.co.z))

for side in [-1,1]:
    direction = Vector((side*.31,-1,.09)).normalized()
    x,y,z=direction
    radial=1+.085*math.cos(6*math.atan2(z,x))*(1-y*y)**2+.028*math.sin(3*z+4*x)
    anchor = Vector((x*radial,y*radial*.82,z*radial))+direction*.045
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=24, radius=1, location=anchor)
    eye = bpy.context.object
    eye.name = "Eye_L" if side < 0 else "Eye_R"
    eye.scale = (.115,.075,.19)
    eye.rotation_mode = "QUATERNION"
    eye.rotation_quaternion = Vector((0,-1,0)).rotation_difference(direction)
    eye.parent = body
    eye.data.materials.append(eye_material)
    for poly in eye.data.polygons:
        poly.use_smooth = True

bpy.ops.object.select_all(action="SELECT")
bpy.ops.wm.save_as_mainfile(filepath=str(OUT / "nova-master.blend"))
bpy.ops.export_scene.gltf(filepath=str(OUT / "nova-master.glb"), export_format="GLB", export_morph=True)
print("Generated editable Blender and GLB files in", OUT)
