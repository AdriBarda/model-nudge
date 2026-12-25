<div align="center">

<img src="src-tauri/icons/128x128@2x.png" width="112" alt="A cube whose two faces form the letter M, with its orange lid nudged to one side">

# Model Nudge

**Nudge your agent, not the vertices.**

Review 3D models in a real viewer and hand your notes to any coding agent,<br>
each with a picture of exactly what you saw.

[![License: MIT](https://img.shields.io/badge/license-MIT-ffb52e?style=flat-square&labelColor=101a1d)](LICENSE)
[![Agent: bring your own](https://img.shields.io/badge/agent-bring_your_own-ffb52e?style=flat-square&labelColor=101a1d)](#connect-your-agent)
[![Network: not needed](https://img.shields.io/badge/network-not_needed-5fd38d?style=flat-square&labelColor=101a1d)](docs/reference.md#security)<br>
[![Tauri 2](https://img.shields.io/badge/Tauri-2-24c8db?style=flat-square&labelColor=101a1d&logo=tauri&logoColor=white)](https://tauri.app)
[![three.js r188](https://img.shields.io/badge/three.js-r188-white?style=flat-square&labelColor=101a1d&logo=threedotjs&logoColor=white)](https://threejs.org)
[![Rust 1.94+](https://img.shields.io/badge/Rust-1.94+-dea584?style=flat-square&labelColor=101a1d&logo=rust&logoColor=white)](https://www.rust-lang.org)
[![TypeScript: strict](https://img.shields.io/badge/TypeScript-strict-3178c6?style=flat-square&labelColor=101a1d&logo=typescript&logoColor=white)](https://www.typescriptlang.org)

[**Try it**](#try-it) · [Guide](docs/guide.md) · [Guía en español](docs/guide.es.md) · [Reference](docs/reference.md)

<img src="docs/demo.webp" width="100%" alt="A green lamp gets the note: paint it red, with a wider shade. The list shows that the lamp is being worked on, then a dot blinks on it. A line dragged across the view compares the green lamp with the red one.">

</div>

> *“The strap on the left goes through the other one. No, the other left. From behind. The thin one.”*

Nobody can describe a 3D model in a chat, so stop trying. Turn the model until the problem is in plain sight, write one line and press **Send**.

## How it goes

1. **You point.** Open a folder of models, find the angle that shows the problem and say what should change. Do that for one model or for thirty.
2. **Your agent works.** It gets your notes, the files and your view of each one. You keep turning models meanwhile.
3. **You get a ping.** A dot blinks on every model that is ready to look at.
4. **You decide.** Drag a line between before and after. Keep it, send another note, or go back to the old one with a click.

This is what the agent reads:

```text
Model review, 1 item. Look at each picture, then change the model as its note asks.

1. Desk lamp
   file: /home/me/models/furniture/desk_lamp.glb
   note: Paint it red, with a wider shade.
   triangles: do not reduce them
   picture: /home/me/models/.model-nudge/pictures/1767225600000-1.jpg
   view: camera at (0.412, 0.338, 0.690) looking at (0.081, 0.190, 0.000), glTF axes, studio light, final channel
```

## What you get

<table>
<tr>
<td width="50%" valign="top">
<img src="docs/compare.webp" alt="A lamp, green on the left of a line and red on the right">
<h3>Before and after, in one view</h3>
Both versions turn together under the same light. Was the old one better? <b>Go back to the version before</b> puts its file back and leaves a note for your agent to undo its change. <a href="docs/reference.md#compare-before-and-after">More</a>
</td>
<td width="50%" valign="top">
<img src="docs/list.webp" alt="The list: the lamp is ready to review, the stool is being worked on and the crate is in the queue">
<h3>You always know where it is</h3>
What waits, what is being worked on and what is ready. The app works it out from the files and the pictures your agent asks for, so there is no status to report. <a href="docs/reference.md#follow-the-work">More</a>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="docs/channels.webp" alt="One crate in five strips: shaded, color, normal, roughness and wireframe">
<h3>See what is wrong underneath</h3>
Every texture on its own, the wireframe, and the triangles, size and materials in numbers. Your note remembers the channel, so the agent sees the broken normal map too. <a href="docs/guide.md#4-find-your-way-around-the-window">More</a>
</td>
<td width="50%" valign="top">
<img src="docs/sunset.webp" alt="The red lamp on a wooden floor, against a low sun and purple hills">
<h3>Judge it where it will live</h3>
Put models under your own sky and on your own ground. Or let your agent read the look of your game and rebuild it here: fog, lamps, materials and colour grading. The engine stays closed. <a href="docs/reference.md#make-it-look-like-your-game">More</a>
</td>
</tr>
</table>

**Your agent has eyes too.** It can ask the open window for a picture of any model, from any side, before it calls the work done. The app takes it off screen, so your view never moves:

```sh
model-nudge picture models/desk_lamp.glb --from back
```

And the small things: mark a model as **final** and it stays out of reviews. Give the ones you like a **heart**, and the list can show only those. Models reload by themselves when their files change. There is a light and a dark theme, and a 1.8 m figure for when you wonder how big that crate really is.

**Opens** `glb` `gltf` `vrm` `fbx` `obj` `dae` `ply` `stl` `usdz`

## Try it

You need [Node.js](https://nodejs.org) 22.12 or later, [Rust](https://rustup.rs) 1.94 or later and the [system packages for Tauri](https://v2.tauri.app/start/prerequisites/). In the folder of this project:

```sh
npm install
npm run build
```

This leaves two programs in `target/release`: the app, `model-nudge-app`, and `model-nudge`, the command for your agent. Start the app and open the `examples` folder. The lamp, the stool and the crate are waiting for your opinion.

The app is developed and tested on Windows. Tauri also builds for macOS and Linux, but the app has not been tested there yet.

### Connect your agent

There is no plugin and no account. If your agent can run a command, it can do this.

1. Open your folder in the app.
2. Press **Copy instructions for an agent**.
3. Paste them into the chat with your agent.

When the dot turns green, someone is listening. Write a note and press **Send**.

No commands? Press **Copy as text** and paste the review into any chat.

## Questions

<details>
<summary><b>Which agents work?</b></summary>
<br>

Any that can run a command on your computer. The app does not know or care which one it is. They only share files in a folder, `.model-nudge`.
</details>

<details>
<summary><b>Do my models leave my computer?</b></summary>
<br>

Not through this app: it makes no network requests and opens no port. Your agent is another matter. What it reads, pictures included, goes wherever that agent sends its data.
</details>

<details>
<summary><b>Does it cost tokens while the agent waits?</b></summary>
<br>

Not if your agent runs the command in the background. It sleeps until you press **Send**. What costs tokens is reading the review and working on the models.
</details>

<details>
<summary><b>The agent made it worse. Is my model gone?</b></summary>
<br>

No. The app keeps the version you sent until you send the model again or mark it as final, and one click brings it back. This works with `.glb`, `.vrm`, `.usdz`, `.ply` and `.stl`. For a longer history, keep your models in Git.
</details>

<details>
<summary><b>Do I need a game, or an engine?</b></summary>
<br>

No. Any folder with 3D models will do.
</details>

## Read on

- [**Guide**](docs/guide.md) · [**Guía**](docs/guide.es.md): from installing it to a good review, and what to do when something goes wrong.
- [**Reference**](docs/reference.md): every control, command, setting and file, and how it stays safe.
- [**Looks**](docs/look.md): how to describe the light and materials of your game.
- [**Code**](docs/reference.md#develop): where everything is, and how to run the tests.

## License

[MIT](LICENSE). The font is [Hanken Grotesk](https://github.com/marcologous/hanken-grotesk), under the [SIL Open Font License](public/hanken-grotesk-OFL.txt). The example models and floor are [CC0](https://creativecommons.org/publicdomain/zero/1.0/), made by [`examples/make.py`](examples/make.py).
