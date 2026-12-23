// The version of a model that was last sent, laid over the one on the disk, with a line to drag between them.
import type { Paper } from './lights';
import { View } from './view';

export class Split {
  /** Shows the earlier version, while it is open. */
  view: View | null = null;
  private asked = 0;
  private at = 0.5;

  constructor(private box: HTMLElement, private line: HTMLElement, private lead: View) {
    line.onpointerdown = e => { if (e.button === 0) line.setPointerCapture(e.pointerId); };
    line.onpointermove = e => {
      if (!line.hasPointerCapture(e.pointerId)) return;
      const { left, width } = box.getBoundingClientRect();
      this.move((e.clientX - left) / width);
    };
    line.onkeydown = e => {
      const to = { ArrowLeft: this.at - 0.02, ArrowDown: this.at - 0.02, ArrowRight: this.at + 0.02, ArrowUp: this.at + 0.02, Home: 0, End: 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      e.stopPropagation();   // the arrows also go through the list
      this.move(to);
    };
    this.move(this.at);
  }

  private move(to: number) {
    this.at = Math.min(1, Math.max(0, to));
    this.box.style.setProperty('--at', `${this.at * 100}%`);
    this.line.setAttribute('aria-valuenow', String(Math.round(this.at * 100)));
  }

  /** `fill` puts the earlier version in a view, and stops when `still` says that nobody waits for it. Then the answer is null. */
  async open<T>(paper: Paper, fill: (view: View, still: () => boolean) => Promise<T | null>): Promise<T | null> {
    this.close();
    const asked = this.asked, still = () => asked === this.asked;
    const canvas = document.createElement('canvas'), view = await View.open(canvas, paper, 1);
    if (!still()) { view.dispose(); return null; }
    this.view = view;
    try {
      const answer = await fill(view, still);
      if (!still()) return null;
      this.box.prepend(canvas);
      this.box.hidden = false;
      this.follow(true);
      return answer;
    } catch (e) {
      if (!still()) return null;
      this.close();
      throw e;
    }
  }

  /** Call it after every frame of the other view, with whether that one drew. */
  follow(drew: boolean) { if (!this.box.hidden) this.view?.mirror(this.lead, drew); }

  close() {
    this.asked++;
    this.box.hidden = true;
    this.box.querySelector('canvas')?.remove();   // a canvas cannot start again once its view is gone
    this.view?.dispose();
    this.view = null;
  }
}
