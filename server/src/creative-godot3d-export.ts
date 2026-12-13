import {createHash} from "node:crypto";
import {parseGameProject,projectDigest} from "./creative-game-project.js";
const rules=`extends RefCounted

var rows: Array
var player: Vector2i
var remaining: Array[Vector2i] = []
var exit_cell: Vector2i
var won: bool = false

func _init(data: Array) -> void:
	rows = data
	for z in range(rows.size()):
		for x in range(rows[z].length()):
			match rows[z][x]:
				"S": player = Vector2i(x,z)
				"C": remaining.append(Vector2i(x,z))
				"E": exit_cell = Vector2i(x,z)

func step(command: String) -> void:
	if won:
		return
	var dirs := {"up": Vector2i(0,-1), "down": Vector2i(0,1), "left": Vector2i(-1,0), "right": Vector2i(1,0)}
	if not dirs.has(command):
		return
	var next: Vector2i = player + dirs[command]
	if next.y < 0 or next.y >= rows.size() or next.x < 0 or next.x >= rows[next.y].length():
		return
	if rows[next.y][next.x] == "#" or (next == exit_cell and not remaining.is_empty()):
		return
	player = next
	remaining.erase(player)
	won = player == exit_cell and remaining.is_empty()

func snapshot() -> Dictionary:
	return {"x":player.x,"z":player.y,"remaining":remaining.size(),"won":won}
`;
const main=`extends Node3D
const Rules = preload("res://rules.gd")
var rules
var player_mesh: MeshInstance3D
var label: Label
var gems: Dictionary = {}
var portal: MeshInstance3D

func cube(at: Vector3, dimensions: Vector3, color: Color, solid: bool = false) -> MeshInstance3D:
	var mesh := MeshInstance3D.new()
	var shape := BoxMesh.new()
	shape.size = dimensions
	mesh.mesh = shape
	var mat := StandardMaterial3D.new()
	mat.albedo_color = color
	mesh.material_override = mat
	add_child(mesh)
	mesh.position = at
	if solid:
		var body := StaticBody3D.new()
		mesh.add_child(body)
		var collider := CollisionShape3D.new()
		var box := BoxShape3D.new()
		box.size = dimensions
		collider.shape = box
		body.add_child(collider)
	return mesh

func _ready() -> void:
	var data = JSON.parse_string(FileAccess.get_file_as_string("res://world.json"))
	if not data is Dictionary:
		push_error("Invalid world")
		return
	rules = Rules.new(data.rows)
	var w: int = data.rows[0].length()
	var h: int = data.rows.size()
	var center := Vector3((w-1)*0.5,0,(h-1)*0.5)
	cube(center+Vector3(0,-0.15,0),Vector3(w,0.3,h),Color("#253b48"),true)
	for z in range(h):
		for x in range(w):
			if data.rows[z][x] == "#":
				cube(Vector3(x,0.75,z),Vector3(1,1.5,1),Color("#47596c"),true)
	for c in rules.remaining:
		gems[c] = cube(Vector3(c.x,0.3,c.y),Vector3(0.35,0.6,0.35),Color("#65e5ff"))
	portal = cube(Vector3(rules.exit_cell.x,0.03,rules.exit_cell.y),Vector3(0.8,0.06,0.8),Color("#ef7869"))
	player_mesh = cube(Vector3(rules.player.x,0.4,rules.player.y),Vector3(0.45,0.8,0.45),Color("#91e6a4"))
	load_registered_avatar()
	var sun := DirectionalLight3D.new()
	add_child(sun)
	sun.rotation_degrees = Vector3(-55,-35,0)
	sun.shadow_enabled = true
	var env := WorldEnvironment.new()
	var sky := Environment.new()
	sky.background_mode = Environment.BG_COLOR
	sky.background_color = Color("#152231")
	sky.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	sky.ambient_light_color = Color("#b7cde5")
	sky.ambient_light_energy = 0.6
	env.environment = sky
	add_child(env)
	var cam := Camera3D.new()
	add_child(cam)
	cam.position = center+Vector3(0,max(w,h)*1.25,max(w,h)*0.72)
	cam.look_at(center)
	cam.current = true
	var hud := CanvasLayer.new()
	add_child(hud)
	label = Label.new()
	hud.add_child(label)
	label.position = Vector2(16,16)
	label.add_theme_font_size_override("font_size",24)
	var panel := HBoxContainer.new()
	hud.add_child(panel)
	panel.set_anchors_and_offsets_preset(Control.PRESET_CENTER_BOTTOM)
	panel.offset_left = -152
	panel.offset_right = 152
	panel.offset_top = -76
	panel.offset_bottom = -12
	for command in ["left","up","down","right"]:
		var button := Button.new()
		button.text = {"left":"←","up":"↑","down":"↓","right":"→"}[command]
		button.custom_minimum_size = Vector2(70,60)
		button.focus_mode = Control.FOCUS_NONE
		button.pressed.connect(move_player.bind(command))
		panel.add_child(button)
	refresh()

func load_registered_avatar() -> void:
	if not FileAccess.file_exists("res://assets/manifest.json"):
		return
	var manifest = JSON.parse_string(FileAccess.get_file_as_string("res://assets/manifest.json"))
	if not manifest is Dictionary or not manifest.has("avatarId"):
		push_error("Invalid asset manifest")
		return
	var avatar_id: String = manifest.avatarId
	var path := "res://assets/" + avatar_id + ".glb"
	var resource := ResourceLoader.load(path) as PackedScene
	if resource == null:
		push_error("Registered avatar could not be loaded")
		return
	var holder := Node3D.new()
	player_mesh.add_child(holder)
	var model := resource.instantiate()
	holder.add_child(model)
	var meshes := holder.find_children("*","MeshInstance3D",true,false)
	if meshes.is_empty():
		holder.queue_free()
		push_error("Registered avatar has no meshes")
		return
	var bounds := AABB()
	var first := true
	for item in meshes:
		var mesh := item as MeshInstance3D
		if mesh.mesh == null:
			continue
		var b: AABB = (holder.global_transform.affine_inverse() * mesh.global_transform) * mesh.get_aabb()
		bounds = b if first else bounds.merge(b)
		first = false
	var extent := maxf(bounds.size.x,maxf(bounds.size.y,bounds.size.z))
	if first or not is_finite(extent) or extent <= 0.00001:
		holder.queue_free()
		push_error("Invalid avatar bounds")
		return
	var factor := 0.8 / extent
	holder.scale = Vector3.ONE * factor
	holder.position = -bounds.get_center() * factor
	player_mesh.mesh = null
	print("CM064_ASSET_INSTANTIATED=" + avatar_id)

func move_player(command: String) -> void:
	if rules != null:
		rules.step(command)
		refresh()

func _unhandled_key_input(event: InputEvent) -> void:
	if rules == null or not event is InputEventKey or not event.pressed or event.echo:
		return
	var commands := {KEY_UP:"up",KEY_DOWN:"down",KEY_LEFT:"left",KEY_RIGHT:"right",KEY_W:"up",KEY_Z:"up",KEY_S:"down",KEY_A:"left",KEY_Q:"left",KEY_D:"right"}
	if commands.has(event.keycode):
		move_player(commands[event.keycode])

func refresh() -> void:
	player_mesh.position = Vector3(rules.player.x,0.4,rules.player.y)
	for c in gems:
		gems[c].visible = c in rules.remaining
	portal.material_override.albedo_color = Color("#75e8a7") if rules.remaining.is_empty() else Color("#ef7869")
	label.text = "Crystal Vault 3D | Remaining: %d | %s" % [rules.remaining.size(),"Victory!" if rules.won else "Arrow keys / WASD"]
`;
const runner=`extends SceneTree
const Rules = preload("res://rules.gd")
func _initialize() -> void:
	var data = JSON.parse_string(FileAccess.get_file_as_string("res://world.json"))
	var fixture = JSON.parse_string(FileAccess.get_file_as_string("res://replay.json"))
	var rules = Rules.new(data.rows)
	var trace: Array = [rules.snapshot()]
	for command in fixture.inputs:
		rules.step(command)
		trace.append(rules.snapshot())
	print("CM064_TRACE=" + JSON.stringify(trace))
	quit(0 if rules.won else 1)
`;

