"""Headless original character factory. Static body/eyes and editable shape keys.
Run: blender -b --factory-startup --python-exit-code 1 --python blender/build_profile.py -- --profile profile.json --out output
The browser's shader/animation/accessory rigs remain separate; this is a source model export.
"""
import argparse
import json
import math
import sys
from pathlib import Path
import bpy
from mathutils import Vector

def load_profile(path):
    if path.stat().st_size > 16384:
        raise ValueError("Profile too large")
    p = json.loads(path.read_text(encoding="utf-8"))
    if p.get("schemaVersion") != 2:
        raise ValueError("Export a version 2 profile from Character Lab first")
    if p["shape"] not in ("cloud","pebble","drop","star","seed","heart","cube","ghost","nova","flame","orbit","ripple"):
        raise ValueError("Unsupported shape")
    for k, lo, hi in (("lobes",3,9),("softness",0,1),("width",.8,1.2),("height",.8,1.2),("depth",.8,1.2),("eyeSize",.7,1.3),("eyeSpacing",.75,1.25)):
        if type(p[k]) not in (int,float) or not math.isfinite(p[k]) or not lo <= p[k] <= hi:
            raise ValueError("Invalid parameter: " + k)
    if int(p["lobes"]) != p["lobes"]:
        raise ValueError("Lobes must be an integer")
    for k in ("color","eyeColor"):
        v = p[k]
        if not isinstance(v,str) or len(v)!=7 or v[0]!="#":
            raise ValueError("Invalid color")
        int(v[1:],16)
    return p

def surface(x,y,z,p):
    a=math.atan2(y,x); ring=max(0,1-z*z); s=.5+p["softness"]; r=1; sy=1
    shape=p["shape"]
    if shape=="cloud": r+=.085*s*math.cos(p["lobes"]*a)*ring**2+.028*math.sin(3*y+4*x)
    elif shape=="star": r+=.16*s*math.cos(5*a-math.pi/2)*ring**2
    elif shape=="drop": r+=.14*y+.06*y*y; sy=1.13
    elif shape=="pebble": r+=.035*math.cos(3*a)*ring
    elif shape=="seed": r+=.09*math.sin(2*a)*ring; sy=1.15
    elif shape=="heart": r+=ring**2*(.08*math.sin(a)-.11*math.cos(2*(a-math.pi/2))+.055*math.sin(3*a))
    elif shape=="cube":
        power=4+4*(1-p["softness"])
        r=.89/(abs(x)**power+abs(y)**power+abs(z)**power)**(1/power)
    elif shape=="nova": r+=ring**2*(.105*s*math.cos(3*a-.65)+.035*math.cos(5*a+.4))
    elif shape=="flame": r+=ring*(.13*y+.065*math.sin(3*a-.3)); sy=1.12
    elif shape=="orbit": r+=.07*math.cos(2*a)*ring; sy=.94
    elif shape=="ripple": r+=.115*s*math.cos(p["lobes"]*a+.85*z)*ring**2
    elif shape=="ghost": r+=max(0,-y)*.10*s*math.cos(p["lobes"]*a)*ring; sy=1.04
    taper=1-.19*max(0,y) if shape=="flame" else 1
    px=(x*r*taper+(.15*max(0,y)**2 if shape=="flame" else 0))*p["width"]
    return Vector((px,-z*r*.82*p["depth"],y*r*sy*p["height"]))

def linear_color(s):
    v=[int(s[i:i+2],16)/255 for i in (1,3,5)]
    return (*[c/12.92 if c<=.04045 else ((c+.055)/1.055)**2.4 for c in v],1)

PRESETS={"silicone":(.43,0),"velvet":(.95,0),"jelly":(.17,0),"chrome":(.18,.95),"energy":(.28,.18),"ceramic":(.2,0),"pearl":(.3,.15),"rubber":(.9,0),"frost":(.5,0),"brushed":(.55,.85),"wax":(.58,0),"lacquer":(.16,.15)}
EYES={"oval":(.115,.19,.075),"round":(.145,.145,.085),"wide":(.19,.115,.07),"small":(.085,.125,.065)}
def material(name,color,roughness,metal):
    m=bpy.data.materials.new(name);m.use_nodes=True
    node=m.node_tree.nodes.get("Principled BSDF")
    node.inputs["Base Color"].default_value=linear_color(color)
    node.inputs["Roughness"].default_value=roughness
    node.inputs["Metallic"].default_value=metal
    return m

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--profile",required=True,type=Path)
    parser.add_argument("--out",required=True,type=Path)
    args=parser.parse_args(sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else [])
    if not bpy.app.background:
        raise RuntimeError("Run in a dedicated background Blender process")
    p=load_profile(args.profile)
    rough,metal=PRESETS[p["material"]]
    eye_dimensions=EYES[p["eyeStyle"]]
    if p["accessory"]!="none":
        raise ValueError("Accessory export is not implemented. Export a body-only profile with accessory=none.")
    args.out.mkdir(parents=True,exist_ok=True)
    for name in ("character.blend","character.glb"):
        if (args.out/name).exists():
            raise FileExistsError("Choose a new output directory: "+name)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    body_mat=material("Body "+p["material"],p["color"],rough,metal)
    eye_mat=material("Eyes",p["eyeColor"],.19,0)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=64,ring_count=40,radius=1)
    body=bpy.context.object;body.name="Character_Body"
    for v in body.data.vertices:
        x,depth,height=v.co;v.co=surface(x,height,-depth,p)
    body.data.materials.append(body_mat)
    for poly in body.data.polygons: poly.use_smooth=True
    basis=body.shape_key_add(name="Basis")
    for name, sy in (("Squash",.76),("Stretch",1.26),("Breathe",1.035)):
        key=body.shape_key_add(name=name)
        for i,v in enumerate(basis.data):
            x,y,z=v.co;key.data[i].co=(x/math.sqrt(sy),y/math.sqrt(sy),z*sy)
    wave=body.shape_key_add(name="Wave")
    for i,v in enumerate(basis.data):
        wave.data[i].co=v.co*(1+.045*math.sin(4*v.co.x+3*v.co.z))
    for side in (-1,1):
        d=Vector((side*.31*p["eyeSpacing"],.09,1)).normalized()
        facing=Vector((d.x,-d.z,d.y))
        anchor=surface(d.x,d.y,d.z,p)+facing*.04*p["eyeSize"]
        bpy.ops.mesh.primitive_uv_sphere_add(segments=32,ring_count=24,radius=1,location=anchor)
        eye=bpy.context.object;eye.name="Eye_L" if side<0 else "Eye_R"
        w,h,depth=eye_dimensions;eye.scale=(w*p["eyeSize"],depth*p["eyeSize"],h*p["eyeSize"])
        eye.rotation_mode="QUATERNION";eye.rotation_quaternion=Vector((0,-1,0)).rotation_difference(facing)
        eye.parent=body;eye.data.materials.append(eye_mat)
        for poly in eye.data.polygons: poly.use_smooth=True
    body["profile_schema"]=2
    body["source_profile"]=json.dumps(p,ensure_ascii=False)
    bpy.ops.wm.save_as_mainfile(filepath=str((args.out/"character.blend").resolve()))
    bpy.ops.export_scene.gltf(filepath=str((args.out/"character.glb").resolve()),export_format="GLB",export_morph=True)
    print("Export complete: static source model; eye morph anchoring and full material parity remain to be implemented.")

if __name__=="__main__": main()
