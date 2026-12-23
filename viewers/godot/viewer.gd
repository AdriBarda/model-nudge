class_name ModelViewer
extends Node3D
## Shows the model that Asset Review has on screen, from the same angle.
##
## Start it with the path of the view file: godot --path <this folder> -- <view file>
##
## To use it in your own project, give this script to a scene with your sky, light and ground. The scene needs a
## Camera3D called Camera. A node called Ground is moved under the model. A Label called Note shows what goes wrong.
## Override [method dress] to put your own shaders on the materials.

@onready var _camera: Camera3D = $Camera
@onready var _ground: Node3D = get_node_or_null("Ground")
@onready var _note: Label = get_node_or_null("Note")

var model: Node3D            ## The model on screen, or null.
var _file := ""              # where the app writes what it shows
var _seen := ""              # the last text of that file
var _key := ""               # model and version on screen
var _front := 0
var _gone := 0.0
var _eye := Vector3(2, 1, 2)
var _target := Vector3.ZERO


func _ready() -> void:
	var words := OS.get_cmdline_user_args()
	if words.is_empty():
		tell("Start this from Asset Review.")
	else:
		_file = words[0]


func _process(delta: float) -> void:
	if not _file:
		return
	# The app takes the file away when it closes.
	_gone = 0.0 if FileAccess.file_exists(_file) else _gone + delta
	if _gone > 0.5:
		get_tree().quit()
		return
	var text := FileAccess.get_file_as_string(_file)
	if not text or text == _seen:
		return
	var view: Variant = JSON.parse_string(text)
	if view is Dictionary:
		_seen = text
		follow(view)


## The view has the keys [code]model, id, modified, camera, target, fov[/code] and [code]front[/code].
func follow(view: Dictionary) -> void:
	var key := "%s|%s" % [view.model, view.modified]
	if key != _key:
		_key = key
		show_model(view.model)
		get_window().title = "%s · %s" % [view.id, ProjectSettings.get_setting("application/config/name")]
	_eye = _point(view.camera)
	_target = _point(view.target)
	_camera.fov = view.fov
	_aim()
	if int(view.front) != _front:
		_front = int(view.front)
		get_window().grab_focus()


func show_model(path: String) -> void:
	if model:
		model.queue_free()
	model = _read(path)
	if not model:
		tell("Godot cannot open %s while it runs." % path.get_file())
		return
	tell("")
	add_child(model)
	for mesh: MeshInstance3D in model.find_children("*", "MeshInstance3D", true, false):
		dress(mesh)
	if _ground:
		_ground.position.y = bounds().position.y


## Override this to change the materials of a mesh.
func dress(_mesh: MeshInstance3D) -> void:
	pass


## The box around the model, in metres.
func bounds() -> AABB:
	var all := AABB()
	for mesh: MeshInstance3D in model.find_children("*", "MeshInstance3D", true, false):
		var box := mesh.global_transform * mesh.get_aabb()
		all = all.merge(box) if all.has_surface() else box
	return all


func tell(what: String) -> void:
	if _note:
		_note.text = what
	if what:
		printerr(what)


func _read(path: String) -> Node3D:
	var kind := path.get_extension().to_lower()
	if kind not in ["glb", "gltf", "vrm", "fbx"]:
		return null
	var document: GLTFDocument = FBXDocument.new() if kind == "fbx" else GLTFDocument.new()
	var state: GLTFState = FBXState.new() if kind == "fbx" else GLTFState.new()
	if document.append_from_file(path, state) != OK:
		return null
	return document.generate_scene(state) as Node3D


func _point(numbers: Array) -> Vector3:
	return Vector3(numbers[0], numbers[1], numbers[2])


func _aim() -> void:
	var reach := maxf(_eye.distance_to(_target), 0.001)
	var side := (_eye - _target) / reach
	_camera.look_at_from_position(_eye, _target, Vector3.UP if absf(side.y) < 0.9999 else Vector3.BACK)
	_camera.near = reach / 200
	_camera.far = maxf(reach * 100, 4000)


# Drag and scroll to look around here. The app takes over again when its own view moves.
func _unhandled_input(event: InputEvent) -> void:
	var arm := _eye - _target
	if event is InputEventMouseMotion and event.button_mask & MOUSE_BUTTON_MASK_LEFT:
		var turn: Vector2 = event.relative * -0.006
		var pitch := clampf(asin(clampf(arm.normalized().y, -1, 1)) - turn.y, -1.5, 1.5)
		var yaw := atan2(arm.x, arm.z) + turn.x
		arm = Vector3(sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch)) * arm.length()
	elif event is InputEventMouseButton and event.pressed and event.button_index in [MOUSE_BUTTON_WHEEL_UP, MOUSE_BUTTON_WHEEL_DOWN]:
		arm *= 0.9 if event.button_index == MOUSE_BUTTON_WHEEL_UP else 1.0 / 0.9
	else:
		return
	_eye = _target + arm
	_aim()