type Cell={x:number;z:number};
const key=(p:Cell)=>p.x+":"+p.z;
function path(rows:string[],from:Cell,to:Cell,open:boolean):Cell[]{
 const valid=(p:Cell)=>!!rows[p.z]?.[p.x]&&rows[p.z][p.x]!=="#"&&(open||rows[p.z][p.x]!=="E");
 if(!valid(from)||!valid(to))return [];
 const q=[from],prev=new Map<string,Cell|null>([[key(from),null]]);
 for(let i=0;i<q.length;i++){const p=q[i];if(key(p)===key(to)){const result:Cell[]=[];let n:Cell|null=p;while(n){result.push(n);n=prev.get(key(n))??null;}return result.reverse();}for(const [dx,dz] of [[1,0],[0,1],[-1,0],[0,-1]]){const n={x:p.x+dx,z:p.z+dz};if(valid(n)&&!prev.has(key(n))){prev.set(key(n),p);q.push(n);}}}return [];
}
export function buildGodot3DProject(raw:unknown){
 const p=parseGameProject(raw);if(p.version!==2||p.spec.engine!=="godot")throw Error("Select version 2 Godot project");
 const rows=p.game.levels[0].map,crystals:Cell[]=[];let player:Cell={x:-1,z:-1},exit:Cell={x:-1,z:-1};
 for(let z=0;z<rows.length;z++)for(let x=0;x<rows[z].length;x++){const c=rows[z][x];if(c==="S")player={x,z};if(c==="E")exit={x,z};if(c==="C")crystals.push({x,z});}
 let remaining=[...crystals],won=false;const inputs:string[]=[],snapshot=()=>({x:player.x,z:player.z,remaining:remaining.length,won}),expected=[snapshot()];
 for(let i=0;i<=crystals.length&&!won;i++){
  const choices=(remaining.length?remaining:[exit]).map(t=>path(rows,player,t,!remaining.length)).filter(a=>a.length).sort((a,b)=>a.length-b.length),route=choices[0];
  if(!route||route.length<2)throw Error("Missing grid route");
  for(const n of route.slice(1)){const dx=n.x-player.x,dz=n.z-player.z;inputs.push(dx===1?"right":dx===-1?"left":dz===1?"down":"up");player=n;remaining=remaining.filter(c=>key(c)!==key(n));won=key(player)===key(exit)&&!remaining.length;expected.push(snapshot());}
 }
 if(!won||inputs.length>10000)throw Error("Grid replay limit");
 const files=[
 {path:"project.godot",content:'config_version=5\n[application]\nconfig/name="SKLUBOT 3D"\nrun/main_scene="res://main.tscn"\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n'},
 {path:"main.tscn",content:'[gd_scene load_steps=2 format=3]\n[ext_resource type="Script" path="res://main.gd" id="1"]\n[node name="CrystalVault" type="Node3D"]\nscript = ExtResource("1")\n'},
 {path:"main.gd",content:main},{path:"rules.gd",content:rules},{path:"replay.gd",content:runner},
 {path:"world.json",content:JSON.stringify({version:1,rows},null,2)},{path:"replay.json",content:JSON.stringify({inputs,expected},null,2)},
 {path:"game-project.json",content:JSON.stringify(p,null,2)},
 {path:"README.md",content:"Editable Godot 4 grid-based 3D project. Import project.godot. Arrow keys / WASD. Headless: godot --headless --path . --script replay.gd. Compare CM064_TRACE with replay.json expected. No engine executed by exporter; no physics parity claim.\n"}
 ];
 return {files,manifest:files.map(f=>({path:f.path,sha256:createHash("sha256").update(f.content).digest("hex"),bytes:Buffer.byteLength(f.content)})),projectDigest:projectDigest(p),engineVerified:false,rendered:false};
}
