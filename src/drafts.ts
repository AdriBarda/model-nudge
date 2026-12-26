// Picks and notes that have not been sent yet. They stay on this computer, one set per folder.
import type { Item, Shot } from './desk';

interface Draft { on: boolean; note: string; choices: Record<string, boolean>; view: Shot | null }
const blank = (): Draft => ({ on: false, note: '', choices: {}, view: null });

export class Drafts {
  private all: Record<string, Draft> = {};
  constructor(private root: string) {
    try { this.all = JSON.parse(localStorage.getItem(this.key) ?? '{}'); } catch { /* damaged: start again */ }
  }
  private get key() { return `drafts:${this.root}`; }
  private save() { localStorage.setItem(this.key, JSON.stringify(this.all)); }
  get(id: string): Draft { return { ...blank(), ...this.all[id] }; }
  has(id: string) { return this.get(id).on; }
  set(id: string, change: Partial<Draft>) { this.all[id] = { ...this.get(id), ...change }; this.save(); }
  items(ids: string[]): Item[] {
    return ids.filter(id => this.has(id)).map(id => { const { note, choices, view } = this.get(id); return { id, note, choices, view }; });
  }
  /** Take what is written about a model along when its file has moved. `here` are the models there are now. */
  follow(moved: Record<string, string>, here: Set<string>) {
    for (const [old, id] of Object.entries(moved)) if (this.all[old] && !this.all[id] && here.has(id) && !here.has(old)) { this.all[id] = this.all[old]; delete this.all[old]; this.save(); }
  }
  /** Forget what was sent and leave the other models alone. Returns the way back. */
  clear(ids: string[]) {
    const sent = Object.fromEntries(ids.map(id => [id, this.get(id)]));
    for (const id of ids) delete this.all[id];
    this.save();
    return () => { Object.assign(this.all, sent); this.save(); };
  }
}
