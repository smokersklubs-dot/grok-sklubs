"""Build and render a Boule 01 art master with native Cycles hair curves.

blender -b --factory-startup --python-exit-code 1 --python \
  tools/character-lab/blender/build_boule_master.py -- \
  --output-dir /absolute/output --preview

This is an editable static art master, not a received production rig. The optional
GLB deliberately contains only the core meshes/face; native Cycles hair is NOT
portable to glTF. No image, texture, account or network resource is downloaded.
"""
import argparse
import hashlib
import json
import math
import random
import sys
import time
from array import array
from pathlib import Path

import bpy
from mathutils import Vector
from mathutils.kdtree import KDTree


def rgba(value):
    values = [int(value[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4 for v in values) + (1,)


def principal(name, color, roughness=.8):
    material = bpy.data.materials.new(name)
    material.diffuse_color = rgba(color)
    material.use_nodes = True
    bsdf = material.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = rgba(color)
    bsdf.inputs['Roughness'].default_value = roughness
    return material, bsdf


def hair_material(color):
    material = bpy.data.materials.new('Boule — fibres peignées (Cycles)')
    material.use_nodes = True
    nodes, links = material.node_tree.nodes, material.node_tree.links
    nodes.clear()
    output = nodes.new('ShaderNodeOutputMaterial')
    hair = nodes.new('ShaderNodeBsdfHairPrincipled')
    hair.model = 'CHIANG'
    hair.parametrization = 'COLOR'
    values = {'Color': rgba(color), 'Roughness': .65, 'Radial Roughness': .65,
              'Random Roughness': .09, 'Coat': 0, 'IOR': 1.25}
    for socket in hair.inputs:
        if socket.name in values:
            socket.default_value = values[socket.name]
    links.new(hair.outputs[0], output.inputs['Surface'])
    return material


def uv_sphere(name, location, scale, material, parent=None, rotation=(0, 0, 0)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=72, ring_count=48)
    obj = bpy.context.object
    obj.name = name
    obj.location, obj.scale, obj.rotation_euler = location, scale, rotation
    obj.data.materials.append(material)
    for polygon in obj.data.polygons:
        polygon.use_smooth = True
    if parent:
        obj.parent = parent
    return obj


def groom(mesh, count, radii, material, seed, length=.10, face=False):
    """Native hair curves: deterministic roots, surface comb, shared tuft guides."""
    rng = random.Random(seed)
    rx, ry, rz = radii
    guides = []
    guide_count = max(80, count // 65)
    tree = KDTree(guide_count)
    golden_angle = math.pi * (3 - math.sqrt(5))

    def frame(direction):
        p = Vector((direction.x * rx, direction.y * ry, direction.z * rz))
        n = Vector((direction.x / rx, direction.y / ry, direction.z / rz)).normalized()
        # A gentle central crown and downward flow over cheeks and lower body.
        comb = Vector((direction.x * .12 + .18 * math.sin(p.x * 17 + p.z * 11), 0, -1))
        if face and p.y < -.18:
            for side in (-1, 1):
                delta = Vector((p.x - side * .255, 0, p.z - .29))
                weight = math.exp(-((delta.x / .22) ** 2 + (delta.z / .20) ** 2))
                comb += delta * (weight * 2.0)
        tangent = comb - n * comb.dot(n)
        if tangent.length < .01:
            tangent = Vector((1, 0, 0)) - n * n.x
        return p, n, tangent.normalized()

    for i in range(guide_count):
        z = 1 - 2 * (i + .5) / guide_count
        angle, radius = i * golden_angle, math.sqrt(1 - z * z)
        d = Vector((math.cos(angle) * radius, math.sin(angle) * radius, z))
        p, n, tangent = frame(d)
        guides.append((p, n, tangent))
        tree.insert(p, i)
    tree.balance()
    positions, widths = array('f'), array('f')
    segments, actual = 8, 0
    for _ in range(count):
        z, angle = rng.uniform(-1, 1), rng.uniform(0, 2 * math.pi)
        radius = math.sqrt(1 - z * z)
        d = Vector((math.cos(angle) * radius, math.sin(angle) * radius, z))
        p, n, tangent = frame(d)
        trim = 1.0
        if face and p.y < -.25:
            eye_distance = min(((p.x - side * .255) / .155) ** 2 + ((p.z - .29) / .165) ** 2 for side in (-1, 1))
            smile_distance = (p.x / .175) ** 2 + ((p.z - .105) / .065) ** 2
            if eye_distance < .91 or smile_distance < .70:
                continue
            trim = min(1, max(.15, (min(eye_distance, smile_distance) - .85) * 2.3))
        local_length = length * rng.uniform(.72, 1.25) * trim
        end = p + n * (local_length * .48) + tangent * (local_length * .94)
        # Blend neighbouring guides continuously to avoid visible cell seams.
        guide_end, guide_weight = Vector((0, 0, 0)), 0.0
        for _, guide_index, distance in tree.find_n(p, 3):
            gp, gn, gt = guides[guide_index]
            weight = 1.0 / (distance + .006) ** 4
            guide_end += (gp + gn * (local_length * .48) + gt * (local_length * .94)) * weight
            guide_weight += weight
        end = end.lerp(guide_end / guide_weight, .35)
        across = n.cross(tangent).normalized()
        phase = rng.uniform(0, math.tau)
        root_width = rng.uniform(.00105, .00165)
        for j in range(segments):
            t = j / (segments - 1)
            q = p.lerp(end, t) + n * (math.sin(math.pi * t) * local_length * .10)
            q += across * (math.sin(t * math.pi * 2.2 + phase) * local_length * .06 * t)
            positions.extend(q)
            widths.append(root_width * ((1 - t) ** .75) + .000035)
        actual += 1
    curves = bpy.data.hair_curves.new(mesh.name + ' — groom')
    curves.add_curves([segments] * actual)
    curves.attributes['position'].data.foreach_set('vector', positions)
    curves.attributes.new('radius', 'FLOAT', 'POINT').data.foreach_set('value', widths)
    curves.materials.append(material)
    obj = bpy.data.objects.new(mesh.name + ' — fibres', curves)
    bpy.context.collection.objects.link(obj)
    obj.parent = mesh
    # Geometry is already in world-sized local units; cancel the scaled core mesh.
    obj.scale = tuple(1 / r for r in radii)
    obj['strand_count'] = actual
    obj['representation'] = 'Native Blender hair curves; excluded from core GLB'
    return obj, actual


def look_at(obj, target):
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat('-Z', 'Y').to_euler()


def build(args):
    output_dir = args.output_dir.resolve()
    output_dir.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    skin, skin_shader = principal('Boule — sous-poil violet', '#A663C7', .92)
    skin_shader.inputs['Sheen Weight'].default_value = .4
    fibres = hair_material('#A45BC8')
    black, black_shader = principal('Yeux noirs polis', '#08050D', .13)
    black_shader.inputs['Coat Weight'].default_value = .8
    black_shader.inputs['Coat Roughness'].default_value = .08
    white, _ = principal('Fin anneau ivoire lavande', '#BBA4D0', .28)
    mouth_mat, _ = principal('Sourire', '#150B1E', .65)
    root = bpy.data.objects.new('Boule 01 — maître artistique statique', None)
    bpy.context.collection.objects.link(root)
    cores, strand_total = [], 0
    parts = [
        ('Corps', (0, 0, 1.01), (.80, .61, .87), (0, 0, 0), 90000, .135, True),
        ('Pied gauche', (-.29, -.015, .115), (.18, .18, .11), (0, 0, 0), 5500, .022, False),
        ('Pied droit', (.29, -.015, .115), (.18, .18, .11), (0, 0, 0), 5500, .022, False),
        ('Main levée', (-.87, -.005, 1.00), (.16, .19, .29), (0, -.49, 0), 9500, .063, False),
        ('Bras droit', (.78, .005, .73), (.16, .20, .29), (0, -.17, 0), 9500, .063, False),
    ]
    for index, (name, loc, scale, rotation, count, length, face) in enumerate(parts):
        core = uv_sphere(name, loc, scale, skin, root, rotation)
        cores.append(core)
        _, n = groom(core, count, scale, fibres, 721 + index, length, face)
        strand_total += n
    for side in (-1, 1):
        socket = bpy.data.objects.new('Oeil gauche' if side < 0 else 'Oeil droit', None)
        bpy.context.collection.objects.link(socket)
        socket.parent = root
        socket.location = (side * .255, -.552, 1.30)
        normal = Vector((side * .255 / .80 ** 2, -.552 / .61 ** 2, .29 / .87 ** 2)).normalized()
        socket.rotation_euler = Vector((0, -1, 0)).rotation_difference(normal).to_euler()
        cores.append(uv_sphere('Anneau', (0, 0, 0), (.137, .061, .147), white, socket))
        cores.append(uv_sphere('Pupille', (0, -.046, .003), (.116, .052, .129), black, socket))
    curve = bpy.data.curves.new('Sourire courbe', 'CURVE')
    curve.dimensions, curve.resolution_u = '3D', 24
    curve.bevel_depth, curve.bevel_resolution = .013, 5
    spline = curve.splines.new('BEZIER')
    spline.bezier_points.add(2)
    # Keep the sewn smile in front of the groom, not buried in the undercoat.
    for point, co in zip(spline.bezier_points, [(-.115, -.710, 1.125), (0, -.722, 1.073), (.115, -.710, 1.125)]):
        point.co = co
        point.handle_left_type = point.handle_right_type = 'AUTO'
    smile = bpy.data.objects.new('Petit sourire', curve)
    bpy.context.collection.objects.link(smile)
    smile.parent = root
    curve.materials.append(mouth_mat)
    bpy.context.view_layer.objects.active = smile
    smile.select_set(True)
    bpy.ops.object.convert(target='MESH')
    smile.select_set(False)
    cores.append(smile)
    for name, pos in {'head': (0, 0, 2.02), 'face': (0, -.74, 1.18), 'left': (-1.10, 0, 1.0), 'right': (1.01, 0, .8), 'back': (0, .75, 1.1)}.items():
        anchor = bpy.data.objects.new('anchor_' + name, None)
        bpy.context.collection.objects.link(anchor)
        anchor.location, anchor.parent = pos, root
        anchor.empty_display_size = .08
    reference = None
    if args.reference_image:
        reference_path = args.reference_image.resolve(strict=True)
        reference_image = bpy.data.images.load(str(reference_path), check_existing=True)
        reference_image.pack()
        reference_image.use_fake_user = True
        reference_object = bpy.data.objects.new('Référence catalogue — Boule en haut à gauche', None)
        bpy.context.collection.objects.link(reference_object)
        reference_object.empty_display_type = 'IMAGE'
        reference_object.data = reference_image
        reference_object.empty_display_size = 3.2
        reference_object.location = (3.15, .3, 1.05)
        reference_object.rotation_euler = (math.pi / 2, 0, 0)
        reference_object.hide_render = True
        reference_object['reference_role'] = 'Visual comparison only; not a projected model texture'
        reference = {'filename': reference_path.name,
                     'sha256': hashlib.sha256(reference_path.read_bytes()).hexdigest(),
                     'packed_in_blend': True}
    ground, _ = principal('Studio blanc chaud', '#FEFAFD', .82)
    bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 0, -.006))
    bpy.context.object.name = 'Sol studio'
    bpy.context.object.data.materials.append(ground)
    bpy.context.object.is_shadow_catcher = True
    for name, location, power, size, color in [
        ('Softbox principale', (-3, -4, 5), 800, 4, '#FFF5FB'),
        ('Remplissage', (3, -2, 3), 80, 3, '#EEEFFF'),
        ('Contour', (1, 2, 4), 250, 3, '#FFFFFF'),
    ]:
        light = bpy.data.lights.new(name, 'AREA')
        light.energy, light.shape, light.size = power, 'DISK', size
        light.specular_factor = 1 if name == 'Softbox principale' else 0
        light.color = rgba(color)[:3]
        obj = bpy.data.objects.new(name, light)
        bpy.context.collection.objects.link(obj)
        obj.location = location
        obj.visible_glossy = name == 'Softbox principale'
        look_at(obj, (0, 0, 1))
    bpy.ops.object.camera_add(location=(0, -6, 1.52))
    camera = bpy.context.object
    camera.name, camera.data.type, camera.data.ortho_scale = 'Caméra face réception', 'ORTHO', 2.6
    look_at(camera, (0, 0, 1.02))
    scene = bpy.context.scene
    scene.camera, scene.render.engine = camera, 'CYCLES'
    scene.cycles.device, scene.cycles.samples = 'CPU', args.samples
    # Some distribution builds omit OpenImageDenoise; the master must render there.
    scene.cycles.use_denoising, scene.cycles.use_adaptive_sampling = False, True
    scene.cycles.adaptive_threshold = .015
    scene.cycles.max_bounces, scene.cycles.diffuse_bounces = 6, 3
    scene.render.resolution_x = scene.render.resolution_y = args.resolution
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.render.film_transparent = True
    scene.use_nodes = True
    nodes, links = scene.node_tree.nodes, scene.node_tree.links
    nodes.clear()
    render_layer = nodes.new('CompositorNodeRLayers')
    backdrop = nodes.new('CompositorNodeAlphaOver')
    backdrop.inputs[1].default_value = (8.0, 7.8, 8.0, 1.0)
    links.new(render_layer.outputs['Image'], backdrop.inputs[2])
    links.new(backdrop.outputs[0], nodes.new('CompositorNodeComposite').inputs[0])
    scene.world.use_nodes = True
    scene.world.node_tree.nodes.get('Background').inputs[0].default_value = (1, 1, 1, 1)
    scene.world.node_tree.nodes.get('Background').inputs[1].default_value = .10
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.render.filepath = str(output_dir / 'boule-master-front.png')
    root['asset_status'] = 'Static art master: proportions and groom require visual reception'
    root['native_hair_strands'] = strand_total
    root['runtime_parity'] = False
    blend_path = output_dir / 'boule-master.blend'
    bpy.ops.wm.save_as_mainfile(filepath=str(blend_path), compress=True)
    if args.export_core:
        bpy.ops.object.select_all(action='DESELECT')
        for obj in cores:
            obj.select_set(True)
        bpy.ops.export_scene.gltf(filepath=str(output_dir / 'boule-core-no-fur.glb'), export_format='GLB', use_selection=True)
    report = {'blender': bpy.app.version_string, 'seed': 721, 'hair_strands': strand_total,
              'hair_representation': 'Native curves and Principled Hair BSDF in Cycles',
              'static_art_master': True, 'runtime_parity': False, 'core_glb_excludes_hair': True,
              'resolution': args.resolution, 'samples': args.samples, 'preview_rendered': False,
              'proportions': {'body_radii': [.80, .61, .87], 'eye_outer_radii': [.137, .061, .147],
                              'eye_black_radii': [.116, .052, .129], 'feet_radii': [.18, .18, .11]},
              'source_sha256': hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
              'reference': reference}
    report_path = output_dir / 'boule-master-report.json'
    report_path.write_text(json.dumps(report, indent=2, ensure_ascii=False) + '\n')
    if args.preview:
        start = time.perf_counter()
        bpy.ops.render.render(write_still=True)
        report['preview_rendered'] = True
        report['render_seconds'] = round(time.perf_counter() - start, 3)
    report_path.write_text(json.dumps(report, indent=2, ensure_ascii=False) + '\n')
    print(json.dumps(report, ensure_ascii=False))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output-dir', type=Path, required=True)
    parser.add_argument('--preview', action='store_true')
    parser.add_argument('--export-core', action='store_true')
    parser.add_argument('--reference-image', type=Path, help='Local catalogue reference packed into the .blend')
    parser.add_argument('--resolution', type=int, default=640)
    parser.add_argument('--samples', type=int, default=64)
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
    if not 128 <= args.resolution <= 4096 or not 1 <= args.samples <= 4096:
        parser.error('resolution must be 128–4096 and samples 1–4096')
    build(args)
