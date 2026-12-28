import bpy as b, math, random, json, os
from mathutils import Vector
out=os.path.abspath('web/public/companions/plush')
os.makedirs(out,exist_ok=True)
for lod,n in enumerate([32,16]):
 b.ops.wm.read_factory_settings(use_empty=True)
 random.seed(33)
 def mat(name,color,r):
  m=b.data.materials.new(name);m.use_nodes=True
  p=m.node_tree.nodes.get('Principled BSDF')
  p.inputs['Base Color'].default_value=(*color,1);p.inputs['Roughness'].default_value=r
  return m
 violet=mat('Velour',(.33,.077,.69),.93)
 ink=mat('Onyx',(.009,.004,.018),.18)
 white=mat('Pearl',(1,1,1),.29)
 b.ops.object.armature_add()
 rig=b.context.object
 b.ops.object.mode_set(mode='EDIT')
 root=rig.data.edit_bones[0];root.name='body'
 for name,x,z in [('armL',-.83,.1),('armR',.83,0),('footL',-.45,-.84),('footR',.45,-.84)]:
  bone=rig.data.edit_bones.new(name);bone.head=(x,0,z);bone.tail=(x,0,z+.3);bone.parent=root
 b.ops.object.mode_set(mode='OBJECT')
 def ball(name,pos,s,m,bone='body',k=None):
  k=k or n
  b.ops.mesh.primitive_uv_sphere_add(segments=k,ring_count=k//2,location=pos)
  o=b.context.object;o.name=name;o.data.materials.append(m)
  for v in o.data.vertices:
   for i in range(3):v.co[i]*=s[i]
  for p in o.data.polygons:p.use_smooth=True
  g=o.vertex_groups.new(name=bone);g.add(list(range(len(o.data.vertices))),1,'REPLACE')
  o.parent=rig;o.modifiers.new('Skin','ARMATURE').object=rig
  return o
 body=ball('Boule',(0,0,0),(.96,.82,1.04),violet,k=n*2)
 for v in body.data.vertices:
  v.co.x*=1-.09*v.co.z
  v.co*=random.uniform(.991,1.009)
 # tapered tufts following silhouette
 verts=[];faces=[]
 for i in range([6500,1100][lod]):
  a=random.random()*6.283;z=random.uniform(-1,1);r=math.sqrt(1-z*z)
  p=Vector((.96*r*math.cos(a)*(1-.09*z),.82*r*math.sin(a),1.04*z))
  d=Vector((-.012*math.sin(a),.012*math.cos(a),0))
  j=len(verts);verts.extend([p*.988-d,p*.988+d,p*random.uniform(1.02,1.062)+Vector((.014,0,-.015))]);faces.append((j,j+1,j+2))
 mesh=b.data.meshes.new('Pile');mesh.from_pydata(verts,[],faces)
 o=b.data.objects.new('Pile',mesh);b.context.collection.objects.link(o);mesh.materials.append(violet);o.parent=rig
 for x,side in [(-1,'L'),(1,'R')]:
  arm=ball('Paw'+side,(x*1,0,.24 if x<0 else -.12),(.153,.19,.32),violet,'arm'+side);arm.rotation_euler.y=-.58
  ball('Toe'+side,(x*.45,-.12,-.936),(.27,.34,.134),violet,'foot'+side)
  for name,y,t,h,m in [('rim',-.777,.211,0,white),('eye',-.836,.184,0,ink),('spark',-.929,.049,.063,white),('dot',-.932,.022,-.042,white)]:
   o=ball(name+side,(x*.333+(-.053 if name=='spark' else .057 if name=='dot' else 0),y,.205+h),(t,t*.56,t),m,k=n if not h else 12)
   o.shape_key_add(name='Basis')
   for key in ['blink'+side,'squint','lookLeft','lookRight','lookUp','lookDown']:
    sh=o.shape_key_add(name=key)
    for v in sh.data:
     if key.startswith('blink') or key=='squint':v.co.z-=(v.co.z+h)*(.97 if key!='squint' else .23)
     elif name!='rim':
      v.co.x+=.028*((key=='lookRight')-(key=='lookLeft'));v.co.z+=.028*((key=='lookUp')-(key=='lookDown'))
 mouth=ball('Mouth',(0,-.874,-.045),(.166,.026,.022),ink)
 for v in mouth.data.vertices:v.co.z+=.068*(v.co.x/.166)**2
 mouth.shape_key_add(name='Basis')
 shapes=dict(rest=(1,.022),closed_m=(.83,.015),tight_u=(.34,.046),small_o=(.52,.083),mid_smile=(1,.06),open_smile=(1.12,.106),wide_ah=(.91,.145),jawOpen=(1,.135),mouthClose=(1,.009),mouthFunnel=(.61,.096),mouthPucker=(.39,.039),smile=(1.21,.033))
 for name,(w,h) in shapes.items():
  sh=mouth.shape_key_add(name=name)
  for v in sh.data:
   u=v.co.x/.166;v.co.x*=w;v.co.z=(v.co.z-.068*u*u)*h/.022+.068*u*u*w-(h-.022)*.65
 b.ops.export_scene.gltf(filepath=out+'/violet%d.glb'%lod,export_animations=False,export_morph=True,export_morph_normal=False)
 json.dump(dict(version=1,id='boule-violet',lod=['violet0.glb','violet1.glb'],bones=[x.name for x in rig.data.bones],mouth=list(shapes),eyes=['blinkL','blinkR','squint','lookLeft','lookRight','lookUp','lookDown']),open(out+'/rig.json','w'),indent=2)
