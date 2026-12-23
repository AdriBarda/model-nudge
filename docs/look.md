# Make the models look as they do in the game

Asset Review can draw the models with the sky, ground, light, materials and effects of a game. They are a **look**: one JSON file and a few small shaders in a folder of the project. The game does not run, and the look can only paint: it reaches no files and starts nothing.

This text is for the agent that writes the look.

## Steps

1. Find in the code of the game what draws the picture: sky, sun, ambient light, fog, exposure and tone curve, bloom, ground, the shaders of its materials, and the lamps and fires that it adds to models.
2. Write `look/look.json` and its `.glsl` files in the project. Copy formulas and numbers from the game instead of guessing them.
3. Add `"look": "look/look.json"` to `asset-review.json`. Keep what is there. Without that file, create it with only this setting.
4. Ask the person to open the folder in Asset Review. The window follows every change you save. A few frames later it writes `.asset-review/look.log`, with the mistakes by file and line, or `The look works.`. It then also writes `.asset-review/look.jpg`, a picture of the model on screen.
5. Compare that picture with one of the game, taken in the same light, and correct the look until they agree. Try it with models of every kind of material: `asset-review picture <model> --light "<name>"` gets a picture of any of them from the open window, without changing what the person sees. `--help` has the other angles.

Do not change the game or the models for this.

## The smallest look

```json
{
  "sky": "sky.glsl",
  "grounds": [{ "shader": "grass.glsl", "contact": { "color": "#101820", "strength": 0.5 } }],
  "lights": [
    { "name": "Noon", "sun": { "color": "#fff1d6", "power": 4, "from": [0.6, 0.8, 0.4] }, "values": { "top": "#2f74d8", "low": "#d9e9fb" } }
  ]
}
```

```glsl
// sky.glsl
vec3 sky(vec3 d) { return mix(low, top, smoothstep(0., .6, d.y)); }
```

```glsl
// grass.glsl
void surface(inout Surface s) { s.color = vec3(.12, .3, .08) * (.8 + .4 * fract(sin(dot(floor(s.place.xz * 40.), vec2(12.9, 78.2))) * 43758.5)); }
```

## look.json

Everything below may be at the top, for all lights, or inside one light, which then wins. Only `lights` is required. Each needs a `name` and appears in the list of lights.

| Key | What it is |
| --- | --- |
| `shared` | A `.glsl` file put before every other one, for noise and the like. Top only. |
| `sky` | Shader with `vec3 sky(vec3 direction)`. It is the background, and its blurred picture lights the models. |
| `around` | How strongly the sky lights the models. 1 by default. |
| `sun` | `color`, `power` and `from`, the direction it comes from. It casts the shadows. |
| `fill` | A second light like the sun, without shadows. |
| `ambient` | `color` and `power` of light that comes from everywhere. |
| `fog` | `color` and `density`, thicker with the square of the distance. |
| `exposure` | Multiplies the picture before `picture`. |
| `picture` | Shader with `vec3 picture(vec3 color, vec2 uv)`: tone curve and grading. It takes and returns linear colour. A film curve is used without it. |
| `bloom` | `strength`, `radius` and `threshold`. |
| `grounds` | Grounds, see below. The first whose `models` match is used. |
| `far` | A `.glb` next to the look that stands around the model, such as mountains. |
| `materials` | Shaders for the materials of the models. The first that matches is used. An entry without `shader` leaves the material as it is. |
| `nodes` | Lamps, sprites and particles at the nodes of a model. The first that matches is used. |
| `air` | Particles around every model. |
| `lamps` | Multiplies the lamps of `nodes`. |
| `values` | Your own numbers, for the shaders. |

`models` is a list of names without their ending, or paths if they have a `/`. `materials` is a list of material names. In both, `*` stands for anything and leaving it out means all.

### Values

A number becomes a `float`, a colour like `"#ff8800"` a linear `vec3`, and a list of 2 to 4 numbers a `vec2` to `vec4`. Every shader can use them by name, so do not declare them. Give a value at the top if only some lights set it.

Shaders also have `time` in seconds, `sunDirection` towards the sun, and `sunColor`, multiplied by its power.

### Grounds and materials

```glsl
struct Surface { vec3 color; float alpha; vec3 normal; float roughness; float metalness; vec3 glow; vec3 place; vec3 view; vec2 uv; float occlusion; };
void surface(inout Surface s)
```

It runs after the maps of the material are read and before light is added. `color` and `glow` are linear, `glow` is light of its own. `normal`, `place` and `view` are in world space, in metres, Y up. `view` goes from the camera to the surface. Changing `place`, `view`, `uv` or `occlusion` has no effect.

A shader may also move the surface, for wind: `vec3 move(vec3 position, vec3 place)` takes the position in the model and returns the new one. That file is then used for vertices too, so it cannot call `dFdx` and the like.

- Both take `bothSides`, `cutout` (parts with less alpha are not drawn), `reflections` (strength of the sky on it) and `attributes`, for data of the mesh such as `{ "_wind": "float" }` for the glTF attribute `_WIND`. `move` can read those.
- Grounds also take `color`, `roughness`, `radius` in metres, `seeThrough` if they set `alpha`, `contact` (`color` and `strength` of the shade under the model), `plain` for places without `far` and `air`, and `level`: `lowest` puts the ground under the lowest point of the model, `origin` at its height 0.

### Nodes

```json
{ "where": { "kind": "lamp" }, "light": { "color": { "from": "color" }, "power": { "from": "energy", "times": 1.6 }, "reach": 6, "flicker": 0.04 } }
```

`where` compares the extras of a glTF node, and `names` its name. Numbers and colours can be written or taken from the extras with `from` (`"size.1"` is the second of a list), then `times`, `least` and `else`.

- `size` (three numbers) and `seed` are for the shaders of the node, which can use them as `size` and `seed`.
- `light`: `color`, `power`, `reach`, `at` (in parts of `size`), `flicker`, `fade`. The ten strongest are kept.
- `sprites`: upright pictures that turn to the camera, with `vec4 sprite(vec2 uv)`, `size` (width and height in parts of the node's), `at`, `seed` and `add` to add their light.
- `particles`: `count`, `add` and a shader with both functions below. `random` holds four numbers from 0 to 1 that stay the same for each. In `air`, `size` is half of the model's.

```glsl
void particle(vec4 random, out vec3 position, out float width)  // metres
vec4 paint(vec2 uv, vec4 random)
```

## Differences between engines

- Shaders are GLSL ES 3.00. Rewrite HLSL, WGSL or node graphs as functions.
- Light powers follow the physical rule: a white surface facing a light of power π returns 1. Multiply by π where the engine's own rule is that power 1 returns 1, as in Godot or Unity's built-in pipeline.
- Directions are Y up and right-handed. Turn those of engines with Z up or left-handed axes.
- In `sky`, `forLight` is 1 while the sky lights the models. Leave out the sun, stars and other sharp points then, or they count twice or flicker.
- What cannot be copied: screen effects such as ambient occlusion from depth, volumetric fog and global illumination. Get close with `contact`, `fog` and `ambient`, and say so to the person.
- Names of the shaders of the window start with `look`. Do not use that beginning, nor names such as `diffuse`, `opacity` or `roughness` for values.
