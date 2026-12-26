# How to use Model Nudge

**English** · [Español](guide.es.md)

Model Nudge is a desktop app for giving feedback on 3D models. You look at a model, write what should change and press a button. Your coding agent gets your note together with a picture of what you were looking at, changes the file, and the new version appears in the window.

This guide goes from installing the app to working with an agent. Read the first three sections in order and use the rest when you need it. The [reference](reference.md) has every detail.

1. [Install it](#1-install-it)
2. [Your first review](#2-your-first-review)
3. [Connect your agent](#3-connect-your-agent)
4. [Find your way around the window](#4-find-your-way-around-the-window)
5. [Write notes an agent can follow](#5-write-notes-an-agent-can-follow)
6. [Lock or delete models](#6-lock-or-delete-models)
7. [See the models as in your game](#7-see-the-models-as-in-your-game)
8. [Set up a folder for your project](#8-set-up-a-folder-for-your-project)
9. [When something goes wrong](#9-when-something-goes-wrong)
10. [Cost and safety](#10-cost-and-safety)

## 1. Install it

You build the app on your own computer. You need [Node.js](https://nodejs.org) 22.12 or later, [Rust](https://rustup.rs) 1.94 or later and the [system packages for Tauri](https://v2.tauri.app/start/prerequisites/). Then, in the folder of this repository:

```sh
npm install
npm run build
```

The first build takes a while. It leaves two programs in `target/release`:

- **`model-nudge-app`** is the window you work in.
- **`model-nudge`** is a small command that your agent runs to get your reviews.

Keep them in the same folder. The app then knows where the command is and tells your agent.

## 2. Your first review

Try it once without an agent, to see what an agent would get.

1. Start `target/release/model-nudge-app`.
2. Press **Open folder…** and pick the `examples` folder of this repository. If the app opens another folder, press **Open…** instead.
3. Click **Desk lamp** in the list. Drag over the model to turn it.
4. Under **What should change?**, write `Make the shade wider.` The model gets a tick in the list: it is now part of your review.
5. Press **Send 1 model**.

The window says that one review is waiting. Now play the part of the agent. In a terminal, in the folder of this repository, run:

```sh
target/release/model-nudge next --now examples
```

It prints your review:

```text
Model review, 1 item. Look at each picture, then change the model as its note asks.

1. Desk lamp
   file: /home/me/model-nudge/examples/furniture/desk_lamp.glb
   note: Make the shade wider.
   triangles: do not reduce them
   picture: /home/me/model-nudge/examples/.model-nudge/pictures/1767225600000-1.jpg
   view: camera at (-0.279, 0.228, 1.026) looking at (0.113, 0.194, 0.000), glTF axes, studio light, final channel
```

This is all an agent gets: which file, what to change, and a picture from your angle. Run the command again and it prints nothing, because each review is delivered once.

## 3. Connect your agent

Any agent that can run commands on your computer works. There is nothing to install or configure in it.

1. Open the folder with your models in the app.
2. Press **Copy instructions for an agent**.
3. Paste them into the chat with your agent.

The agent starts `model-nudge next` in the background. The command waits until you send a review, prints it and ends, which tells the agent that there is work. When a green dot and **An agent is listening** appear, you are connected.

![A review of two models, ready to send, with an agent listening](guide-review.png)

From then on, this is the loop:

1. You write notes on as many models as you like and press **Send**.
2. The agent changes the models one by one. Each new version appears in the window by itself, from the angle you had. Press **Compare** to see it next to the one you sent.
   The list shows which model it is working on and which ones are in the queue, and the line above it how many are done.
   When a model is finished, a dot blinks on it in the list. Open the model and the dot goes.
3. The agent goes back to waiting, and you send the next review.

**You can ask for animations too.** Write what you want in the note of the model, such as "make it wave", and send it like any other change. The agent puts the animation into the file of that same model, so you see it right there, with **Animate**.

You do not have to wait for the agent. If you send a review while it is busy, the review stays in the folder until the agent asks for the next one.

**Your agent looks at its own work.** It can ask your window for pictures of a model, also of parts you did not photograph. The app takes them off screen: you can go on turning, picking and comparing models meanwhile, and nothing moves by itself. All you see is a line that says **An agent is taking a picture**. The app has to be open.

**Your agent cannot run commands in the background?** Then waiting blocks it, and it may give up after a few minutes. Tell it not to wait. After you press **Send**, ask it to run this:

```sh
model-nudge next --now
```

Use the command with the full path and folder from the instructions you copied, and add `--now`.

**Your agent cannot run commands at all?** Press **Copy as text** and paste the review into the chat. It comes without pictures, and the agent still needs a way to change the files.

## 4. Find your way around the window

![The window, with numbers on its six parts](guide-window.png)

1. **List.** Every model in the folder, in the same folders as on your disk. Click a name to see the model, or its box to add it to the review. Rest the pointer on a name to read the whole name of the file. A padlock means that the model is locked, and a blinking dot that your agent has finished it and you have not looked yet. The button above the list takes you to the next one with a dot.
2. **View.** The model itself.
3. **Tools.** What you see around the model and how.
4. **Facts.** Triangles, size, textures and so on, to check a model against your limits.
5. **Note.** What should change in this model.
6. **Send.** Whether an agent is listening, and the button that sends every ticked model.

### Move around

| Do this | To |
| --- | --- |
| Drag | Turn around the model |
| Drag with the right button | Move the view |
| Use the wheel, or pinch | Zoom |
| Press <kbd>F</kbd> | See the whole model again |
| Press <kbd>↑</kbd> or <kbd>↓</kbd> | Go to the previous or next model |

### Tools

- **Scene** opens a menu with everything around the model:
  - **Light** changes what lights it: **Studio**, **Day**, **Dusk**, **Dark** or [the light of your game](#7-see-the-models-as-in-your-game).
  - **Floor** shows a grid, or a ground of your own.
  - **Scale figure** puts a figure 1.8 m tall next to it.
- **Channel** shows one texture on its own, such as **Normal** or **Roughness**, or the **Wireframe**. **Shaded** is the finished model.
- **Turn** keeps turning around the model.
- **Animate** plays its animation, and stops it. If it has several, such as walking and waving, choose one in the menu next to it and it plays. You only see them if the model has any.
- **Compare** shows the version you sent on the left and the new one on the right, with a line to drag between them. The facts show both numbers. You only see this button if the model has changed since you sent it, and [not with every format](reference.md#compare-before-and-after).
- **Photo** shows the model from four sides, to [take a photo](#take-a-photo-to-show-someone).

### Favourites

Click the heart next to a model to find it again later, and the heart next to the search to see only your favourites. With <kbd>↓</kbd> and <kbd>H</kbd> you get through a long list without the mouse. They are just for you: your agent does not hear of them, and Git ignores them.

### Take a photo to show someone

1. Press **Photo**. The view splits into front, back, right and left.
2. Zoom with the wheel and drag to move the model. All four sides follow. **Frame** starts over.
3. Choose with **Background** what the photo has. While it is off, there is only the model, and the rest of the PNG is see-through. While it is on, the photo also has the floor, what is behind the model and the name of each side.
4. Press **Save photo**. You get five pictures, in the light and channel you see: the four sides together, and the front, back, right and left each by itself. **Close** or <kbd>Esc</kbd> brings the usual view back.

Your photos are under **Photos**, below the list. There you can copy one and paste it into a chat or a mail, open its folder, or delete it. Click a photo to see it larger. They have nothing to do with reviews: your agent does not get them.

### Go back to the version before

If a change made the model worse, press **Go back to the version before**, below the note. Three things happen:

- The file of the model is the version you sent again.
- The new version is kept. **Take the new version again** brings it back, so you can switch between both.
- A note joins the review that asks your agent to undo its change. Add what you want instead, and press **Send**. Without it, an agent that builds the model from other files would bring the change back the next time.

The app keeps one version back. Sending the model again or locking it ends the choice, so decide before you do either. For a longer history, keep the models in Git.

## 5. Write notes an agent can follow

**Show the problem.** The agent sees the model from the angle you saved, so turn it until the problem is in plain sight before you write. The angle is saved when the model joins the review. If you find a better one later, press **Use this view**. **Go to saved view** takes you back to it.

**Use the light and the channel too.** They are saved with the angle. If a normal map is wrong, pick **Normal** in **Channel** and press **Use this view**, and the picture shows the normal map.

**Say what you want, not only what is wrong.** "Make the shade a third wider" leaves less to guess than "the shade looks odd".

**Ask for ideas.** Tick a model and leave its note empty. The agent looks it over and suggests improvements.

**Decide about triangles.** Every note tells the agent whether it may reduce them. Tick **Reduce triangles** when a model is too heavy. You can [replace this box with your own](#8-set-up-a-folder-for-your-project).

Three things to know:

- If you tick a model in the list without opening it, no angle is saved. The agent gets a picture from the usual one.
- **Send** takes every ticked model, each with its own note. To leave one for later, untick it. Its note stays.
- Notes you have not sent are still there when you open the app again. If you sent them too soon, **Keep the notes** brings them back after sending. It does not take back the review.

## 6. Lock or delete models

When you are happy with a model, press **Lock**. It gets a padlock and stays out of reviews, and the instructions tell your agent not to touch it. To work on it again, press **Unlock**.

This is an agreement with the agent, not a lock on the file. Keep your models in Git, so that you can go back if something changes by mistake.

**Delete** moves the file of a model to the recycle bin, after asking you. You can get it back from there. A locked model has to be unlocked first.

### Several at once

There are two ways to mark models in the list, for two different things:

- **The boxes** say which models go into the next review.
- **Selecting** is for everything else. Hold <kbd>Ctrl</kbd> and click models one by one, or hold <kbd>Shift</kbd> to take all up to the one you click. <kbd>Ctrl</kbd> <kbd>A</kbd> takes the whole list, or what your search found.

With two or more selected, a bar below the list says how many there are. It has a heart, **Lock**, **Unlock** and **Delete** for all of them. **Clear** or <kbd>Esc</kbd> ends the selection.

## 7. See the models as in your game

A model can look right in a neutral light and wrong in your game. There are two ways to review it in its real surroundings. Neither needs the game to run.

**Let your agent build it.** This is the most faithful way, and your agent needs access to the code of your game.

1. Open **Scene** and pick **Look like my game…** in **Light**. This copies instructions.
2. Paste them into the chat with your agent.
3. Leave the folder open in the app. The agent checks each result and corrects it.

It copies the sky, sun, fog, ground, materials and colours of your game into a folder called `look`. When it is ready, the lights of your game appear at the top of **Light**.

**Use your own files.** This is quicker and less exact.

- For the sky, open **Scene** and pick **Choose a sky…** in **Light**. It has to be a 360° picture, twice as wide as it is tall. `.hdr` and `.exr` give the best light.
- For the ground, open **Scene** and pick **Choose a file…** in **Floor**. It can be a `.glb` with a piece of terrain, or a picture that repeats.

The reference explains [how to export a sky](reference.md#sky) from Godot, Unity, Unreal and Blender.

## 8. Set up a folder for your project

The app works with any folder as it is. To adapt it to your project, put a file called `model-nudge.json` in the folder you open. Everything in it is optional, and the app reads it again each time you save it.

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
      "id": "collision",
      "label": "Update collision",
      "on": "update the collision mesh to match",
      "off": "leave the collision mesh as it is"
    }
  ]
}
```

| Setting | What it does |
| --- | --- |
| `title` | The name shown in the window |
| `models` | Where the models are, if not in the whole folder |
| `ignore` | Folders to skip. Your list replaces the usual one, `node_modules` and `target` |
| `groups` | Your own groups for the list, without moving files. `*` stands for anything. With them, **Folders** and **Groups** above the list change between the folders on your disk and your groups |
| `choices` | Boxes next to each note. The agent reads the `on` text if you tick the box, and the `off` text if not. Yours replace **Reduce triangles** |

The reference has [the other settings](reference.md#settings).

### Which files it opens

`.glb`, `.gltf` and `.vrm` work best, because they define size, materials and textures. It also opens `.fbx`, `.dae`, `.usdz`, `.obj`, `.ply` and `.stl`, [with some limits](reference.md#formats).

### What to commit

| Commit | So that your team shares |
| --- | --- |
| `model-nudge.json` | The settings |
| `.model-nudge/final.json` | Which models are final |
| `look/` | The look of your game, if you made one |

The app keeps everything else, such as reviews and pictures, in `.model-nudge`, and Git ignores it.

## 9. When something goes wrong

**The window says that no agent is listening.** Your agent has stopped waiting. Ask it to run the command again. Reviews you send meanwhile are kept.

**The window says that an agent is listening, but nothing happens.** The command may still be running for a chat that you closed. It took your review and nobody read it. End the `model-nudge` process, then recover the review as explained below.

**The line above the list says that there is no sign of work.** The agent has saved nothing and asked for no picture in that time. It may be busy with something long, or it may have stopped. Look at its chat.

**A model changed but has no dot.** Your agent may still be working on it. The dot appears when it says that the model is finished, or when it goes back to waiting.

**The agent opens another window of the app.** It may have old instructions. Press **Copy instructions for an agent** and paste them again. They tell it to ask the window you have open.

**The agent says that no app answers.** Open the app on the folder with the models. If it is open, close it and start it again, in case it is an older version than the command.

**A review got lost.** Move its file from `.model-nudge/done` back to `.model-nudge/inbox`. The files are named after the time they were sent, so the last one is the newest. The next agent that asks gets it.

**The agent says that the command does not exist.** `npm run dev` does not build it. Run `npm run build` and start the app from `target/release`, or run `cargo install --path crates/cli`. Then copy the instructions again.

**A model is not in the list.** Check that the app [opens that kind of file](#which-files-it-opens), and that `ignore` or `models` do not leave it out. Folders that start with a dot are always skipped.

**A model has no textures.** Look for **Missing files** in the facts. The textures have to be inside the folder you open, so open the folder of the whole project if they are in another one than the models. When two textures of the same name would do equally well, the app takes neither.

**A model cannot be opened because of KTX2.** Those textures are not supported yet. Export it with PNG, JPEG or WebP textures.

**The settings do not work.** The window shows what is wrong with `model-nudge.json`. A setting with a misspelled name is an error too.

## 10. Cost and safety

**Does waiting cost tokens?** Not if your agent runs the command in the background. It does nothing until the command ends, and the command only looks for a new file about three times a second. In a one-minute test on Windows it took about 0.1% of one processor core and 4 MB of memory.

**What does cost tokens?** Reading each review and its pictures, and the work on the models.

**Do my models have to be in folders?** No. Sort them into folders or keep them all in one, and move them whenever you like. A model takes its lock, heart and notes along. If its textures are files of their own, move them with it.

**Does it fill my disk?** No. To compare versions, the app keeps one copy of each model you send, up to 500 MB for each folder. It clears out old pictures by itself. Those that your agent asks for last one day. The photos you take stay until you delete them.

**Does anything leave my computer?** The app and the command make no network requests. Your agent is another matter: what it reads, pictures included, goes wherever that agent sends its data.

**Can a review make my agent do something else?** The instructions say that a review only asks for changes to models. That helps, but what really limits an agent is the permissions you give it.

**Is it safe to open a folder from someone else?** The window can neither use the network nor start programs, except to show you a photo in its folder, so you can look at the models. Before you connect an agent, check two places, because their text reaches it: `choices` in `model-nudge.json`, and any review already in `.model-nudge/inbox`.
