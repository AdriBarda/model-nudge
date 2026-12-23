# Asset Review

A desktop app to look through a folder of 3D models, write down what should change and hand it to a coding agent. Built with Tauri and three.js. It works without a network connection.

![The window: list of models, viewer and notes](docs/window.png)

- Opens any folder with [3D models](#formats) and follows the changes on disk.
- Shows each texture on its own, the wireframe, four lights and a figure for scale.
- Shows the models [as they look in your game](#make-it-look-like-your-game): its sky, light, ground, materials and effects.
- Saves the camera angle with each note, so the agent sees what you saw.
- Keeps the models you mark as final out of reviews, and tells the agent not to change them.
- Has a light and a dark theme.

## Run it

You need [Node.js](https://nodejs.org) 22.12 or later, [Rust](https://rustup.rs) 1.94 or later and the [system packages for Tauri](https://v2.tauri.app/start/prerequisites/).

```sh
npm install
npm run dev
```

Open the `examples` folder to try it.

`npm run build` leaves two programs in `target/release`: the app, `asset-review-app`, and the command for agents, `asset-review`. The app starts with the folder you used last. To start with another one, run `asset-review-app path/to/folder`.

## Review your models

1. Press **Open…** and pick a folder. The models inside it are listed by subfolder, or in [groups of your own](#settings). Click the name of a group to close or open it.
2. Pick a model, find the angle that shows the problem and write what should change. The model joins the review as soon as you write.
3. Repeat with other models, then press **Send**.

To ask the agent for ideas, tick a model and leave its note empty.

The app saves the angle, the light and the channel when a model joins the review. If you move the camera after that, press **Use this view** to save the new angle. The agent gets a picture taken from the saved view, with your sky and floor but without the figure for scale.

**Mark as final** keeps a model out of reviews until you press **Allow changes again**. The instructions for the agent tell it to leave final models alone, but the app does not protect the files.

| Control | Result |
| --- | --- |
| Drag | Turns around the model |
| Drag with the right button | Moves the view |
| Wheel or pinch | Zooms |
| <kbd>F</kbd> or **Frame** | Shows the whole model |
| <kbd>↑</kbd> <kbd>↓</kbd> | Goes to the previous or next model |
| **Light** | Changes what lights the model, or shows it [as in your game](#make-it-look-like-your-game) |
| **Channel** | Shows one texture on its own, or the wireframe |
| **Floor** | Shows a grid, or [your own ground](#ground) |
| **Turn** | Keeps turning around the model |
| **Animate** | Plays the first animation, if the model has any |
| **Scale** | Puts a figure 1.8 m tall next to the model |

## Connect an agent

The app does not start an agent or choose one. It works with any agent that can run a command on your computer.

1. Open your folder in the app.
2. Press **Copy instructions for an agent**.
3. Paste them into the chat with your agent.

The agent then runs `asset-review next`, which waits for your review and prints it. The window shows when an agent is listening. If none is, the review waits in the folder. If several are, the first one gets it.

`npm run build` puts the `asset-review` command next to the app. To have it everywhere, run `cargo install --path crates/cli`. Do this too if you use the app through `npm run dev`, which does not build the command.

If your agent cannot run commands, press **Copy as text** and paste the review into the chat. It comes without pictures.

A review looks like this:

```text
Asset review, 1 item. Look at each picture, then change the model as its note asks.

1. Desk lamp
   file: /home/me/models/furniture/desk_lamp.glb
   note: Make the shade wider.
   triangles: do not reduce them
   picture: /home/me/models/.asset-review/pictures/1767225600000-1.jpg
   view: camera at (0.412, 0.338, 0.690) looking at (0.081, 0.190, 0.000), glTF axes, studio light, final channel
```

Each review is delivered once. If an agent loses one, move its file from `.asset-review/done` back to `.asset-review/inbox`.

### The command

| Command | Result |
| --- | --- |
| `asset-review next [folder]` | Waits for a review, prints it and exits |
| `asset-review next --now` | Prints what is waiting, or nothing |
| `asset-review final [folder]` | Lists the models marked as final |
| `asset-review models [folder]` | Lists every model |
| `asset-review look [folder]` | Explains to an agent how to make the app look like your game |

- `next` prints every review that is waiting, oldest first.
- Without a folder, the command uses the nearest one that has an `.asset-review` folder or an `asset-review.json`, from the current folder upwards.
- Errors go to standard error, with exit code 1.

Add `--json` for JSON. `next --json` prints a list of reviews:

```json
[
  {
    "sent": 1767225600000,
    "items": [
      {
        "id": "furniture/desk_lamp.glb",
        "note": "Make the shade wider.",
        "choices": { "triangles": false },
        "view": {
          "light": "studio",
          "channel": "final",
          "camera": [0.412, 0.338, 0.69],
          "target": [0.081, 0.19, 0.0]
        },
        "picture": "/home/me/models/.asset-review/pictures/1767225600000-1.jpg"
      }
    ]
  }
]
```

`sent` is in milliseconds since 1970. `id` is the path from the folder with the models. `light` is `studio`, `day`, `dusk`, `dark` or the name of your sky. A choice that is missing is off. `view` and `picture` can be `null`.

## Make it look like your game

The app can draw the models as your game does, with any engine, without running it. There are two ways: let your agent write the look of your game, or export a picture of the sky and a piece of ground yourself.

### Let your agent do it

1. Open **Light** and pick **Look like my game…**. This copies instructions.
2. Paste them into the chat with your coding agent. It has to be able to read the code of your game.
3. Leave the folder open in the app. The agent sees each result and corrects it.

The agent reads the sky, sun, fog, ground, materials, lamps and colour grading from your game and writes them as small shaders into a `look` folder. Its lights then appear at the top of **Light**. The first time, the app switches to them. Pictures in reviews show them too.

Commit the `look` folder and everyone on the project has it. [docs/look.md](docs/look.md) describes the files, in case you prefer to write them yourself.

### Sky

Without a look, a 360° picture and a model or picture of the ground already help. The app remembers your choice for each folder.

1. Export your sky as one 360° picture, as shown below. It has to be twice as wide as it is tall (equirectangular), such as 4096 × 2048 px.
2. In the app, open **Light**, then **Choose a sky…** and pick the file.
3. If it is too dark or too bright, change the number next to ☀.

The picture becomes the background, lights the model and shows in its reflections. The brightest part of the sky casts the shadows, so they fall away from your sun or moon.

Use `.hdr` or `.exr` if you can, because they keep how bright the sun is. `.png`, `.jpg` and `.webp` work too, with softer light.

How to export the picture:

**Godot 4.** Put this in `_ready()` of a script on the parent of your `WorldEnvironment` and run the scene once. It also works if your sky is a shader:

```gdscript
var sky: Sky = $WorldEnvironment.environment.sky
sky.radiance_size = Sky.RADIANCE_SIZE_2048  # sharper, only for the export
for i in 30:
	await get_tree().process_frame
var picture := RenderingServer.sky_bake_panorama(sky.get_rid(), 1.0, false, Vector2i(4096, 2048))
picture.save_exr("user://sky.exr")
```

The file is in the folder that **Project > Open User Data Folder** opens. If your shader leaves something out when `AT_CUBEMAP_PASS` is true, such as stars, it is missing in the picture too. Take that condition out while you export.

**Unity.** Render a camera with [`Camera.RenderToCubemap`](https://docs.unity3d.com/ScriptReference/Camera.RenderToCubemap.html), turn the result into one picture with [`RenderTexture.ConvertToEquirect`](https://docs.unity3d.com/ScriptReference/RenderTexture.ConvertToEquirect.html) and save it.

**Unreal.** Put a **Scene Capture Cube** in the level, give it a **Cube Render Target**, then right-click that asset and export it as `.hdr`.

**Blender.** Render with Cycles and a panoramic camera set to **Equirectangular**, and save as OpenEXR or Radiance HDR.

**No sky yet?** [Poly Haven](https://polyhaven.com/hdris) has free ones.

### Ground

Open **Floor**, then **Choose a file…** and pick one:

- **A model** (`.glb`), such as a piece of your terrain, goes under the model you are looking at.
- **A picture** (`.png`, `.jpg`, `.webp`) repeats in every direction. Set how many metres it covers. If the name says that it is the colour, as in `gravel_color.png`, the app also uses `gravel_normal.png` and `gravel_roughness.png` next to it.

If your ground is made by a shader, export a piece of it from your engine as `.glb` with its textures baked.

### Whole scenes

To review a room or any other set of models together, build it in your engine or in Blender, export it as one `.glb` and save it in the folder with your models. The app lists it like any other model. It is a copy, so export it again when a model in it changes.

### What does not come along

With only a sky and a ground, there is no fog, movement, particles or colour grading. The files can be anywhere on your disk, and each person chooses their own.

A look has all of those, but not effects that need the whole picture of the engine, such as global illumination or volumetric fog.

### Open it in your engine

If you have a program that shows a model in your engine, the app can start it and keep it in step. Name it in the settings:

```json
{ "viewer": { "label": "View in engine", "command": ["godot", "--path", "/home/me/asset-review/viewers/godot", "--", "{view}"] } }
```

A button with that label appears next to the model. `{model}` stands for the path of the model, `{folder}` for the open folder and `{view}` for `.asset-review/view.json`. With `{view}`, the program should read that file again whenever it changes, and close when it is gone:

```json
{ "model": "/home/me/models/lamp.glb", "id": "lamp.glb", "modified": 1767225600000, "camera": [1.2, 0.9, 2.1], "target": [0, 0.5, 0], "fov": 32, "front": 1 }
```

Positions are in metres, Y up. `modified` grows when the model changes, and `front` when the button is pressed again. Without `{view}`, the program starts again for each model. What it prints goes to `.asset-review/viewer.log`.

[`viewers/godot`](viewers/godot/viewer.gd) is an example for Godot 4 that opens `.glb`, `.gltf`, `.vrm` and `.fbx`. Other engines need one of their own.

## Formats

| Files | Notes |
| --- | --- |
| `.glb`, `.gltf`, `.vrm` | Best choice: size, materials and textures are all defined |
| `.fbx`, `.dae`, `.usdz` | Sizes are converted to metres |
| `.obj` | With its `.mtl`. The file does not say its unit |
| `.ply`, `.stl` | Shape only, plus colours in `.ply`. Read with Z up, without a unit |

Textures and other parts in files of their own have to be inside the folder you open. The app also looks for them in folders such as `textures` nearby, and lists the ones it cannot find under **Missing files**.

## Settings

Put an `asset-review.json` in the folder you open. Everything in it is optional, and the app reads it again when you save it.

```json
{
  "title": "Harbour props",
  "models": "art/export",
  "ignore": ["old"],
  "groups": [
    { "name": "Boats", "models": ["boat_*", "raft"] },
    { "name": "Pier", "models": ["pier/*", "rope*"] }
  ],
  "choices": [
    {
      "id": "triangles",
      "label": "Reduce triangles",
      "on": "reduce them, keep the silhouette",
      "off": "do not reduce them"
    }
  ]
}
```

| Setting | Meaning | Without it |
| --- | --- | --- |
| `title` | The name in the window | The name of the folder |
| `models` | Where the models are, inside the folder you open | The whole folder |
| `ignore` | Names of folders to skip | `["node_modules", "target"]` |
| `groups` | How the list is divided, in this order | One group for each subfolder |
| `formats` | Endings of the files to list | [All it can read](#formats) |
| `look` | The file with [the look of your game](#let-your-agent-do-it), such as `look/look.json`. Models in its folder are not listed | The lights of the app |
| `viewer` | [A program of yours](#open-it-in-your-engine) that shows the model | No button |
| `choices` | The ticks next to each note. The agent gets the `on` or the `off` text of every one | **Reduce triangles** |

`groups` puts models together without moving their files. Write their names without the ending. A `*` stands for anything, and a name with a `/` is a path from the folder with the models. A model goes to the first group that has it. The rest are listed after the groups, by subfolder.

Your `ignore` and `choices` replace the ones in the last column. Folders that start with a dot are always skipped. A setting with any other name is an error.

## Files

The app keeps its files in `.asset-review`, inside the folder you open. Commit `final.json`. Git ignores the rest.

| File | Contents |
| --- | --- |
| `final.json` | The models marked as final |
| `floors.json` | The floors you chose and their size |
| `skies.json` | The skies you chose and their brightness |
| `inbox/` | Reviews that no agent has taken yet |
| `done/` | Reviews that an agent has taken |
| `pictures/` | The pictures sent with the reviews |
| `thumbs/` | The pictures in the list of models |
| `listening` | Only there while an agent waits |
| `look.log`, `look.jpg` | How the look came out, for the agent that writes it |
| `view.json`, `viewer.log` | What the window shows, for your own viewer, and what that program printed |

The app never empties `done`, `pictures` or `thumbs`. You can delete them. It makes the pictures in the list again when it needs them.

Notes you have not sent, the theme and the light and floor in use are kept with the data of the app on your computer. So is the path of the last folder.

## Security

- The app opens no port and makes no requests of its own. A content security policy blocks them in the window.
- The window can only call the commands in [`src-tauri/src/main.rs`](src-tauri/src/main.rs). They read the folder you picked and the floors and skies you chose. They write only inside `.asset-review`, except for the path of the last folder and the viewers you allowed, which go into the settings folder of the app.
- Models may name textures in other files. The window gets them only from inside the open folder.
- A look is made of shaders and numbers. It can draw, but not read files or start anything.
- The only program the app can start is the `viewer` in the settings of a folder. It asks you first, shows the command, and asks again if the command changes.
- Any program that can write to the folder can also leave a review there. Treat a review as a request to change models, never as permission for anything else.

## Limits

- Floors have to be `.glb` files or pictures.
- KTX2 textures are not supported yet. Draco and Meshopt compression are.
- A note can have up to 4000 characters.

## Develop

| Folder | Contents |
| --- | --- |
| [`crates/core`](crates/core/src/lib.rs) | Models, reviews, settings, floors and skies. All the rules are here |
| [`crates/cli`](crates/cli/src/main.rs) | The `asset-review` command |
| [`docs/look.md`](docs/look.md) | How a look is written. `asset-review look` prints it |
| [`src-tauri`](src-tauri/src/main.rs) | The app, and what its window may ask for |
| [`src`](src/main.ts) | The window. The 3D view is in [`view.ts`](src/view.ts), the look of a game in [`look.ts`](src/look.ts) and the design system in [`tokens.css`](src/tokens.css) |
| [`tests`](tests/app.mjs) | The test of the real window |
| [`examples`](examples/make.py) | Example models and a floor, with the script that builds them |

The app and the command never talk to each other. They share the files in `.asset-review`.

```sh
npm run check
```

This checks the types and runs the Rust tests. On Windows, `npm run test:app`, `npm run test:formats` and `npm run test:look` drive the real window. Build it first with `npm run build`. Add a folder, as in `npm run test:app shots`, to save pictures of each step.

To build the examples again you need [Blender](https://www.blender.org) 5. This replaces every example model, including any you marked as final:

```sh
blender -b --factory-startup -P examples/make.py
```

[MIT](LICENSE). The font is [Hanken Grotesk](https://github.com/marcologous/hanken-grotesk), under the [SIL Open Font License](public/hanken-grotesk-OFL.txt). The example models and floor are [CC0](https://creativecommons.org/publicdomain/zero/1.0/), made by [`examples/make.py`](examples/make.py).
