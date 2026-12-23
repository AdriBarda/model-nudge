"""Builds the example models and floor: blender -b --factory-startup -P examples/make.py

They need Blender 5, are made from nothing but this script and are free for any use (CC0).
"""
import math
import pathlib
import bpy
import numpy as np

OUT = pathlib.Path(__file__).resolve().parent
SIZE = 512
rng = np.random.default_rng(4)


def noise(cells_x, cells_y, seed):
    """Smooth noise that repeats at the borders."""
    g = np.random.default_rng(seed).random((cells_y, cells_x))
    y, x = np.meshgrid(np.arange(SIZE) / SIZE * cells_y, np.arange(SIZE) / SIZE * cells_x, indexing="ij")
    i, j = y.astype(int), x.astype(int)
    fy, fx = (t * t * (3 - 2 * t) for t in (y - i, x - j))
    at = lambda a, b: g[a % cells_y, b % cells_x]
    return (at(i, j) * (1 - fx) + at(i, j + 1) * fx) * (1 - fy) + (at(i + 1, j) * (1 - fx) + at(i + 1, j + 1) * fx) * fy


def picture(name, rgb, data=False):
    img = bpy.data.images.new(name, SIZE, SIZE, is_data=data)
    img.pixels.foreach_set(np.dstack([np.clip(rgb, 0, 1), np.ones((SIZE, SIZE))]).astype(np.float32).ravel())
    img.pack()
    return img


def relief(height, strength):
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * strength
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * strength
    n = np.dstack([-dx, -dy, np.ones_like(height)])
    return n / np.linalg.norm(n, axis=2, keepdims=True) * 0.5 + 0.5


def material(name, colour, rough, metal=0.0, height=None, strength=2.0):
    """Colour and roughness are either a value or a picture."""
    m = bpy.data.materials.new(name)
    tree, shader = m.node_tree, m.node_tree.nodes["Principled BSDF"]

    def plug(socket, value, data):
        if isinstance(value, np.ndarray):
            node = tree.nodes.new("ShaderNodeTexImage")
            node.image = picture(f"{name} {socket}", value if value.ndim == 3 else np.dstack([value] * 3), data)
            tree.links.new(node.outputs[0], shader.inputs[socket])
        else:
            shader.inputs[socket].default_value = value

    plug("Base Color", colour, False)
    plug("Roughness", rough, True)
    shader.inputs["Metallic"].default_value = metal
    if height is not None:
        node, bump = tree.nodes.new("ShaderNodeTexImage"), tree.nodes.new("ShaderNodeNormalMap")
        node.image = picture(f"{name} Normal", relief(height, strength), True)
        tree.links.new(node.outputs[0], bump.inputs["Color"])
        tree.links.new(bump.outputs[0], shader.inputs["Normal"])
    return m


def wood(name, dark, light):
    grain = noise(48, 3, 1) * 0.5 + noise(110, 4, 2) * 0.3 + noise(8, 2, 3) * 0.5
    grain = (grain - grain.min()) / np.ptp(grain)
    colour = np.array(dark) * (1 - grain[..., None]) + np.array(light) * grain[..., None]
    return material(name, colour, 0.72 - 0.22 * grain, height=grain, strength=3.0)


def finish(obj, mat, bevel=0.0, segments=2, smooth=True):
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    if bevel:
        b = obj.modifiers.new("Bevel", "BEVEL")
        b.width, b.segments, b.limit_method = bevel, segments, "ANGLE"
        b.harden_normals = True
    if smooth:
        obj.data.polygons.foreach_set("use_smooth", [True] * len(obj.data.polygons))
    return obj


def board(size, at, mat, turn=(0, 0, 0), bevel=0.004):
    """A plank whose grain runs along its longest side."""
    bpy.ops.mesh.primitive_cube_add(size=1, location=at, rotation=turn)
    o = bpy.context.object
    o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    long = int(np.argmax(size))
    shift = rng.random(2)
    uv = o.data.uv_layers.active.data
    for p in o.data.polygons:
        axes = [a for a in range(3) if a != int(np.argmax(np.abs(p.normal)))]
        v = long if long in axes else axes[1]
        u = axes[0] if axes[1] == v else axes[1]
        for i in p.loop_indices:
            c = o.data.vertices[o.data.loops[i].vertex_index].co
            uv[i].uv = (c[u] / 0.5 + shift[0], c[v] / 0.9 + shift[1])
    return finish(o, mat, bevel)


