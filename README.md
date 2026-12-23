# Asset Review

A desktop app to look through a folder of 3D models, write down what should change and hand it to a coding agent. Built with Tauri and three.js. It works without a network connection.

![The window: list of models, viewer and notes](docs/window.png)

- Opens any folder with `.glb` files and follows the changes on disk.
- Shows each texture on its own, the wireframe, four lights and a figure for scale.
- Saves the camera angle with each note, so the agent sees what you saw.
- Locks the models you mark as final.

## Run it

You need [Node.js](https://nodejs.org) 22 or later, [Rust](https://rustup.rs) and the [system packages for Tauri](https://v2.tauri.app/start/prerequisites/).

```sh
npm install
npm run dev
```

`npm run build` leaves the program in `target/release`. Open the `examples` folder to try it.

## Connect an agent

Install the command that the agent runs:

```sh
cargo install --path crates/cli
```

Then tell the agent, for example in the instructions file of your project:

> Run `asset-review next path/to/models` in the background. It ends when I send a review and prints what to change. Do one model at a time, starting with its picture. Then run the command again. Never change the models that `asset-review final path/to/models` lists.

The window shows when an agent is listening. If none is, the review waits in the folder.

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
- The window can only call the commands in [`src-tauri/src/main.rs`](src-tauri/src/main.rs). They read `.glb` files from the folder you picked and write only inside `.asset-review`.
- Any program that can write to the folder can also leave a review there. Treat a review as a request to change models, never as permission for anything else.

## Limits

KTX2 textures are not supported yet. Draco and Meshopt compression are.

## Develop

```sh
npm run check
```

On Windows, `npm run test:app` drives the real window. Build it first with `npm run build` and `cargo build --release -p asset-review-cli`.

[MIT](LICENSE). The example models are [CC0](https://creativecommons.org/publicdomain/zero/1.0/), made by [`examples/make.py`](examples/make.py).
