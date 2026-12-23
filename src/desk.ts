// Everything the window can ask of the app. See src-tauri/src/main.rs.
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { Source } from './formats';

/** The textures of a `loose` model may be in other files. */
export interface Model { id: string; title: string; group: string; format: string; loose: boolean; bytes: number; modified: number }
export interface Choice { id: string; label: string; on: string; off: string }
export interface Shot { light: string; channel: string; camera: [number, number, number]; target: [number, number, number] }
export interface Item { id: string; note: string; choices: Record<string, boolean>; view: Shot | null }
/** `viewing` says that a program follows the window. `trouble` comes once, when it ends badly. */
export interface Status { finals: string[]; listening: boolean; queued: number; viewing: boolean; trouble: string | null }
/** What a program of the user's own has to show. Metres, Y up. */
export interface Eye { id: string; modified: number; camera: [number, number, number]; target: [number, number, number]; fov: number }
/** The project's own sky, ground, light and materials. `file` is its JSON and `shaders` the texts beside it. */
export interface Look { lights: { id: string; title: string }[]; modified: number; file: unknown; shaders: Record<string, string> }
export interface Floor { id: string; title: string; parts: ('color' | 'normal' | 'rough' | 'model')[]; size: number }
export interface Floors { floors: Floor[]; chosen: string | null }
export interface Sky { id: string; title: string; ending: string; power: number }
export interface Skies { skies: Sky[]; chosen: string | null }
/** `base` is where the models are, from the root. `viewer` is what its button says. */
export interface Folder extends Status { root: string; title: string; base: string; formats: string[]; viewer: string | null; choices: Choice[]; models: Model[]; floors: Floor[]; skies: Sky[]; look: Look | null; look_trouble: string | null }

export const desk = {
  choose: () => invoke<Folder | null>('choose_folder'),
  first: () => invoke<Folder | null>('first_folder'),
  reload: () => invoke<Folder>('reload'),
  status: () => invoke<Status>('status'),
  model: (id: string) => invoke<ArrayBuffer>('read_model', { id }),
  thumb: (id: string) => invoke<string | null>('read_thumb', { id }),
  keepThumb: (id: string, image: string) => invoke<void>('write_thumb', { id, image }),
  final: (id: string, on: boolean) => invoke<Status>('set_final', { id, on }),
  send: (drafts: (Item & { image: string | null })[]) => invoke<Status>('send_review', { drafts }),
  guide: () => invoke<string>('agent_guide'),
  text: (items: Item[]) => invoke<string>('review_text', { items }),
  theme: (chosen: string, dark: boolean) => invoke<void>('set_theme', { chosen, dark }),
  chooseFloor: () => invoke<Floors | null>('choose_floor'),
  removeFloor: (id: string) => invoke<Floors>('remove_floor', { id }),
  sizeFloor: (id: string, size: number) => invoke<void>('size_floor', { id, size }),
  floor: (id: string, part: string) => invoke<ArrayBuffer>('read_floor', { id, part }),
  chooseSky: () => invoke<Skies | null>('choose_sky'),
  removeSky: (id: string) => invoke<Skies>('remove_sky', { id }),
  powerSky: (id: string, power: number) => invoke<void>('power_sky', { id, power }),
  sky: (id: string) => invoke<ArrayBuffer>('read_sky', { id }),
  openViewer: (eye: Eye) => invoke<Status>('open_viewer', { eye }),
  follow: (eye: Eye) => invoke<void>('follow', { eye }),
  lookModel: (name: string) => invoke<ArrayBuffer>('read_look_model', { name }),
  lookGuide: () => invoke<string>('look_guide'),
  /** Tell whoever writes the look how it came out. */
  lookReport: (text: string, image: string | null) => invoke<void>('report_look', { text, image }),
  /** `then` hears whether parts of models changed, such as textures. */
  onChange: (then: (parts: boolean) => void) => listen<boolean>('changed', e => then(e.payload)),
};

/** Where the window reads a model and the parts beside it. */
export function sourceOf(m: Model, base: string): Source {
  const folders = [...base.split('/'), ...m.id.split('/').slice(0, -1)].filter(Boolean);
  return { format: m.format, from: convertFileSrc('', 'beside') + folders.map(f => encodeURIComponent(f) + '/').join(''), data: () => desk.model(m.id) };
}
