// Everything the window can ask of the app. See src-tauri/src/main.rs.
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { Source } from './formats';

/** The textures of a `loose` model may be in other files. */
export interface Model { id: string; title: string; group: string; format: string; loose: boolean; bytes: number; modified: number }
export interface Choice { id: string; label: string; on: string; off: string }
export interface Shot { light: string; channel: string; camera: [number, number, number]; target: [number, number, number] }
export interface Item { id: string; note: string; choices: Record<string, boolean>; view: Shot | null }
/** How far an agent is. `sent` waits for one, `queue` is what it has not finished, and `on` the model it is busy with, if that is known. `quiet` is how long ago it last did something, in milliseconds. */
export interface Work { sent: string[]; queue: string[]; on: string | null; total: number; done: number; quiet: number }
/** `ready` has the models that an agent finished and that nobody has looked at yet. */
export interface Status { finals: string[]; favourites: string[]; ready: string[]; work: Work; listening: boolean; queued: number }
/** The project's own sky, ground, light and materials. `file` is its JSON and `shaders` the texts beside it. */
export interface Look { lights: { id: string; title: string }[]; modified: number; file: unknown; shaders: Record<string, string> }
export interface Floor { id: string; title: string; parts: ('color' | 'normal' | 'rough' | 'model')[]; size: number }
export interface Floors { floors: Floor[]; chosen: string | null }
export interface Sky { id: string; title: string; ending: string; power: number }
export interface Skies { skies: Sky[]; chosen: string | null }
/** A picture that an agent wants. `from` is a side or a point, and `draft` the ending of a file to show in place of the model. */
export interface Ask { name: string; model: string; from: string | Shot['camera'] | null; at: Shot['target'] | null; light: string | null; channel: string; before: boolean; draft: string | null }
/** What such a picture shows. `low` and `high` are corners of the box around the model. */
export interface Shown { view: Shot; low: [number, number, number]; high: [number, number, number]; triangles: number }
/** A photo that the user took. `path` is where it is, from the root. */
export interface Photo { name: string; title: string; path: string; bytes: number; taken: number }
/** What a model was like when it was last sent. Or the version after it, when the user has `undone` that one. */
export interface Before { bytes: number; modified: number; undone: boolean }
/** `base` is where the models are, from the root. `moved` says where models went, by their old ids. `before` has the models that changed since they were sent, by id. `grouped` says whether the settings have groups for the models. */
export interface Folder extends Status { root: string; title: string; base: string; formats: string[]; choices: Choice[]; models: Model[]; moved: Record<string, string>; grouped: boolean; photos: Photo[]; before: Record<string, Before>; floors: Floor[]; skies: Sky[]; look: Look | null; look_trouble: string | null }

export const desk = {
  choose: () => invoke<Folder | null>('choose_folder'),
  first: () => invoke<Folder | null>('first_folder'),
  reload: () => invoke<Folder>('reload'),
  status: () => invoke<Status>('status'),
  model: (id: string) => invoke<ArrayBuffer>('read_model', { id }),
  before: (id: string) => invoke<ArrayBuffer>('read_before', { id }),
  /** Go back to the version that was sent, or from there to the new one again. */
  swap: (id: string) => invoke<Folder>('swap_before', { id }),
  /** Move models to the recycle bin. */
  remove: (ids: string[]) => invoke<Folder>('delete_models', { ids }),
  photos: () => invoke<Photo[]>('photos'),
  /** `sides` are pictures of one side each, with its name. */
  keepPhoto: (id: string, image: string, sides: [string, string][]) => invoke<Photo[]>('keep_photo', { id, image, sides }),
  removePhoto: (name: string) => invoke<Photo[]>('delete_photo', { name }),
  /** Open the folder of a photo, outside the app. */
  showPhoto: (name: string) => invoke<void>('show_photo', { name }),
  thumb: (id: string) => invoke<string | null>('read_thumb', { id }),
  keepThumb: (id: string, image: string) => invoke<void>('write_thumb', { id, image }),
  final: (ids: string[], on: boolean) => invoke<Status>('set_final', { ids, on }),
  favourite: (ids: string[], on: boolean) => invoke<Status>('set_favourite', { ids, on }),
  see: (id: string) => invoke<Status>('see', { id }),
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
  lookModel: (name: string) => invoke<ArrayBuffer>('read_look_model', { name }),
  lookGuide: () => invoke<string>('look_guide'),
  /** Tell whoever writes the look how it came out. */
  lookReport: (text: string, image: string | null) => invoke<void>('report_look', { text, image }),
  asks: () => invoke<Ask[]>('take_asks'),
  draft: (name: string) => invoke<ArrayBuffer>('read_draft', { name }),
  answer: (name: string, image: string, shot: Shown) => invoke<void>('answer_ask', { name, image, shot }),
  refuse: (name: string, trouble: string) => invoke<void>('answer_ask', { name, trouble }),
  onAsk: (then: () => void) => listen('asked', then),
  /** `then` hears whether parts of models changed, such as textures. */
  onChange: (then: (parts: boolean) => void) => listen<boolean>('changed', e => then(e.payload)),
};

/** The address of a file inside the open folder. */
const beside = (path: string) => convertFileSrc('', 'beside') + path.split('/').filter(Boolean).map(encodeURIComponent).join('/');
export const photoOf = (p: Photo) => `${beside(p.path)}?${p.taken}`;

/** Where the window reads a model and the parts beside it. */
export function sourceOf(m: Model, base: string): Source {
  const folders = [base, ...m.id.split('/').slice(0, -1)].filter(Boolean).join('/');
  return { format: m.format, from: beside(folders) + (folders && '/'), data: () => desk.model(m.id) };
}
