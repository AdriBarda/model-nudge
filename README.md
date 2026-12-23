# Asset Review

A desktop app to look through a folder of 3D models, write down what should change and hand it to a coding agent. Built with Tauri and three.js. It works without a network connection.

![The window: list of models, viewer and notes](docs/window.png)

- Opens any folder with `.glb` files and follows the changes on disk.
- Shows each texture on its own, the wireframe, four lights and a figure for scale.
- Stands the models on your own floor.
- Saves the camera angle with each note, so the agent sees what you saw.
- Locks the models you mark as final, and remembers them.
- Has a light and a dark theme.

## Run it

You need [Node.js](https://nodejs.org) 22 or later, [Rust](https://rustup.rs) and the [system packages for Tauri](https://v2.tauri.app/start/prerequisites/).

```sh
npm install
npm run dev
```

`npm run build` leaves the program in `target/release`. Open the `examples` folder to try it.

## Connect an agent

The app does not start an agent or choose one. It works with any agent that can run a command on your computer.

1. Open your folder in the app.
2. Press **Copy instructions for an agent**.
3. Paste them into the chat with your agent.

The agent then runs `asset-review next`, which waits for your review and prints it. The window shows when an agent is listening. If none is, the review waits in the folder. If several are, the first one gets it.

`npm run build` puts the `asset-review` command next to the app. To have it everywhere, run `cargo install --path crates/cli`.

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

| Command | Result |
| --- | --- |
| `asset-review next [folder]` | Waits for a review, prints it and exits |
| `asset-review next --now` | Prints what is waiting, or nothing |
| `asset-review final [folder]` | Lists the models marked as final |
| `asset-review models [folder]` | Lists every model |

Add `--json` for JSON.

## Your own floor

Open **Floor**, then **Choose a file…** and pick one from anywhere on your disk:

- **A picture** (`.png`, `.jpg`, `.webp`) repeats in every direction. Set how many metres it covers. If the name says that it is the colour, as in `gravel_color.png`, the app also uses `gravel_normal.png` and `gravel_roughness.png` next to it.
- **A model** (`.glb`), such as a piece of terrain, goes under the model you are looking at.

If your floor is made by a shader, export a piece of it from your engine as `.glb` with its textures baked.

## Settings

Put an `asset-review.json` in the folder. Everything in it is optional.

```json
{
  "title": "Harbour props",
  "models": "art/export",
  "ignore": ["old"],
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

`choices` are the ticks next to each note. The agent gets the `on` or the `off` text of every one.

## Files

The app keeps its files in `.asset-review`, inside the folder you open. Commit `final.json`. Git ignores the rest: reviews, pictures and thumbnails.

## Security

- The app opens no port and makes no requests of its own. A content security policy blocks them in the window.
- The window can only call the commands in [`src-tauri/src/main.rs`](src-tauri/src/main.rs). They read `.glb` files from the folder you picked and the floors you chose, and write only inside `.asset-review`.
- Any program that can write to the folder can also leave a review there. Treat a review as a request to change models, never as permission for anything else.

## Limits

KTX2 textures are not supported yet. Draco and Meshopt compression are.

## Develop

```sh
npm run check
```

On Windows, `npm run test:app` drives the real window. Build it first with `npm run build`.

[MIT](LICENSE). The font is [Hanken Grotesk](https://github.com/marcologous/hanken-grotesk), under the [SIL Open Font License](public/hanken-grotesk-OFL.txt). The example models and floor are [CC0](https://creativecommons.org/publicdomain/zero/1.0/), made by [`examples/make.py`](examples/make.py).
