// Everything the window can ask of the app. See src-tauri/src/main.rs.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

export interface Model { id: string; title: string; group: string; bytes: number; modified: number }
export interface Choice { id: string; label: string; on: string; off: string }
export interface Shot { light: string; channel: string; camera: [number, number, number]; target: [number, number, number] }
export interface Item { id: string; note: string; choices: Record<string, boolean>; view: Shot | null }
export interface Status { finals: string[]; listening: boolean; queued: number }
export interface Floor { id: string; title: string; parts: ('color' | 'normal' | 'rough' | 'model')[]; size: number }
export interface Floors { floors: Floor[]; chosen: string | null }
export interface Sky { id: string; title: string; ending: string; power: number }
export interface Skies { skies: Sky[]; chosen: string | null }
export interface Folder extends Status { root: string; title: string; choices: Choice[]; models: Model[]; floors: Floor[]; skies: Sky[] }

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
  onChange: (then: () => void) => listen('changed', then),
};
