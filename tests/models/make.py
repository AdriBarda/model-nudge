"""Builds the same small crate in every format the app reads. CC0.

    blender -b --factory-startup --python tests/models/make.py

It is 1 m wide, 2 m tall and 0.5 m deep, with a red front (+Z once Y is up) and a blue top, so that a wrong size,
axis or texture shows. Only the plain formats come without its picture.
"""
import shutil
from pathlib import Path

import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
bpy.ops.wm.read_factory_settings(use_empty=True)
for old in HERE.glob('*'):
    if old.is_dir():
        shutil.rmtree(old)

# Four squares: red, blue, white, grey
size, tones = 32, [(.8, .05, .04, 1), (.05, .1, .8, 1), (.9, .9, .9, 1), (.3, .3, .3, 1)]
picture = bpy.data.images.new('crate_color', size, size)
picture.pixels = [c for y in range(size) for x in range(size) for c in tones[(y*2//size)*2+x*2//size]]
source = HERE/'make'
source.mkdir()
picture.filepath_raw, picture.file_format = str(source/'crate_color.png'), 'PNG'
picture.save()

bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 1))
crate = bpy.context.object
crate.name = 'crate'
crate.scale = (1, .5, 2)
bpy.ops.object.transform_apply(location=False)
uv = crate.data.uv_layers.active.data
for face in crate.data.polygons:
    square = 0 if face.normal.dot(Vector((0, -1, 0))) > .5 else 1 if face.normal.z > .5 else 2 if abs(face.normal.x) > .5 else 3
    for i, corner in enumerate(face.loop_indices):
        uv[corner].uv = (square % 2*.5+(.1, .4, .4, .1)[i], square//2*.5+(.1, .1, .4, .4)[i])
material = bpy.data.materials.new('paint')
material.use_nodes = True
nodes, links = material.node_tree.nodes, material.node_tree.links
shader, image = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED'), nodes.new('ShaderNodeTexImage')
image.image = picture
shader.inputs['Roughness'].default_value = .6
links.new(image.outputs['Color'], shader.inputs['Base Color'])
crate.data.materials.append(material)


def place(kind, name):
    folder = HERE/kind
    folder.mkdir(exist_ok=True)
    return str(folder/name)


bpy.ops.export_scene.gltf(filepath=place('gltf', 'crate.gltf'), export_format='GLTF_SEPARATE')
bpy.ops.export_scene.gltf(filepath=place('vrm', 'crate.glb'), export_format='GLB')
(HERE/'vrm/crate.glb').rename(HERE/'vrm/crate.vrm')
# The picture of the FBX is where a texture often is: in a folder next to that of the models.
(HERE/'fbx').mkdir()
bpy.ops.export_scene.fbx(filepath=place('fbx/models', 'crate.fbx'), path_mode='STRIP')
# Blender still writes the folder of this computer in it. Another of the same length goes in its place.
fbx, folder = HERE/'fbx/models/crate.fbx', str(HERE).encode()
fbx.write_bytes(fbx.read_bytes().replace(folder, b'C:\\models'.ljust(len(folder), b'_')[:len(folder)]))
(HERE/'fbx/Textures').mkdir()
shutil.copy(source/'crate_color.png', HERE/'fbx/Textures/crate_color.png')
bpy.ops.wm.obj_export(filepath=place('obj', 'crate.obj'), path_mode='COPY')
bpy.ops.wm.ply_export(filepath=place('ply', 'crate.ply'), ascii_format=True)
bpy.ops.wm.stl_export(filepath=place('stl', 'crate.stl'))
bpy.ops.wm.usd_export(filepath=place('usdz', 'crate.usdz'))

# Blender no longer writes this one. Inches and Z up, to see that both are read.
inch, mesh = .0254, crate.data
mesh.calc_loop_triangles()
numbers = lambda rows: ' '.join(f'{n:.6g}' for row in rows for n in row)
corners = [c for t in mesh.loop_triangles for c in t.loops]
where = [crate.matrix_world @ mesh.vertices[mesh.loops[c].vertex_index].co/inch for c in corners]
facing = [mesh.corner_normals[c].vector for c in corners]
flat = [uv[c].uv for c in corners]


def floats(name, rows, axes):
    rows = list(rows)
    return f'''<source id="{name}"><float_array id="{name}-a" count="{len(rows)*len(axes)}">{numbers(rows)}</float_array><technique_common>
<accessor source="#{name}-a" count="{len(rows)}" stride="{len(axes)}">{''.join(f'<param name="{a}" type="float"/>' for a in axes)}</accessor></technique_common></source>'''


Path(place('dae', 'crate.dae')).write_text(f'''<?xml version="1.0" encoding="utf-8"?>
<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
<asset><unit name="inch" meter="{inch}"/><up_axis>Z_UP</up_axis></asset>
<library_images><image id="picture"><init_from>crate_color.png</init_from></image></library_images>
<library_effects><effect id="paint-fx"><profile_COMMON>
<newparam sid="surface"><surface type="2D"><init_from>picture</init_from></surface></newparam>
<newparam sid="sampler"><sampler2D><source>surface</source></sampler2D></newparam>
<technique sid="common"><lambert><diffuse><texture texture="sampler" texcoord="UVMap"/></diffuse></lambert></technique></profile_COMMON></effect></library_effects>
<library_materials><material id="paint" name="paint"><instance_effect url="#paint-fx"/></material></library_materials>
<library_geometries><geometry id="crate"><mesh>
{floats('at', where, 'XYZ')}
{floats('normal', facing, 'XYZ')}
{floats('uv', flat, 'ST')}
<vertices id="corners"><input semantic="POSITION" source="#at"/></vertices>
<triangles material="paint" count="{len(corners)//3}"><input semantic="VERTEX" source="#corners" offset="0"/><input semantic="NORMAL" source="#normal" offset="0"/>
<input semantic="TEXCOORD" source="#uv" offset="0" set="0"/><p>{' '.join(str(i) for i in range(len(corners)))}</p></triangles></mesh></geometry></library_geometries>
<library_visual_scenes><visual_scene id="scene"><node id="crate-node" name="crate"><instance_geometry url="#crate"><bind_material><technique_common>
<instance_material symbol="paint" target="#paint"><bind_vertex_input semantic="UVMap" input_semantic="TEXCOORD" input_set="0"/></instance_material>
</technique_common></bind_material></instance_geometry></node></visual_scene></library_visual_scenes>
<scene><instance_visual_scene url="#scene"/></scene></COLLADA>
''', encoding='utf8')
shutil.copy(source/'crate_color.png', HERE/'dae/crate_color.png')
shutil.rmtree(source)
