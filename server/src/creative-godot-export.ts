import {createHash} from "node:crypto";
import {parseGameProject,projectDigest} from "./creative-game-project.js";
import {explorationDigest,recordExploration} from "./creative-game-replay.js";
export type GameSourceFile={path:string;content:string};
const rules=`extends RefCounted

var game: Dictionary
var state: Dictionary

func _init(data: Dictionary) -> void:
	game = data
	load_level(0, 0)

func load_level(level: int, completed: int) -> void:
	var tiles: String = ""
	for row in game.levels[level].map:
		tiles += str(row)
	var start: int = tiles.find("S")
	state = {"level":level, "player":start, "tiles":tiles.replace("S","."), "steps":0, "completedSteps":completed, "won":false}

func step(command: String) -> void:
	if command == "restart":
		load_level(state.level, state.completedSteps)
		return
	if command == "next":
		if state.won:
			if state.level == game.levels.size()-1:
				load_level(0,0)
			else:
				load_level(state.level+1,state.completedSteps+state.steps)
		return
	var dirs = {"up":Vector2i.UP,"down":Vector2i.DOWN,"left":Vector2i.LEFT,"right":Vector2i.RIGHT}
	if not dirs.has(command) or state.won:
		return
	var width: int = game.levels[state.level].map[0].length()
	var height: int = game.levels[state.level].map.size()
	@warning_ignore("integer_division")
	var pos := Vector2i(int(state.player) % width, int(state.player) / width)
	pos += dirs[command]
	if pos.x < 0 or pos.y < 0 or pos.x >= width or pos.y >= height:
		return
	var next: int = pos.y * width + pos.x
	var tile: String = state.tiles[next]
	if tile == "#" or (tile == "E" and "C" in state.tiles):
		return
	state.player = next
	state.steps += 1
	if tile == "C":
		state.tiles = state.tiles.substr(0,next) + "." + state.tiles.substr(next+1)
	state.won = tile == "E"
`;
const main=`extends Control

const Rules = preload("res://rules.gd")
var rules
var board: GridContainer
var label: Label
var next_button: Button
var cell_buttons: Array[Label] = []

func _ready() -> void:
	var parsed = JSON.parse_string(FileAccess.get_file_as_string("res://game.json"))
	if not parsed is Dictionary:
		push_error("Game source invalid")
		return
	rules = Rules.new(parsed)
	var layout := VBoxContainer.new()
	add_child(layout)
	layout.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	layout.add_theme_constant_override("separation", 10)
	var title := Label.new()
	title.text = rules.game.title
	title.add_theme_font_size_override("font_size",28)
	title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	layout.add_child(title)
	label = Label.new()
	label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	layout.add_child(label)
	board = GridContainer.new()
	board.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	board.size_flags_vertical = Control.SIZE_EXPAND_FILL
	layout.add_child(board)
	var controls := HBoxContainer.new()
	controls.alignment = BoxContainer.ALIGNMENT_CENTER
	layout.add_child(controls)
	for cmd in ["left","up","down","right","restart","next"]:
		var button := Button.new()
		button.text = cmd.capitalize()
		button.custom_minimum_size = Vector2(70,44)
		button.pressed.connect(apply_command.bind(cmd))
		controls.add_child(button)
		if cmd == "next":
			next_button = button
	refresh()

func apply_command(command: String) -> void:
	if rules == null:
		return
	rules.step(command)
	refresh()

func _unhandled_key_input(event: InputEvent) -> void:
	if event is InputEventKey and event.pressed and not event.echo:
		var mapping = {KEY_UP:"up",KEY_DOWN:"down",KEY_LEFT:"left",KEY_RIGHT:"right",KEY_R:"restart",KEY_ENTER:"next"}
		if mapping.has(event.keycode):
			apply_command(mapping[event.keycode])
			get_viewport().set_input_as_handled()

func refresh() -> void:
	var s: Dictionary = rules.state
	var level: Dictionary = rules.game.levels[s.level]
	var cols: int = level.map[0].length()
	var rows: int = level.map.size()
	board.columns = cols
	var size_px: float = minf(38.0, minf(640.0/cols, 480.0/rows))
	for child in board.get_children():
		board.remove_child(child)
		child.queue_free()
	for i in range(s.tiles.length()):
		var tile: String = s.tiles[i]
		var cell := Label.new()
		cell.custom_minimum_size = Vector2(size_px,size_px)
		cell.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		cell.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		cell.text = "◆" if i == s.player else ("✦" if tile == "C" else ("▣" if tile == "E" else ("■" if tile == "#" else "·")))
		cell.modulate = Color("#f4c578") if i == s.player or tile == "C" else Color("#a9bacb")
		board.add_child(cell)
	label.text = "%s | Moves %d | Crystals %d%s" % [level.title,s.steps+s.completedSteps,s.tiles.count("C")," | Complete!" if s.won else ""]
	next_button.disabled = not s.won
`;
const runner=`extends SceneTree

const Rules = preload("res://rules.gd")

func _initialize() -> void:
	var args := OS.get_cmdline_user_args()
	if args.size() != 1:
		printerr("Provide replay case JSON path")
		quit(1)
		return
	var f := FileAccess.open(args[0],FileAccess.READ)
	if f == null or f.get_length() > 200000:
		printerr("Invalid case")
		quit(1)
		return
	var c = JSON.parse_string(f.get_as_text())
	var game = JSON.parse_string(FileAccess.get_file_as_string("res://game.json"))
	if not c is Dictionary or not game is Dictionary or not c.get("inputs") is Array or c.inputs.size() > 2000:
		quit(1)
		return
	# Identity is fixed by the exported manifest, not by the candidate input.
	var manifest = JSON.parse_string(FileAccess.get_file_as_string("res://manifest.json"))
	if c.get("gameDigest") != manifest.gameDigest:
		quit(1)
		return
	var rules = Rules.new(game)
	var trace: Array = [rules.state.duplicate(true)]
	for command in c.inputs:
		if not command in ["up","down","left","right","restart","next"]:
			quit(1)
			return
		rules.step(command)
		trace.append(rules.state.duplicate(true))
	print("SKLUBOT_REPLAY:"+JSON.stringify({"gameDigest":manifest.gameDigest,"tapeUsed":0,"trace":trace}))
	quit(0)
`;
export function buildGodotProject(raw:unknown,inputs:unknown=[]){
 const p=parseGameProject(raw);if(p.version!==1||p.spec.engine!=="godot")throw Error("Select Godot as project engine");
 const reference=recordExploration(p.game,inputs),gameDigest=explorationDigest(p.game);
 const files:GameSourceFile[]=[
 {path:"project.godot",content:'config_version=5\n[application]\nconfig/name="SKLUBOT Game"\nrun/main_scene="res://main.tscn"\n[display]\nwindow/size/viewport_width=800\nwindow/size/viewport_height=640\nwindow/stretch/mode="canvas_items"\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n'},
 {path:"main.tscn",content:'[gd_scene load_steps=2 format=3]\n[ext_resource type="Script" path="res://main.gd" id="1"]\n[node name="Game" type="Control"]\nlayout_mode=3\nanchors_preset=15\nanchor_right=1.0\nanchor_bottom=1.0\nscript=ExtResource("1")\n'},
 {path:"rules.gd",content:rules},{path:"main.gd",content:main},{path:"replay.gd",content:runner},
 {path:"game.json",content:JSON.stringify(p.game,null,2)},
 {path:"game-project.json",content:JSON.stringify(p,null,2)},
 {path:"manifest.json",content:JSON.stringify({version:1,gameDigest,projectDigest:projectDigest(p),engine:"godot",engineVerified:false},null,2)},
 {path:"case.json",content:JSON.stringify({gameDigest,inputs:reference.inputs},null,2)},
 {path:"expected-reference.json",content:JSON.stringify(reference,null,2)},
 {path:"README.md",content:"# Editable Godot 4 exploration prototype\n\nImport project.godot in Godot 4, then run the main scene. Arrows, R and Enter or buttons.\n\nOperator-only test: godot --headless --path . --script res://replay.gd -- case.json\nThe SKLUBOT_REPLAY line is the independently executed Godot trace. Compare with expected-reference.json using creative_game_replay. The expected file is not proof of Godot execution.\n\nNo engine runtime included. This source is unqualified until imported, compiled and played in Godot. No assets, plugins, network or engine install required by the source.\n"}
 ];
 const manifest=files.map(f=>({path:f.path,sha256:createHash("sha256").update(f.content).digest("hex"),bytes:Buffer.byteLength(f.content)}));
 return {files,manifest,projectDigest:projectDigest(p),gameDigest,engineVerified:false,rendered:false};
}
