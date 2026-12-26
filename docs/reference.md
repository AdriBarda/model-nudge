# Reference

Everything the app and its command do. New here? Start with the guide: [English](guide.md) · [Español](guide.es.md)

![The window: list of models, viewer and notes](window.png)

- [Run it](#run-it)
- [Review your models](#review-your-models)
- [Connect an agent](#connect-an-agent)
- [Make it look like your game](#make-it-look-like-your-game)
- [Formats](#formats)
- [Settings](#settings)
- [Files](#files)
- [Security](#security)
- [Limits](#limits)
- [Develop](#develop)

## Run it

You need [Node.js](https://nodejs.org) 22.12 or later, [Rust](https://rustup.rs) 1.94 or later and the [system packages for Tauri](https://v2.tauri.app/start/prerequisites/).

```sh
npm install
npm run dev
```

Open the `examples` folder to try it.

`npm run build` leaves two programs in `target/release`: the app, `model-nudge-app`, and the command for agents, `model-nudge`. The app starts with the folder you used last. To start with another one, run `model-nudge-app path/to/folder`.

## Review your models

1. Press **Open…** and pick a folder. The models inside it are listed in the folders they are in, or in [groups of your own](#settings). Click the name of a folder or group to close or open it. A folder that only holds another one shares its line, as in `Assets / Models`. The search looks in the names of files, folders and groups.

   It does not matter how you sort them: in folders, up to 16 deep, or all in one. You can also move or rename them later, see [Moving models](#moving-models).
2. Pick a model, find the angle that shows the problem and write what should change. The model joins the review as soon as you write.
3. Repeat with other models, then press **Send**.

To ask the agent for ideas, tick a model and leave its note empty.

The app saves the angle, the light and the channel when a model joins the review. If you move the camera after that, press **Use this view** to save the new angle. The agent gets a picture taken from the saved view, with your sky and floor but without the figure for scale.

**Lock** marks a model as final. It stays out of reviews until you press **Unlock**. The instructions for the agent tell it to leave final models alone, but the app does not protect the files.

**Delete** moves the file of a model to the recycle bin, after asking you. The `.bin` of a `.gltf` and the `.mtl` of an `.obj` go with it if they have its name and no other model next to it reads them. Textures in files of their own stay. The model also leaves the reviews that no agent has taken yet. A locked model cannot be deleted.

To do any of this with several models, select them in the list with <kbd>Ctrl</kbd> or <kbd>Shift</kbd>. A bar below the list then has a heart, **Lock**, **Unlock** and **Delete** for all of them. The selected models are highlighted, and the one on screen is always one of them. This has nothing to do with the ticks: those are for the review.

### Moving models

Sort your models as you like, at any time and in any program. When a file goes from one place in the folder to another, the app sees that it is the same model. Its lock, heart, notes, reviews and the version to compare with go along. This also works if the app was closed meanwhile.

The app knows a file by its size and date, or by its name. When two models could be the one that moved, it leaves both alone, and what it kept waits under the old path.

A model can lose textures that are in files of their own if you move it away from them, so move them too. The app says **Missing files** when it cannot find one. A `.glb` has everything inside.

You can also move a model while an agent works on it. The commands still take the path from the review, and `done` tells the agent where the model is now. If the agent has saved it at the old path, `done` asks it to put it in the new one.

Patterns without a `/` in the settings or in a look, such as `tree_*`, find a model in any folder. Those with a `/` are paths, so change them if you move the files.

### Favourites

The heart next to a model makes it a **favourite**, so that you find it again. The heart next to the search shows only those. Favourites are just for you: they change nothing in a review, and your agent does not hear of them.

| Control | Result |
| --- | --- |
| Drag | Turns around the model |
| Drag with the right button | Moves the view |
| Wheel or pinch | Zooms |
| <kbd>F</kbd> or **Frame** | Shows the whole model |
| <kbd>↑</kbd> <kbd>↓</kbd> | Goes to the previous or next model |
| <kbd>Ctrl</kbd> and a click in the list | Selects one more model, or leaves it out again. On a Mac, <kbd>⌘</kbd> |
| <kbd>Shift</kbd> and a click in the list | Selects all models from the one on screen to that one |
| <kbd>Ctrl</kbd> <kbd>A</kbd> | Selects all models in the list, except those in closed folders. After a search, the ones it found |
| <kbd>Esc</kbd> | Goes back to the one on screen |
| <kbd>H</kbd> | Makes the selected models favourites, or stops it |
| <kbd>Del</kbd> | Deletes the selected models, after asking you |
| **Scene** | Opens a menu with what is around the model: **Light**, **Floor** and **Scale figure** |
| **Light** | Changes what lights the model, or shows it [as in your game](#make-it-look-like-your-game) |
| **Floor** | Shows a grid, or [your own ground](#ground) |
| **Scale figure** | Puts a figure 1.8 m tall next to the model |
| **Channel** | Shows one texture on its own, or the wireframe |
| **Turn** | Keeps turning around the model |
| **Animate** | Plays the animation of the model, or stops it. The menu next to it chooses which one, if there are several. The next model starts with the same one, if it has it |
| **Compare** | Shows the version you sent [next to the new one](#compare-before-and-after) |
| **Photo** | Shows [four sides at once](#photos), to take a photo |

### Photos

**Photo** splits the view into the front, back, right and left of the model, all from as far away so that they compare. The wheel zooms and dragging moves all four, and **Frame** shows the whole model again. **Save photo** keeps them together as one PNG, and each side as a PNG of its own. All five are 2560 px along the longer edge, in the light and channel on screen. **Background** chooses what else is in it, and the app remembers the choice. While it is off, the PNG is see-through around the model and a checkerboard stands for that on screen. While it is on, the photo has the floor, what is behind the model, and the scale figure if you see it. The one with all sides also has their names. The files have the name of the model, such as `desk_lamp.png`, `desk_lamp-front.png` and `desk_lamp-back.png`. The next ones are `desk_lamp-2.png`, `desk_lamp-2-front.png` and so on.

**Photos**, below the list, has all photos of the folder, the newest first. **Copy** puts one on the clipboard as a picture, **Open folder** shows its file, and **Delete** moves it to the recycle bin. They stay when their model changes or goes. Agents do not hear of them.

### Compare before and after

When a model changes after you sent it, press **Compare**. The version you sent is on the left and the new one on the right. Drag the line between them, or move it with the arrow keys. Both turn together, in the same light, channel and floor, and the facts show what changed, as in `7,824 → 4,584` triangles.

**Send** and **Copy as text** keep a copy of each model as it is at that moment. There is one copy per model at most. The next review of the model replaces it, and **Lock** deletes it.

If the version you sent was better, press **Go back to the version before**, below the note. The file of the model is that version again, and a note for your agent joins the review. It asks the agent to undo its change too, because an agent that builds the model from other files would bring the change back. The new version is kept in place of the copy, so **Take the new version again** undoes this. You can go back one version, until you send the model again or lock it.

This works with `.glb`, `.vrm`, `.usdz`, `.ply` and `.stl`. The other formats may keep their textures in files of their own, which the app does not copy.

### Follow the work

After you press **Send**, the list says under each model how far it is:

| In the list | Meaning |
| --- | --- |
| **Sent** | No agent has taken the review yet |
| **In the queue**, **Next** | An agent has the review and has not started on this model, as far as the app can tell. **Next** is the first one in the order of the review |
| **Working on it**, with a turning ring | The last model that the agent saved or photographed |
| **Ready to review**, with a blinking dot | [Finished](#when-a-model-is-ready), and you have not looked at it yet |

A line above the list says which model the agent works on and how many are done. Click it to go to that model.

The app tells this from the files that change and the pictures that the agent asks for, so the agent does not have to report anything. It cannot see an agent think: a model may show **Next** while the agent is already reading about it. After 15 minutes without a sign, the line says so.

### When a model is ready

A blinking dot appears on a model in the list when your agent says that it is finished. The button above the list says how many there are and takes you to the next one. A closed group shows the dot too.

The dot goes when you open the model. If it was already on screen, it goes when you turn the model or click in the panel next to it. Until then it stays, also after you close the app.

A change in the file alone does not count, because an agent may save a model several times while it works. If the agent never says that a model is finished, the dot appears when it starts to wait for your next review.

## Connect an agent

The app does not start an agent or choose one. It works with any agent that can run a command on your computer.

1. Open your folder in the app.
2. Press **Copy instructions for an agent**.
3. Paste them into the chat with your agent.

The agent then runs `model-nudge next`, which waits for your review and prints it. The window shows when an agent is listening. If none is, the review waits in the folder. If several are, the first one gets it.

`npm run build` puts the `model-nudge` command next to the app. To have it everywhere, run `cargo install --path crates/cli`. Do this too if you use the app through `npm run dev`, which does not build the command.

If your agent cannot run commands, press **Copy as text** and paste the review into the chat. It comes without pictures.

A review looks like this:

```text
Model review, 1 item. Look at each picture, then change the model as its note asks.

1. Desk lamp
   file: /home/me/models/furniture/desk_lamp.glb
   note: Make the shade wider.
   triangles: do not reduce them
   picture: /home/me/models/.model-nudge/pictures/1767225600000-1.jpg
   view: camera at (0.412, 0.338, 0.690) looking at (0.081, 0.190, 0.000), glTF axes, studio light, final channel
```

Below it, `next` says how to [tell you that a model is finished](#when-a-model-is-ready) and how to [get a picture](#pictures-for-the-agent), so an agent that is already connected needs no new instructions.

Each review is delivered once. If an agent loses one, move its file from `.model-nudge/done` back to `.model-nudge/inbox`.

### The command

| Command | Result |
| --- | --- |
| `model-nudge next [folder]` | Waits for a review, prints it and exits |
| `model-nudge next --now` | Prints what is waiting, or nothing |
| `model-nudge done <model>...` | Tells you that these models are finished |
| `model-nudge picture <model>` | Gets a picture of a model from the app that is open |
| `model-nudge final [folder]` | Lists the models marked as final |
| `model-nudge models [folder]` | Lists every model |
| `model-nudge look [folder]` | Explains to an agent how to make the app look like your game |

- `next` prints every review that is waiting, oldest first.
- A model is the path of its file, as the review gives it.
- Without a folder, the command uses the nearest one that has an `.model-nudge` folder or an `model-nudge.json`, from the current folder upwards.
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
        "picture": "/home/me/models/.model-nudge/pictures/1767225600000-1.jpg"
      }
    ]
  }
]
```

`sent` is in milliseconds since 1970. `id` is the path from the folder with the models. `light` is `studio`, `day`, `dusk`, `dark` or the name of your sky. A choice that is missing is off. `view` and `picture` can be `null`.

### Pictures for the agent

An agent wants to see what it has made. Without help it opens another window of the app or renders the model elsewhere. With `model-nudge picture` it asks the window you have open:

```sh
model-nudge picture models/desk_lamp.glb --from back
```

```text
picture: /home/me/models/.model-nudge/shots/1767225600000-4242.jpg
view: camera at (0.113, 0.320, -0.901) looking at (0.113, 0.194, 0.000), glTF axes, studio light, final channel
model: from (-0.088, 0.000, -0.088) to (0.314, 0.387, 0.088), 7824 triangles
```

The app takes the picture off screen, with a camera and a copy of the model of its own. Your model, angle, light and notes stay as they are, and nothing you do changes the picture. While you turn a model, the picture waits for up to 3 seconds. The panel says **An agent is taking a picture** meanwhile.

Whatever the agent leaves out is as in the last review of the model, so the first picture has your angle.

| Option | Meaning |
| --- | --- |
| `--from <place>` | Where the camera stands: `front`, `back`, `left`, `right`, `top` or a point such as `1.5,1,2` |
| `--at <point>` | What it looks at |
| `--light <name>` | One of the lights in **Light** |
| `--channel <name>` | `final`, `color`, `normal`, `rough`, `metal`, `ao` or `wire` |
| `--before` | Shows the version that was sent |
| `--draft <file>` | Shows another file in place of the model, before the agent saves it there. It has to be of a format that keeps everything in one file |
| `--out <file.jpg>` | Where to put the picture |
| `--json` | Prints JSON |

- The app has to be open on the folder of the model. If it is not, the command says so.
- Pictures have the floor you chose, like those of your reviews. If you change it, the next picture has the new one.
- The app deletes them after a day, except for those with `--out`.

## Make it look like your game

The app can draw the models as your game does, with any engine, without running it. There are two ways: let your agent write the look of your game, or export a picture of the sky and a piece of ground yourself.

### Let your agent do it

1. Open **Scene** and pick **Look like my game…** in **Light**. This copies instructions.
2. Paste them into the chat with your coding agent. It has to be able to read the code of your game.
3. Leave the folder open in the app. The agent sees each result and corrects it.

The agent reads the sky, sun, fog, ground, materials, lamps and colour grading from your game and writes them as small shaders into a `look` folder. Its lights then appear at the top of **Light**. The first time, the app switches to them. Pictures in reviews show them too.

Commit the `look` folder and everyone on the project has it. [docs/look.md](look.md) describes the files, in case you prefer to write them yourself.

### Sky

Without a look, a 360° picture and a model or picture of the ground already help. The app remembers your choice for each folder.

1. Export your sky as one 360° picture, as shown below. It has to be twice as wide as it is tall (equirectangular), such as 4096 × 2048 px.
2. In the app, open **Scene**, choose **Choose a sky…** in **Light** and pick the file.
3. If it is too dark or too bright, change **Brightness**.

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

Open **Scene**, choose **Choose a file…** in **Floor** and pick one:

- **A model** (`.glb`), such as a piece of your terrain, goes under the model you are looking at.
- **A picture** (`.png`, `.jpg`, `.webp`) repeats in every direction. Set how many metres it covers. If the name says that it is the colour, as in `gravel_color.png`, the app also uses `gravel_normal.png` and `gravel_roughness.png` next to it.

If your ground is made by a shader, export a piece of it from your engine as `.glb` with its textures baked.

### Whole scenes

To review a room or any other set of models together, build it in your engine or in Blender, export it as one `.glb` and save it in the folder with your models. The app lists it like any other model. It is a copy, so export it again when a model in it changes.

### What does not come along

With only a sky and a ground, there is no fog, movement, particles or colour grading. The files can be anywhere on your disk, and each person chooses their own.

A look has all of those, but not effects that need the whole picture of the engine, such as global illumination or volumetric fog.

## Formats

| Files | Notes |
| --- | --- |
| `.glb`, `.gltf`, `.vrm` | Best choice: size, materials and textures are all defined |
| `.fbx`, `.dae`, `.usdz` | Sizes are converted to metres |
| `.obj` | With its `.mtl`. The file does not say its unit |
| `.ply`, `.stl` | Shape only, plus colours in `.ply`. Read with Z up, without a unit |

Textures and other parts in files of their own have to be inside the folder you open. The app also looks for them by their name, beside the model and in folders such as `textures` next to it or to any folder above it. It goes through the folders inside those too, and prefers the one most like that of the model: `Textures/Chairs` for `Models/Chairs`. When two would do equally well, it takes neither. The ones it cannot find are listed under **Missing files**.

## Settings

Put an `model-nudge.json` in the folder you open. Everything in it is optional, and the app reads it again when you save it.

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
| `groups` | How the list is divided, in this order | The folders on the disk |
| `formats` | Endings of the files to list | [All it can read](#formats) |
| `look` | The file with [the look of your game](#let-your-agent-do-it), such as `look/look.json`. Models in its folder are not listed | The lights of the app |
| `choices` | The ticks next to each note. The agent gets the `on` or the `off` text of every one | **Reduce triangles** |

`groups` puts models together without moving their files. Write their names without the ending. A `*` stands for anything, and a name with a `/` is a path from the folder with the models. A model goes to the first group that has it. The rest are listed after the groups, by subfolder. **Folders** and **Groups** above the list change between both ways, and the app remembers your choice. Agents are not affected by either: they get the path of each file.

Your `ignore` and `choices` replace the ones in the last column. Folders that start with a dot are always skipped. A setting with any other name is an error.

## Files

The app keeps its files in `.model-nudge`, inside the folder you open. Commit `final.json`. Git ignores the rest.

| File | Contents |
| --- | --- |
| `final.json` | The models marked as final |
| `favourites.json` | Your favourites |
| `known.json` | The models there were before, to follow those that you [move](#moving-models) |
| `floors.json` | The floors you chose and their size |
| `skies.json` | The skies you chose and their brightness |
| `inbox/` | Reviews that no agent has taken yet |
| `done/` | Reviews that an agent has taken |
| `pictures/` | The pictures sent with the reviews |
| `before/` | The models as they were when you last sent them, to [compare](#compare-before-and-after) or go back to |
| `photos/` | The [photos](#photos) you took |
| `ready/` | The models that an agent has finished, and whether you have seen them |
| `asks/`, `shots/` | The pictures that agents ask for |
| `working` | The model that an agent asked to see last |
| `thumbs/` | The pictures in the list of models |
| `listening` | Only there while an agent waits |
| `look.log`, `look.jpg` | How the look came out, for the agent that writes it |

The app used to be called Asset Review. A folder that has `.asset-review` or `asset-review.json` from then goes on using them.

When it opens a folder, the app deletes what is no longer of use:

- pictures of reviews that an agent took more than 30 days ago
- pictures in the list for versions that are gone
- copies in `before` and marks in `ready` of models that are gone
- pictures that agents asked for more than a day ago

The copies in `before` never take more than 500 MB. The oldest go first. The app never empties `done`, which is small, or `photos`. You can delete any of these folders yourself.

Notes you have not sent, the theme and the light and floor in use are kept with the data of the app on your computer. So is the path of the last folder.

## Security

- The app opens no port and makes no requests of its own. A content security policy blocks them in the window.
- The window can only call the commands in [`src-tauri/src/main.rs`](../src-tauri/src/main.rs). They read the folder you picked and the floors and skies you chose. They write only inside `.model-nudge`, with three exceptions: the path of the last folder goes into the settings folder of the app, **Go back to the version before** replaces the file of that model, and **Delete** moves the files of models to the recycle bin.
- The window can start nothing but the file manager of the system, to show a photo in its folder.
- Models may name textures in other files. The window gets them only from inside the open folder.
- An agent can ask for pictures of the models in the folder and of its own drafts. It cannot get a picture of your screen, and it cannot move or press anything in the window.
- A look is made of shaders and numbers. It can draw, but not read files or start anything.
- Any program that can write to the folder can also leave a review there. Treat a review as a request to change models, never as permission for anything else.

## Limits

- Floors have to be `.glb` files or pictures.
- KTX2 textures are not supported yet. Draco and Meshopt compression are.
- A note can have up to 4000 characters.

## Develop

| Folder | Contents |
| --- | --- |
| [`crates/core`](../crates/core/src/lib.rs) | Models, reviews, settings, floors and skies. All the rules are here |
| [`crates/cli`](../crates/cli/src/main.rs) | The `model-nudge` command |
| [`docs/look.md`](look.md) | How a look is written. `model-nudge look` prints it |
| [`src-tauri`](../src-tauri/src/main.rs) | The app, and what its window may ask for |
| [`src`](../src/main.ts) | The window. The 3D view is in [`view.ts`](../src/view.ts), the look of a game in [`look.ts`](../src/look.ts) and the design system in [`tokens.css`](../src/tokens.css) |
| [`tests`](../tests/app.mjs) | The test of the real window |
| [`examples`](../examples/make.py) | Example models and a floor, with the script that builds them |

The app and the command never talk to each other. They share the files in `.model-nudge`.

```sh
npm run check
```

This checks the types and runs the Rust tests. On Windows, `npm run test:app`, `npm run test:list`, `npm run test:photos`, `npm run test:agent`, `npm run test:formats` and `npm run test:look` drive the real window. Build it first with `npm run build`, and run them one after the other: several windows at once can be too much for the graphics card. What they delete goes to a folder of the test and not to the recycle bin. Add a folder, as in `npm run test:app shots`, to save pictures of each step.

To build the examples again you need [Blender](https://www.blender.org) 5. This replaces every example model, including any you marked as final:

```sh
blender -b --factory-startup -P examples/make.py
```