def lathe(profile, mat, steps=48):
    """Turn a list of (radius, height) around the vertical axis."""
    v, f, n = [], [], len(profile)
    for i in range(steps):
        a = i / steps * math.tau
        v += [(r * math.cos(a), r * math.sin(a), h) for r, h in profile]
    for i in range(steps):
        for j in range(n - 1):
            k = (i + 1) % steps
            f.append((i * n + j, k * n + j, k * n + j + 1, i * n + j + 1))
    mesh = bpy.data.meshes.new("lathe")
    mesh.from_pydata(v, [], f)
    uv = mesh.uv_layers.new()
    along = np.concatenate([[0], np.cumsum([math.dist(profile[j], profile[j + 1]) for j in range(n - 1)])])
    for p in mesh.polygons:
        i, j = divmod(p.index, n - 1)
        for loop, (a, b) in zip(p.loop_indices, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
            uv.data[loop].uv = (a / steps * 2, along[b] / along[-1])
    o = bpy.data.objects.new("lathe", mesh)
    bpy.context.collection.objects.link(o)
    return finish(o, mat)


def soft(points, steps=5):
    """Round off a profile between its points."""
    p, out = [np.array(q, float) for q in (points[0], *points, points[-1])], []
    for a, b, c, d in zip(p, p[1:], p[2:], p[3:]):
        for t in np.arange(steps) / steps:
            out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t**2 + (3 * b - a - 3 * c + d) * t**3))
    return [(max(0.0, float(r)), float(h)) for r, h in (*out, points[-1])]


def tube(points, radius, mat, sides=8):
    c = bpy.data.curves.new("tube", "CURVE")
    c.dimensions, c.bevel_depth, c.bevel_resolution, c.resolution_u, c.use_fill_caps = "3D", radius, sides // 4, 10, True
    s = c.splines.new("BEZIER")
    s.bezier_points.add(len(points) - 1)
    for b, p in zip(s.bezier_points, points):
        b.co = p
        b.handle_left_type = b.handle_right_type = "AUTO"
    o = bpy.data.objects.new("tube", c)
    bpy.context.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.ops.object.convert(target="MESH")
    return finish(bpy.context.object, mat)


def save(name):
    path = OUT / f"{name}.glb"
    path.parent.mkdir(exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(path), export_format="GLB", export_apply=True, export_image_format="JPEG", export_jpeg_quality=88)
    bpy.ops.wm.read_factory_settings(use_empty=True)


def crate():
    oak, iron = wood("Oak", (0.36, 0.22, 0.12), (0.72, 0.52, 0.32)), material("Iron", (0.16, 0.16, 0.17, 1), 0.45, 1.0)
    w, d, h, t = 0.62, 0.42, 0.34, 0.018
    for i in range(3):
        z = 0.03 + (i + 0.5) * h / 3
        for s in (-1, 1):
            board((w, t, h / 3 - 0.012), (0, s * d / 2, z), oak)
            if i < 2:
                board((t, d - t, h / 3 - 0.012), (s * (w / 2 - t / 2), 0, z), oak)
    for i in range(4):
        board((w - t * 2, d / 4 - 0.01, t), (0, (i - 1.5) * (d - t) / 4, 0.045), oak)
    for x in (-1, 1):
        for y in (-1, 1):
            board((0.04, 0.03, h + 0.02), (x * (w / 2 - 0.045), y * (d / 2 - 0.022), 0.03 + h / 2), oak)
            for i in range(3):
                bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=6, radius=0.007, location=(x * (w / 2 - 0.045), y * (d / 2 + t / 2), 0.03 + (i + 0.5) * h / 3))
                finish(bpy.context.object, iron)
        tube([(x * (w / 2 - 0.006), -0.07, 0.215), (x * (w / 2 + 0.03), -0.05, 0.205), (x * (w / 2 + 0.03), 0.05, 0.205), (x * (w / 2 - 0.006), 0.07, 0.215)], 0.007, iron)
        board((0.05, d + t, 0.03), (x * (w / 2 - 0.09), 0, 0.015), oak)
    save("props/oak_crate")


def stool():
    ash, seat = wood("Ash", (0.55, 0.42, 0.28), (0.86, 0.74, 0.56)), wood("Seat", (0.30, 0.15, 0.08), (0.58, 0.33, 0.19))
    top = lathe([(0, 0.415), (0.12, 0.415)] + soft([(0.13, 0.415), (0.156, 0.423), (0.165, 0.437), (0.158, 0.449), (0.143, 0.452), (0.08, 0.446), (0, 0.443)], 3), seat, 64)
    for corner, loop in zip(top.data.uv_layers[0].data, top.data.loops):  # one board: the grain runs across it
        x, y, z = top.data.vertices[loop.vertex_index].co
        corner.uv = (x / 0.36 + z, y / 0.9)
    for i in range(3):
        a = i / 3 * math.tau + 0.5
        foot, head = 0.205, 0.10
        leg = lathe([(0, 0), (0.013, 0), (0.0145, 0.02), (0.019, 0.24), (0.015, 0.44), (0, 0.44)], ash, 20)
        lean = math.atan2(foot - head, 0.425)
        leg.location = (foot * math.cos(a), foot * math.sin(a), 0)
        leg.rotation_euler = (0, -lean, a)
        b, r = a + math.tau / 3, foot - (foot - head) * 0.4
        ends = [(r * math.cos(q), r * math.sin(q), 0.17) for q in (a, b)]
        tube(ends, 0.0085, ash)
    save("furniture/three_legged_stool")


