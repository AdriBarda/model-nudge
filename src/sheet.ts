// Four sides of the model at once, to take one photo of all of them.
import { Vector3 } from 'three';
import { SIDES, type Round, type View } from './view';

const SHOWN = ['front', 'back', 'right', 'left'];
/** Pixels of the longer edge of a photo, and between its sides on screen. */
const LONG = 2560, GAP = 2;

export class Sheet implements Round {
  readonly sides = SHOWN.map(s => SIDES[s]);
  /** How much closer than when the whole model fits. */
  close = 1;
  /** From the middle of the model to the middle of the picture. */
  shift = new Vector3();
  private only = true;
  private wheel = 0;   // zoom still to come, in pixels of scrolling
  private last = 0;
  private canvas: HTMLCanvasElement;
  private apart: [string, string][] | null = null;   // the sides one by one, while a photo is taken
  private to: { pen: CanvasRenderingContext2D; w: number; h: number; scale: number; clean?: boolean };   // `scale` is how large a pixel of the page is there. A clean one gets nothing but the model

  constructor(private box: HTMLElement, private view: View) {
    this.canvas = box.querySelector('canvas')!;
    this.to = { pen: this.canvas.getContext('2d')!, w: 1, h: 1, scale: 1 };
    this.canvas.addEventListener('wheel', e => {
      e.preventDefault();
      this.wheel += e.deltaY * ([1, 33, 300][e.deltaMode] ?? 1) * (e.ctrlKey ? 5 : 1);   // a pinch on a touchpad arrives with ctrl
    }, { passive: false });
    let held = 0, x = 0, y = 0;   // the side that is being dragged, and where the pointer was
    this.canvas.onpointerdown = e => {
      this.canvas.setPointerCapture(e.pointerId);
      [x, y] = [e.clientX, e.clientY];
      const { left, top, width, height } = this.canvas.getBoundingClientRect();
      held = (e.clientX - left > width / 2 ? 1 : 0) + (e.clientY - top > height / 2 ? 2 : 0);
    };
    this.canvas.onpointermove = e => {
      if (!this.canvas.hasPointerCapture(e.pointerId)) return;
      const tall = this.canvas.clientHeight / 2;
      this.shift.add(view.slide(this.sides[held], (e.clientX - x) / tall, (e.clientY - y) / tall));
      [x, y] = [e.clientX, e.clientY];
      view.redraw();
    };
  }

  get on() { return !this.box.hidden; }

  /** Whether there is only the model. Otherwise its floor and what is behind it are there too. */
  get bare() { return this.only; }
  set bare(on: boolean) { this.only = on; this.box.classList.toggle('bare', on); this.view.redraw(); }

  open() { this.box.hidden = false; this.fit(); this.view.round = this; }
  end() { this.box.hidden = true; this.view.round = null; }

  /** The whole model again, in the middle. */
  fit() { this.close = 1; this.wheel = 0; this.shift.set(0, 0, 0); this.view.redraw(); }

  /** Fill the stage, but for the lowest part, where the tools are. */
  resize(wide: number, high: number, foot: number) {
    const ratio = Math.min(devicePixelRatio, 2), h = Math.max(2, high - foot);
    this.box.style.setProperty('--foot', `${foot}px`);
    this.canvas.width = Math.round(wide * ratio);
    this.canvas.height = Math.round(h * ratio);
    Object.assign(this.to, { w: this.canvas.width, h: this.canvas.height, scale: ratio });
    this.view.resize(wide / 2, h / 2, ratio, wide / high);
  }

  /** Call it before every frame, for the zoom to glide. */
  glide() {
    const t = performance.now(), dt = Math.min(0.05, (t - this.last) / 1000);
    this.last = t;
    if (!this.on || !this.wheel) return;
    const part = Math.abs(this.wheel) < 0.2 ? this.wheel : this.wheel * (1 - Math.exp(-dt / 0.07));
    this.wheel -= part;
    this.close = Math.min(40, Math.max(0.2, this.close * Math.exp(-part * 0.0012)));
    this.view.redraw();
  }

  /** The view hands over one side after the other. */
  take(picture: HTMLCanvasElement, i: number) {
    if (this.apart) { this.apart.push([SHOWN[i], picture.toDataURL('image/png')]); return; }
    const { pen, w, h, scale, clean } = this.to, gap = Math.round(GAP * scale / 2), x = i % 2 * w / 2, y = Math.floor(i / 2) * h / 2;
    if (!i) {
      pen.clearRect(0, 0, w, h);
      pen.fillStyle = getComputedStyle(document.body).backgroundColor;
      if (!clean) { pen.fillRect(w / 2 - gap, 0, gap * 2, h); pen.fillRect(0, h / 2 - gap, w, gap * 2); }
    }
    // Without the edges that the gap covers, so that nothing gets out of shape.
    const left = x ? gap : 0, top = y ? gap : 0, wide = w / 2 - gap, high = h / 2 - gap;
    pen.drawImage(picture, left, top, wide, high, x + left, y + top, wide, high);
    if (clean) return;
    const name = SHOWN[i][0].toUpperCase() + SHOWN[i].slice(1), size = 12 * scale;
    pen.font = `600 ${size}px "Hanken Grotesk Variable", system-ui, sans-serif`;
    pen.textBaseline = 'middle';
    pen.fillStyle = 'rgb(0 0 0 / .55)';
    pen.beginPath();
    pen.roundRect(x + left + size, y + top + size, pen.measureText(name).width + size * 1.4, size * 1.9, size / 2);
    pen.fill();
    pen.fillStyle = '#fff';
    pen.fillText(name, x + left + size * 1.7, y + top + size * 2);
  }

  /** What is on screen as PNGs, larger: all sides together, and each one by itself in the same size. With only the model, the rest is see-through. */
  photo() {
    const { to } = this, size = { ...this.view.size }, { clientWidth, clientHeight } = this.canvas, scale = LONG / Math.max(clientWidth, clientHeight);
    const canvas = document.createElement('canvas'), w = canvas.width = Math.round(clientWidth * scale / 2) * 2, h = canvas.height = Math.round(clientHeight * scale / 2) * 2;
    this.to = { pen: canvas.getContext('2d')!, w, h, scale, clean: this.only };
    const sides: [string, string][] = [];
    try {
      this.view.resize(w / 2, h / 2, 1, size.aspect);
      this.view.survey();
      this.apart = sides;
      this.view.resize(w, h, 1, size.aspect);
      this.view.survey();
    } finally {
      this.apart = null;
      this.to = to;
      this.view.resize(size.w, size.h, size.ratio, size.aspect);
    }
    return { image: canvas.toDataURL('image/png'), sides };
  }
}
