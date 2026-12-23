import { View } from './view';
import { desk, sourceOf, type Model } from './desk';

/** Fill in the pictures of the list one by one, in the order they are given. Rendered once, then read from disk. */
export class Thumbs {
  private run = 0;
  constructor(private put: (id: string, url: string) => void, private busy: () => boolean) {}

  async start(models: Model[], base: string) {
    const run = ++this.run, missing: Model[] = [];
    for (const m of models) {
      const url = await desk.thumb(m.id).catch(() => null);
      if (run !== this.run) return;
      if (url) this.put(m.id, url); else missing.push(m);
    }
    if (!missing.length) return;
    const view = await View.open(document.createElement('canvas'), 'none', 1).catch(() => null);
    if (!view) return;   // the list works without pictures
    for (const m of missing) {
      while (this.busy() && run === this.run) await new Promise(r => setTimeout(r, 100));   // never in the way of the hand on the mouse
      if (run !== this.run) break;
      try {
        view.resize(176, 176, 1);
        const facts = await view.show(m.id, sourceOf(m, base));
        if (run !== this.run) break;
        if (facts) {
          const url = view.picture(176, 176, 'image/png');   // see-through, for any theme
          this.put(m.id, url);
          await desk.keepThumb(m.id, url);
        }
      } catch { /* the list shows the name instead, and opening the model explains what is wrong */ }
      if (run !== this.run) break;
      await new Promise(r => setTimeout(r, 30));   // let the window breathe
    }
    view.dispose();
  }
  stop() { this.run++; }
}