def lamp():
    speck = noise(90, 90, 7)
    enamel = material("Enamel", np.array((0.055, 0.21, 0.19)) + (speck[..., None] - 0.5) * 0.03, 0.28 + 0.1 * noise(12, 12, 8))
    brass, inside = material("Brass", (0.78, 0.56, 0.26, 1), 0.3, 1.0), material("White", (0.85, 0.83, 0.78, 1), 0.6)
    glow = material("Bulb", (1, 0.86, 0.62, 1), 0.4)
    shader = glow.node_tree.nodes["Principled BSDF"]
    shader.inputs["Emission Color"].default_value, shader.inputs["Emission Strength"].default_value = (1, 0.62, 0.28, 1), 1.0
    lathe([(0, 0.022), (0.02, 0.022), (0.078, 0.016), (0.088, 0.008), (0.088, 0), (0, 0)][::-1], enamel, 64)
    tube([(0, 0, 0.015), (0, 0, 0.2), (0.03, 0, 0.33), (0.12, 0, 0.375), (0.19, 0, 0.345)], 0.006, brass, 12)
    lathe([(0, 0.045), (0.011, 0.045), (0.013, 0.02), (0.013, 0.016)][::-1], brass, 24)
    head = [
        lathe(soft([(0.088, 0), (0.084, 0.022), (0.064, 0.056), (0.034, 0.079), (0.019, 0.091)]) + [(0.017, 0.112), (0.014, 0.115), (0, 0.115)], enamel, 64),
        lathe(soft([(0, 0.08), (0.03, 0.076), (0.06, 0.053), (0.081, 0.02), (0.088, 0)]), inside, 64),
        lathe(soft([(0, 0.012), (0.014, 0.016), (0.024, 0.032), (0.021, 0.05), (0.012, 0.066), (0.012, 0.082)], 3), glow, 24),
    ]
    for o in head:
        o.rotation_euler = (0, -0.42, 0)
        o.location = (0.19 + 0.108 * math.sin(0.42), 0, 0.345 - 0.108 * math.cos(0.42))
    save("furniture/desk_lamp")


def planks():
    """A floor to stand the models on: four boards to the picture, which repeats in every direction."""
    y, x = np.meshgrid(np.arange(SIZE) / SIZE, np.arange(SIZE) / SIZE, indexing="ij")
    row = (x * 4).astype(int)
    ends = (y + np.array([0, 0.45, 0.2, 0.7])[row]) % 1
    shift = np.array([0, 130, 290, 410])[row]
    lines, broad = noise(96, 2, 11) * 0.6 + noise(150, 3, 12) * 0.4, noise(12, 2, 13)
    rows, columns = np.indices((SIZE, SIZE))
    grain = (lines * 0.65 + broad * 0.35)[(rows + shift) % SIZE, columns]
    gap = np.minimum(np.abs((x * 4) % 1 - 0.5) * -2 + 1, 1) * 128 / 2
    seam = np.clip(np.minimum(gap, np.minimum(ends, 1 - ends) * SIZE) / 2.5, 0, 1)
    tone = np.array([0.9, 1.06, 0.97, 1.12])[row]
    colour = (np.array((0.30, 0.21, 0.14)) * (1 - grain[..., None]) + np.array((0.62, 0.48, 0.34)) * grain[..., None]) * tone[..., None]
    parts = {"color": colour * (0.25 + 0.75 * seam[..., None]), "normal": relief(grain * 0.35 + seam * 0.9, 1.4), "rough": np.dstack([0.75 - 0.2 * grain + 0.2 * (1 - seam)] * 3)}
    (OUT / "floors").mkdir(exist_ok=True)
    bpy.context.scene.render.image_settings.quality = 88
    for name, pixels in parts.items():
        img = picture(name, pixels, True)
        img.filepath_raw, img.file_format = str(OUT / "floors" / f"planks_{name}.jpg"), "JPEG"
        img.save()


bpy.ops.wm.read_factory_settings(use_empty=True)
planks()
crate()
stool()
lamp()
