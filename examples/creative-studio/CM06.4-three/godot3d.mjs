import {parseLevel} from './rules.mjs';
import {guideTarget} from './world.mjs';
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
export function gridReplay(rows){
 const l=parseLevel(rows);let player={...l.spawn},remaining=l.crystals.map(c=>c.id),won=false;
 const snapshot=()=>({x:player.x,z:player.z,remaining:remaining.length,won});
 const inputs=[],expected=[snapshot()];
 for(let i=0;i<=l.crystals.length&&!won;i++){
  const collected=l.crystals.filter(c=>!remaining.includes(c.id)).map(c=>c.id);
  const path=guideTarget(rows,player,collected);if(path.length<2)throw Error('Missing grid route');
  for(const p of path.slice(1)){const dx=p.x-player.x,dz=p.z-player.z;inputs.push(dx===1?'right':dx===-1?'left':dz===1?'down':'up');player={...p};remaining=remaining.filter(id=>id!==p.x+':'+p.z);won=player.x===l.exit.x&&player.z===l.exit.z&&!remaining.length;expected.push(snapshot());}
 }
 if(!won)throw Error('Grid replay failed');return {inputs,expected};
}
export function buildGodot3D(rows){
 parseLevel(rows);const replay=gridReplay(rows);
 return {files:[
 {path:'project.godot',content:'config_version=5\n[application]\nconfig/name="Crystal Vault 3D"\nrun/main_scene="res://main.tscn"\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n'},
 {path:'main.tscn',content:'[gd_scene load_steps=2 format=3]\n[ext_resource type="Script" path="res://main.gd" id="1"]\n[node name="CrystalVault" type="Node3D"]\nscript = ExtResource("1")\n'},
 {path:'main.gd',content:main},{path:'rules.gd',content:rules},{path:'replay.gd',content:runner},
 {path:'world.json',content:JSON.stringify({version:1,rows},null,2)},{path:'replay.json',content:JSON.stringify(replay,null,2)},
 {path:'README.md',content:'Godot 4 editable 3D grid game. Import project.godot. Arrow keys / WASD. Headless: godot --headless --path . --script replay.gd. Native execution and visual quality must be qualified; grid rules parity is not Rapier physics parity.\n'}],expected:replay.expected,engineVerified:false};
}
