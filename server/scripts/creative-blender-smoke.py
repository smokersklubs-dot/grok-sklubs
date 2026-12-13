"""Run manually on a dedicated offline Blender worker, with a generated synthetic GLB only.
Example: blender --background --factory-startup --disable-autoexec --python-exit-code 1
 --python server/scripts/creative-blender-smoke.py -- synthetic.glb EXPECTED_SHA256
No arbitrary scripts, external resources, input .blend files or overwrite of existing outputs.
"""
import hashlib
import json
import math
import pathlib
import struct
import sys
import tempfile

def verify_glb(data):
    if len(data) < 28 or len(data) > 2_000_000:
        raise ValueError("Invalid GLB size")
    magic, version, length, json_len, json_type = struct.unpack_from("<5I", data)
    if (magic, version, length, json_type) != (0x46546C67, 2, len(data), 0x4E4F534A) or json_len % 4:
        raise ValueError("Invalid GLB header")
    offset = 20 + json_len
    if offset + 8 > len(data):
        raise ValueError("Invalid JSON chunk")
    bin_len, bin_type = struct.unpack_from("<2I", data, offset)
    if bin_type != 0x004E4942 or offset + 8 + bin_len != len(data):
        raise ValueError("Invalid binary chunk")
    doc = json.loads(data[20:offset])
    allowed = {"asset", "scene", "scenes", "nodes", "meshes", "materials", "accessors", "bufferViews", "buffers", "animations", "extras"}
    if not isinstance(doc, dict) or set(doc) - allowed or doc.get("asset") != {"version": "2.0", "generator": "SKLUBOT procedural scene"}:
        raise ValueError("Only generated procedural GLB supported")
    if doc.get("buffers") != [{"byteLength": bin_len}] or not 1 <= len(doc.get("nodes", [])) <= 40:
        raise ValueError("Invalid buffer or object count")
    def check(value):
        if isinstance(value, dict):
            if set(value) & {"uri", "extensions", "extensionsRequired", "extensionsUsed", "images", "textures", "sparse"}:
                raise ValueError("External or unsupported resource")
            for child in value.values():
                check(child)
        elif isinstance(value, list):
            for child in value:
                check(child)
    check(doc)
    return doc

def main():
    import bpy
    from mathutils import Vector
    args = sys.argv[sys.argv.index("--") + 1:]
    if len(args) != 2:
        raise ValueError("Provide generated GLB and expected SHA-256")
    src = pathlib.Path(args[0])
    if src.suffix.lower() != ".glb" or src.stat().st_size > 2_000_000:
        raise ValueError("Invalid source")
    data = src.read_bytes()
    digest = hashlib.sha256(data).hexdigest()
    if digest != args[1]:
        raise ValueError("Source digest mismatch")
    doc = verify_glb(data)
    out = pathlib.Path(tempfile.mkdtemp(prefix="sklubot-blender-smoke-"))
    verified_input = out / "input.glb"
    verified_input.write_bytes(data)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = 24
    status = bpy.ops.import_scene.gltf(filepath=str(verified_input))
    if "FINISHED" not in status:
        raise RuntimeError("GLB import failed")
    objects = [o for o in scene.objects if o.type == "MESH"]
    if len(objects) != len(doc["nodes"]):
        raise RuntimeError("Unexpected mesh count")
    scene.frame_set(1)
    bpy.context.view_layer.update()
    corners = [o.matrix_world @ Vector(v) for o in objects for v in o.bound_box]
    low = Vector(tuple(min(v[i] for v in corners) for i in range(3)))
    high = Vector(tuple(max(v[i] for v in corners) for i in range(3)))
    center = (low + high) / 2
    extent = max((high - low).length, 0.1)
    def aim(obj, point):
        obj.rotation_euler = (point - obj.location).to_track_quat("-Z", "Y").to_euler()
    camera_data = bpy.data.cameras.new("Studio camera")
    camera = bpy.data.objects.new("Studio camera", camera_data)
    scene.collection.objects.link(camera)
    camera.location = center + Vector((1.3, -1.6, 1.1)) * extent
    aim(camera, center)
    camera_data.type = "ORTHO"
    camera_data.ortho_scale = extent * 1.25
    camera_data.clip_end = max(100, extent * 10)
    scene.camera = camera
    for name, direction, power, size in [
        ("Key", (-1.0, -1.0, 2.0), 900, 1.0),
        ("Fill", (1.0, -0.5, 0.8), 400, 1.2),
        ("Rim", (0.5, 1.2, 1.5), 650, 0.8),
    ]:
        light = bpy.data.lights.new(name, "AREA")
        light.energy = power * extent ** 2 / 4
        light.shape = "DISK"
        light.size = extent * size
        obj = bpy.data.objects.new(name, light)
        scene.collection.objects.link(obj)
        obj.location = center + Vector(direction) * extent
        aim(obj, center)
    scene.world = bpy.data.worlds.new("Neutral studio")
    scene.world.use_nodes = True
    scene.world.node_tree.nodes.get("Background").inputs[0].default_value = (0.12, 0.12, 0.12, 1)
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 32
    scene.render.resolution_x = 1024
    scene.render.resolution_y = 768
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = str(out / "preview.png")
    bpy.ops.wm.save_as_mainfile(filepath=str(out / "scene.blend"))
    bpy.ops.render.render(write_still=True)
    report = {"inputSha256": digest, "meshCount": len(objects), "blenderVersion": bpy.app.version_string,
              "rendered": (out / "preview.png").is_file(), "blendSaved": (out / "scene.blend").is_file(),
              "artisticQualityVerified": False, "note": "Synthetic technical qualification only"}
    (out / "report.json").write_text(json.dumps(report, indent=2))
    print(json.dumps({"directory": str(out), **report}))

if __name__ == "__main__":
    main()
